#![no_std]

#[cfg(test)]
mod tests;

use muxpay_common::ttl::{
    bump_instance, bump_persistent, PERSISTENT_TTL_BUMP, PERSISTENT_TTL_THRESHOLD,
};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, vec, Address, BytesN,
    ContractExecutable, ContractExecutableRef, Env, IntoVal, String, Val, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FactoryError {
    AlreadyInitialized = 300,
    NotInitialized = 301,
    Unauthorized = 302,
    Paused = 303,
    BeaconNotConfigured = 304,
    InvalidVersion = 305,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FactoryConfig {
    pub admin: Address,
    pub oracle_guard: Address,
    pub cctp_adapter: Address,
    pub beacon_tag: String,
    pub current_wasm_hash: BytesN<32>,
    pub current_version: u32,
    pub deployed_count: u64,
    pub paused: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    RegisteredTreasury(Address),
    MerchantTreasuries(Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TreasuryDeployed {
    #[topic]
    pub owner: Address,
    #[topic]
    pub treasury: Address,
    pub beacon_version: u32,
    pub fleet_index: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FleetUpgraded {
    #[topic]
    pub beacon_tag: String,
    pub old_version: u32,
    pub new_version: u32,
    pub new_wasm_hash: BytesN<32>,
    pub affected_treasuries: u64,
}

#[contract]
pub struct MuxPayFactory;

#[contractimpl]
impl MuxPayFactory {
    /// Initialize the CAP-85 Beacon Factory and publish the initial `v1` shared executable ref.
    pub fn __constructor(
        env: Env,
        admin: Address,
        oracle_guard: Address,
        cctp_adapter: Address,
        beacon_tag: String,
        initial_wasm_hash: BytesN<32>,
    ) -> Result<(), FactoryError> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(FactoryError::AlreadyInitialized);
        }
        admin.require_auth();

        // CAP-85: Register the externally managed shared executable reference owned by this factory.
        env.executable_refs()
            .set(&beacon_tag, &initial_wasm_hash);
        env.executable_refs().extend_ttl(
            &beacon_tag,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_BUMP,
        );

        let cfg = FactoryConfig {
            admin,
            oracle_guard,
            cctp_adapter,
            beacon_tag,
            current_wasm_hash: initial_wasm_hash,
            current_version: 1,
            deployed_count: 0,
            paused: false,
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Update global CCTP adapter or OracleGuard reference used for future deployments (admin-only).
    pub fn set_dependencies(
        env: Env,
        oracle_guard: Address,
        cctp_adapter: Address,
    ) -> Result<(), FactoryError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.admin.require_auth();
        cfg.oracle_guard = oracle_guard;
        cfg.cctp_adapter = cctp_adapter;
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Emergency pause toggle for new treasury deployments (admin-only).
    pub fn set_paused(env: Env, paused: bool) -> Result<(), FactoryError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.admin.require_auth();
        cfg.paused = paused;
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Deploy a new isolated merchant `MuxPayTreasury` pointing to this factory's
    /// **CAP-85 Shared Executable Reference** (`ContractExecutable::ExternalRef`).
    pub fn create_treasury(
        env: Env,
        owner: Address,
        salt: BytesN<32>,
    ) -> Result<Address, FactoryError> {
        owner.require_auth();
        let mut cfg = Self::load_config(&env)?;
        if cfg.paused {
            return Err(FactoryError::Paused);
        }

        let factory_addr = env.current_contract_address();
        let init_args: Vec<Val> = vec![
            &env,
            owner.clone().into_val(&env),
            factory_addr.clone().into_val(&env),
            cfg.oracle_guard.clone().into_val(&env),
            cfg.cctp_adapter.clone().into_val(&env),
        ];

        let executable = ContractExecutable::ExternalRef(ContractExecutableRef {
            owner: factory_addr,
            tag: cfg.beacon_tag.clone(),
        });

        let treasury_addr = env
            .deployer()
            .with_current_contract(salt)
            .deploy_contract(executable, init_args);

        let reg_key = DataKey::RegisteredTreasury(treasury_addr.clone());
        env.storage().persistent().set(&reg_key, &true);
        bump_persistent(&env, &reg_key);

        let list_key = DataKey::MerchantTreasuries(owner.clone());
        let mut list: Vec<Address> = env
            .storage()
            .persistent()
            .get(&list_key)
            .unwrap_or_else(|| Vec::new(&env));
        list.push_back(treasury_addr.clone());
        env.storage().persistent().set(&list_key, &list);
        bump_persistent(&env, &list_key);

        cfg.deployed_count = cfg.deployed_count.saturating_add(1);
        let fleet_index = cfg.deployed_count;
        let beacon_version = cfg.current_version;
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);

        TreasuryDeployed {
            owner,
            treasury: treasury_addr.clone(),
            beacon_version,
            fleet_index,
        }
        .publish(&env);

        Ok(treasury_addr)
    }

    /// **Protocol 28 CAP-85 Atomic Fleet Upgrade:**
    /// Updates the single shared executable reference, instantaneously upgrading EVERY
    /// deployed merchant `MuxPayTreasury` across the entire fleet in 1 atomic transaction!
    pub fn upgrade_fleet(
        env: Env,
        new_wasm_hash: BytesN<32>,
        new_version: u32,
    ) -> Result<(), FactoryError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.admin.require_auth();
        if new_version <= cfg.current_version {
            return Err(FactoryError::InvalidVersion);
        }

        let old_version = cfg.current_version;
        env.executable_refs().set(&cfg.beacon_tag, &new_wasm_hash);
        env.executable_refs().extend_ttl(
            &cfg.beacon_tag,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_BUMP,
        );

        cfg.current_wasm_hash = new_wasm_hash.clone();
        cfg.current_version = new_version;
        let affected = cfg.deployed_count;
        let tag = cfg.beacon_tag.clone();
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);

        FleetUpgraded {
            beacon_tag: tag,
            old_version,
            new_version,
            new_wasm_hash,
            affected_treasuries: affected,
        }
        .publish(&env);

        Ok(())
    }

    /// Permissionless TTL keeper: extends TTL of the factory, shared executable ref, and factory code.
    pub fn bump_beacon_ttl(env: Env) -> Result<(), FactoryError> {
        let cfg = Self::load_config(&env)?;
        env.executable_refs().extend_ttl(
            &cfg.beacon_tag,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_BUMP,
        );
        env.deployer().extend_ttl_for_code(
            env.current_contract_address(),
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_BUMP,
        );
        bump_instance(&env);
        Ok(())
    }

    /// Registry verification queried by `MuxPayCctpAdapter` before settling incoming cross-chain USDC.
    pub fn is_registered_treasury(env: Env, treasury: Address) -> bool {
        let key = DataKey::RegisteredTreasury(treasury);
        let registered: bool = env.storage().persistent().get(&key).unwrap_or(false);
        if registered {
            bump_persistent(&env, &key);
        }
        registered
    }

    /// List treasuries deployed by `owner`.
    pub fn get_merchant_treasuries(env: Env, owner: Address) -> Vec<Address> {
        let key = DataKey::MerchantTreasuries(owner);
        let list: Vec<Address> = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| Vec::new(&env));
        if !list.is_empty() {
            bump_persistent(&env, &key);
        }
        list
    }

    /// Read current factory & beacon configuration.
    pub fn config(env: Env) -> Result<FactoryConfig, FactoryError> {
        Self::load_config(&env)
    }

    fn load_config(env: &Env) -> Result<FactoryConfig, FactoryError> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(FactoryError::NotInitialized)
    }
}

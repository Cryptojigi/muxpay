use soroban_sdk::{Env, IntoVal, Val};

/// Instance storage TTL threshold (~7 days at ~5s/ledger).
pub const INSTANCE_TTL_THRESHOLD: u32 = 120_960;

/// Instance storage TTL bump (~30 days at ~5s/ledger).
pub const INSTANCE_TTL_BUMP: u32 = 518_400;

/// Persistent storage TTL threshold (~7 days).
pub const PERSISTENT_TTL_THRESHOLD: u32 = 120_960;

/// Persistent storage TTL bump (~30 days).
pub const PERSISTENT_TTL_BUMP: u32 = 518_400;

/// Extend instance storage TTL with standardized thresholds.
#[inline]
pub fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_BUMP);
}

/// Extend persistent storage entry TTL with standardized thresholds.
#[inline]
pub fn bump_persistent<K: IntoVal<Env, Val>>(env: &Env, key: &K) {
    env.storage()
        .persistent()
        .extend_ttl(key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
}

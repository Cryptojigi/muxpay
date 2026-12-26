/**
 * Trellis 1-Line Drop-In Checkout Widget (`embed.js`)
 *
 * Usage A — Drop-in 1-line button (zero build step):
 *   <script
 *     src="https://trellispay.vercel.app/embed.js"
 *     data-w-address="WBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEEEABAAAAAAAD5H2OO"
 *     data-amount="5"
 *     data-asset="XLM"
 *     data-label="Pay 5 XLM with Trellis"
 *   ></script>
 *
 * Usage B — Declarative attributes on any existing button:
 *   <button data-trellis-w-address="W..." data-trellis-amount="5" data-trellis-asset="XLM">Pay</button>
 *
 * Usage C — Programmatic JS API:
 *   window.TrellisCheckout.open({
 *     wAddress: "W...",
 *     amount: "5",
 *     asset: "XLM",
 *     item: "Nordic Type Foundry Pack",
 *     onSuccess: (receipt) => console.log(receipt),
 *     onClose: () => {}
 *   });
 *
 * Emits `window` CustomEvent `"trellis:payment.settled"` with `event.detail` on settlement.
 */
(function () {
  "use strict";

  var STYLE_ID = "trellis-embed-styles-v1";
  var OVERLAY_ID = "trellis-checkout-overlay";
  var PRISM_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 32" fill="none" width="18" height="16" aria-hidden="true">' +
    '<path d="M2 10.5H16.2L24.5 2H34V10.5H26.4L18.1 19H2V10.5Z" fill="currentColor"/>' +
    '<path d="M2 23H10.2L18.5 14.5H34V23H20.4L12.1 31H2V23Z" fill="currentColor"/>' +
    "</svg>";

  function normalizeHttpOrigin(raw, fallback) {
    try {
      if (raw) {
        var parsed = new URL(String(raw), window.location.href);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          return parsed.origin;
        }
      }
    } catch (_) {
      // Fall through to fallback
    }
    return fallback;
  }

  function resolveScriptOrigin(scriptEl) {
    var fallback = normalizeHttpOrigin(window.location.origin, "http://localhost:3000");
    if (!scriptEl) return fallback;
    var explicit = scriptEl.getAttribute("data-origin");
    if (explicit) {
      var explicitOrigin = normalizeHttpOrigin(explicit, null);
      if (explicitOrigin) return explicitOrigin;
    }
    if (scriptEl.src) {
      return normalizeHttpOrigin(scriptEl.src, fallback);
    }
    return fallback;
  }

  function isLikelyWAddress(addr) {
    return typeof addr === "string" && /^W[A-Z2-7]{68}$/.test(addr.trim());
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = [
      ".trellis-embed-btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;padding:11px 22px;border-radius:9999px;border:1px solid #2b2822;background:#171512;color:#f6f3ec;font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;font-size:14px;font-weight:500;letter-spacing:-0.015em;cursor:pointer;line-height:1.2;transition:opacity .16s ease,transform .16s ease;text-decoration:none}",
      ".trellis-embed-btn:hover{opacity:.9}",
      ".trellis-embed-btn:active{transform:scale(.98)}",
      '.trellis-embed-btn[data-trellis-theme="light"]{background:#f6f3ec;color:#171512;border-color:#c6beae}',
      ".trellis-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(17,16,13,.72);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);box-sizing:border-box}",
      ".trellis-modal{position:relative;display:flex;flex-direction:column;width:min(620px,calc(100vw - 24px));height:min(760px,calc(100dvh - 24px));max-height:calc(100vh - 24px);border-radius:16px;overflow:hidden;border:1px solid #2b2822;background:#11100d;box-shadow:0 24px 72px rgba(0,0,0,.45);box-sizing:border-box}",
      '.trellis-modal[data-trellis-theme="light"]{border-color:#d8d0c1;background:#f6f3ec}',
      ".trellis-modal-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;height:46px;padding:0 14px 0 16px;border-bottom:1px solid #2b2822;background:#171612;color:#f4f0e6;font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;flex-shrink:0}",
      '.trellis-modal[data-trellis-theme="light"] .trellis-modal-bar{border-bottom-color:#e4ddcf;background:#f6f3ec;color:#171512}',
      ".trellis-modal-brand{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;letter-spacing:-0.02em;color:inherit}",
      ".trellis-modal-close{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;border:1px solid #3d382f;background:transparent;color:#b5aea0;font-size:18px;line-height:1;cursor:pointer;transition:color .15s ease,border-color .15s ease}",
      '.trellis-modal[data-trellis-theme="light"] .trellis-modal-close{border-color:#d0c7b7;color:#5c564b}',
      ".trellis-modal-close:hover{color:#f4f0e6;border-color:#f2bc85}",
      '.trellis-modal[data-trellis-theme="light"] .trellis-modal-close:hover{color:#171512;border-color:#b85d19}',
      ".trellis-modal-body{position:relative;flex:1;min-height:0;background:#11100d}",
      '.trellis-modal[data-trellis-theme="light"] .trellis-modal-body{background:#f6f3ec}',
      ".trellis-modal-loading{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#11100d;color:#b5aea0;font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;font-size:13px;pointer-events:none;transition:opacity .2s ease}",
      '.trellis-modal[data-trellis-theme="light"] .trellis-modal-loading{background:#f6f3ec;color:#5c564b}',
      ".trellis-modal-iframe{width:100%;height:100%;border:0;display:block;background:transparent}",
      "@media (max-width:480px){.trellis-overlay{padding:8px}.trellis-modal{width:calc(100vw - 16px);height:calc(100dvh - 16px);border-radius:14px}}",
    ].join("");
    document.head.appendChild(style);
  }

  var currentScript = document.currentScript;
  var defaultOrigin = resolveScriptOrigin(currentScript);

  var state = window.__TRELLIS_EMBED_STATE__ || {
    initialized: false,
    defaultOrigin: defaultOrigin,
    overlayEl: null,
    iframeEl: null,
    activeOrigin: null,
    onSuccess: null,
    onClose: null,
    previousOverflow: "",
    lastFocusEl: null,
  };
  state.defaultOrigin = defaultOrigin;
  window.__TRELLIS_EMBED_STATE__ = state;

  function closeModal() {
    if (state.overlayEl && state.overlayEl.parentNode) {
      state.overlayEl.parentNode.removeChild(state.overlayEl);
    }
    state.overlayEl = null;
    state.iframeEl = null;
    state.activeOrigin = null;
    document.body.style.overflow = state.previousOverflow || "";

    var prevFocus = state.lastFocusEl;
    state.lastFocusEl = null;
    if (prevFocus && typeof prevFocus.focus === "function") {
      try {
        prevFocus.focus();
      } catch (_) {
        // Ignore focus errors
      }
    }

    var cb = state.onClose;
    state.onClose = null;
    state.onSuccess = null;
    if (typeof cb === "function") {
      try {
        cb();
      } catch (_) {
        // Ignore host callback errors
      }
    }
  }

  function openModal(options) {
    if (!options || !isLikelyWAddress(options.wAddress)) {
      console.error("[TrellisCheckout] A valid 69-character W... virtual address is required.");
      return;
    }

    injectStyles();
    closeModal();

    var fallbackOrigin = normalizeHttpOrigin(
      state.defaultOrigin || window.location.origin,
      "http://localhost:3000"
    );
    var hostOrigin = normalizeHttpOrigin(options.origin, fallbackOrigin);

    var modalTheme =
      options.theme === "light" || options.theme === "dark"
        ? options.theme
        : "dark";

    var url = new URL("/pay/" + encodeURIComponent(options.wAddress.trim()), hostOrigin);
    url.searchParams.set("embed", "1");
    url.searchParams.set("parent_origin", window.location.origin);
    if (options.theme === "light" || options.theme === "dark") {
      url.searchParams.set("theme", options.theme);
    }
    if (options.amount !== undefined && options.amount !== null && String(options.amount).trim() !== "") {
      url.searchParams.set("amount", String(options.amount).trim());
    }
    if (options.asset) {
      url.searchParams.set("asset", String(options.asset).trim().toUpperCase());
    }
    if (options.item) {
      url.searchParams.set("item", String(options.item).trim().slice(0, 80));
    }

    var overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.className = "trellis-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Trellis Checkout");

    var modal = document.createElement("div");
    modal.className = "trellis-modal";
    modal.setAttribute("data-trellis-theme", modalTheme);

    var bar = document.createElement("div");
    bar.className = "trellis-modal-bar";

    var brand = document.createElement("span");
    brand.className = "trellis-modal-brand";
    brand.innerHTML = PRISM_SVG + "<span>Trellis Checkout</span>";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "trellis-modal-close";
    closeBtn.setAttribute("aria-label", "Close Trellis Checkout");
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", closeModal);

    bar.appendChild(brand);
    bar.appendChild(closeBtn);

    var body = document.createElement("div");
    body.className = "trellis-modal-body";

    var loading = document.createElement("div");
    loading.className = "trellis-modal-loading";
    loading.textContent = "Loading Trellis Checkout\u2026";

    var iframe = document.createElement("iframe");
    iframe.className = "trellis-modal-iframe";
    iframe.src = url.toString();
    iframe.title = "Trellis Checkout";
    iframe.setAttribute("allow", "clipboard-write");
    iframe.addEventListener("load", function () {
      loading.style.opacity = "0";
      window.setTimeout(function () {
        if (loading.parentNode) loading.parentNode.removeChild(loading);
      }, 220);
    });

    body.appendChild(loading);
    body.appendChild(iframe);
    modal.appendChild(bar);
    modal.appendChild(body);
    overlay.appendChild(modal);

    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) closeModal();
    });

    state.lastFocusEl = document.activeElement;
    state.previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    state.overlayEl = overlay;
    state.iframeEl = iframe;
    state.activeOrigin = hostOrigin;
    state.onSuccess = typeof options.onSuccess === "function" ? options.onSuccess : null;
    state.onClose = typeof options.onClose === "function" ? options.onClose : null;

    document.body.appendChild(overlay);
    closeBtn.focus();
  }

  function handleMessage(event) {
    if (!state.iframeEl || !state.activeOrigin) return;
    if (event.origin !== state.activeOrigin) return;
    if (event.source !== state.iframeEl.contentWindow) return;

    var payload = event.data;
    if (!payload || payload.source !== "trellis-checkout") return;

    if (payload.type === "trellis:payment.settled") {
      var detail = payload.data || {};
      if (typeof state.onSuccess === "function") {
        try {
          state.onSuccess(detail);
        } catch (_) {
          // Ignore host callback errors
        }
      }
      try {
        window.dispatchEvent(new CustomEvent("trellis:payment.settled", { detail: detail }));
      } catch (_) {
        // Ignore CustomEvent error
      }
    } else if (payload.type === "trellis:close") {
      closeModal();
    }
  }

  function handleKeyDown(event) {
    if (event.key === "Escape" && state.overlayEl) {
      closeModal();
    }
  }

  function handleDocumentClick(event) {
    var target = event.target;
    if (!target || typeof target.closest !== "function") return;
    var trigger = target.closest("[data-trellis-w-address]");
    if (!trigger) return;
    var wAddr = trigger.getAttribute("data-trellis-w-address");
    if (!isLikelyWAddress(wAddr)) return;
    event.preventDefault();
    openModal({
      wAddress: wAddr,
      amount: trigger.getAttribute("data-trellis-amount") || undefined,
      asset: trigger.getAttribute("data-trellis-asset") || undefined,
      item: trigger.getAttribute("data-trellis-item") || undefined,
      origin: trigger.getAttribute("data-trellis-origin") || undefined,
      theme: trigger.getAttribute("data-trellis-theme") || undefined,
    });
  }

  if (!state.initialized) {
    state.initialized = true;
    window.addEventListener("message", handleMessage);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("click", handleDocumentClick);
  }

  // Expose programmatic API globally
  window.TrellisCheckout = {
    open: openModal,
    close: closeModal,
  };

  // Auto-render drop-in button if the <script> tag specifies data-w-address
  if (currentScript) {
    var scriptW = currentScript.getAttribute("data-w-address");
    if (isLikelyWAddress(scriptW)) {
      injectStyles();
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "trellis-embed-btn";
      var btnTheme = currentScript.getAttribute("data-theme");
      if (btnTheme === "light" || btnTheme === "dark") {
        btn.setAttribute("data-trellis-theme", btnTheme);
      }
      var amountAttr = currentScript.getAttribute("data-amount") || "";
      var assetAttr = (currentScript.getAttribute("data-asset") || "XLM").toUpperCase();
      var itemAttr = currentScript.getAttribute("data-item") || "";
      var labelAttr =
        currentScript.getAttribute("data-label") ||
        (amountAttr ? "Pay " + amountAttr + " " + assetAttr + " with Trellis" : "Pay with Trellis");
      btn.innerHTML = PRISM_SVG + "<span></span>";
      btn.querySelector("span").textContent = labelAttr;
      btn.addEventListener("click", function () {
        openModal({
          wAddress: scriptW,
          amount: amountAttr || undefined,
          asset: assetAttr,
          item: itemAttr || undefined,
          theme: btnTheme === "light" || btnTheme === "dark" ? btnTheme : undefined,
          origin: resolveScriptOrigin(currentScript),
        });
      });
      if (currentScript.parentNode && currentScript.parentNode !== document.head) {
        currentScript.parentNode.insertBefore(btn, currentScript.nextSibling);
      } else if (document.body) {
        document.body.appendChild(btn);
      } else {
        document.addEventListener(
          "DOMContentLoaded",
          function () {
            if (document.body) document.body.appendChild(btn);
          },
          { once: true }
        );
      }
    }
  }
})();

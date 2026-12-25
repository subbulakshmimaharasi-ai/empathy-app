/* ============================================================
   EMPATHIX Shared Client Utilities & Accessibility Engine
   ============================================================ */

(function () {
  const STORAGE_KEY = "empathix_a11y_settings";

  const DEFAULT_SETTINGS = {
    large_text: false,
    high_contrast: false,
    reduced_motion: false,
    readable_font: false,
    preferred_language: "en-IN",
    tts_rate: 1.0,
  };

  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute("content") : "";
  }

  function loadStoredSettings() {
    if (window.EMPATHIX_USER_SETTINGS) {
      return Object.assign({}, DEFAULT_SETTINGS, window.EMPATHIX_USER_SETTINGS);
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return Object.assign({}, DEFAULT_SETTINGS, JSON.parse(raw));
      }
    } catch (_) {
      // ignore storage errors
    }
    return Object.assign({}, DEFAULT_SETTINGS);
  }

  function applySettings(settings) {
    const root = document.documentElement;
    root.classList.toggle("a11y-large-text", Boolean(settings.large_text));
    root.classList.toggle("a11y-high-contrast", Boolean(settings.high_contrast));
    root.classList.toggle("a11y-reduced-motion", Boolean(settings.reduced_motion));
    root.classList.toggle("a11y-readable-font", Boolean(settings.readable_font));

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (_) {
      // ignore storage errors
    }

    // Update quick toggle button states if present
    document.querySelectorAll("[data-a11y-toggle]").forEach((btn) => {
      const key = btn.getAttribute("data-a11y-toggle");
      const active = Boolean(settings[key]);
      btn.setAttribute("aria-pressed", String(active));
      btn.classList.toggle("btn-primary", active);
      btn.classList.toggle("btn-soft", !active);
    });
  }

  async function saveSettings(partial) {
    const merged = Object.assign({}, loadStoredSettings(), partial);
    applySettings(merged);
    if (window.EMPATHIX_LOGGED_IN) {
      window.EMPATHIX_USER_SETTINGS = merged;
      try {
        const res = await fetch("/api/settings", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": getCsrfToken(),
          },
          body: JSON.stringify(merged),
        });
        if (!res.ok) {
          showToast("Saved locally, but could not sync to server.", "warning");
        }
      } catch (_) {
        showToast("Saved locally (offline mode).", "warning");
      }
    }
    return merged;
  }

  function announce(message) {
    const live = document.getElementById("a11y-live-region");
    if (!live) return;
    live.textContent = "";
    setTimeout(() => {
      live.textContent = message;
    }, 30);
  }

  function showToast(message, type = "info") {
    let container = document.getElementById("toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "toast-container";
      container.className = "toast-container";
      container.setAttribute("aria-live", "polite");
      document.body.appendChild(container);
    }
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    announce(message);
    setTimeout(() => {
      toast.remove();
    }, 4200);
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add("open");
    el.setAttribute("aria-hidden", "false");
    const firstFocusable = el.querySelector("button, input, textarea, select, a");
    if (firstFocusable) firstFocusable.focus();
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove("open");
    el.setAttribute("aria-hidden", "true");
  }

  // Expose helper API globally
  window.EMPATHIX = {
    getCsrfToken,
    getSettings: loadStoredSettings,
    applySettings,
    saveSettings,
    showToast,
    announce,
    openModal,
    closeModal,
    async apiFetch(url, options = {}) {
      const headers = Object.assign(
        {
          "X-CSRF-Token": getCsrfToken(),
        },
        options.headers || {}
      );
      if (options.body && typeof options.body === "object" && !(options.body instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(options.body);
      }
      const response = await fetch(url, Object.assign({}, options, { headers }));
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const err = new Error(data.error || `Request failed (${response.status})`);
        err.status = response.status;
        err.data = data;
        throw err;
      }
      return data;
    },
  };

  // Apply settings immediately on load
  applySettings(loadStoredSettings());

  document.addEventListener("DOMContentLoaded", () => {
    // Re-sync quick toggle buttons after DOM is ready
    applySettings(loadStoredSettings());

    // Mobile sidebar toggle
    const menuBtn = document.getElementById("mobile-menu-btn");
    const sidebar = document.getElementById("app-sidebar");
    const overlay = document.getElementById("sidebar-overlay");

    function closeSidebar() {
      if (sidebar) sidebar.classList.remove("open");
      if (overlay) overlay.classList.remove("open");
      if (menuBtn) menuBtn.setAttribute("aria-expanded", "false");
    }

    if (menuBtn && sidebar) {
      menuBtn.addEventListener("click", () => {
        const isOpen = sidebar.classList.toggle("open");
        if (overlay) overlay.classList.toggle("open", isOpen);
        menuBtn.setAttribute("aria-expanded", String(isOpen));
      });
    }
    if (overlay) {
      overlay.addEventListener("click", closeSidebar);
    }

    // Quick accessibility toggle buttons
    document.querySelectorAll("[data-a11y-toggle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const key = btn.getAttribute("data-a11y-toggle");
        const current = loadStoredSettings();
        const nextVal = !current[key];
        await saveSettings({ [key]: nextVal });
        const label = key.replace("_", " ");
        showToast(`${label.charAt(0).toUpperCase() + label.slice(1)} ${nextVal ? "enabled" : "disabled"}.`, "info");
      });
    });

    // Show/hide password toggle
    document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.getAttribute("data-toggle-password");
        const input = document.getElementById(targetId);
        if (!input) return;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
        btn.setAttribute("aria-pressed", String(show));
      });
    });

    // Close modals via data-close-modal or Escape key
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
    });

    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop.open").forEach((m) => closeModal(m.id));
        closeSidebar();
      }
    });
  });
})();

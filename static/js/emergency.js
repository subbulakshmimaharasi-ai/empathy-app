/* ============================================================
   EMPATHIX Emergency Help Client
   - Never sends messages automatically.
   - Always requires explicit confirmation via modal dialog.
   - Honestly shows delivery status (SMTP vs local log + mailto/sms/tel).
   ============================================================ */

(function () {
  const contactSelect = document.getElementById("emg-contact-select");
  const messageInput = document.getElementById("emg-message");
  const locationInput = document.getElementById("emg-location");
  const getLocBtn = document.getElementById("emg-location-btn");
  const triggerBtn = document.getElementById("emg-trigger-btn");
  const confirmSendBtn = document.getElementById("emg-confirm-send-btn");
  const confirmSummary = document.getElementById("emg-confirm-summary");
  const resultBanner = document.getElementById("emg-result-banner");
  const contactForm = document.getElementById("emg-contact-form");

  if (!triggerBtn) return;

  getLocBtn?.addEventListener("click", () => {
    if (!navigator.geolocation) {
      window.EMPATHIX.showToast("Geolocation is not supported in this browser.", "warning");
      return;
    }
    getLocBtn.disabled = true;
    getLocBtn.textContent = "Getting location...";
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(5);
        const lng = pos.coords.longitude.toFixed(5);
        locationInput.value = `https://maps.google.com/?q=${lat},${lng}`;
        window.EMPATHIX.showToast("Location added to message.", "success");
        getLocBtn.disabled = false;
        getLocBtn.textContent = "Update Location";
      },
      () => {
        window.EMPATHIX.showToast("Location permission denied or unavailable. You can type your location manually.", "warning");
        getLocBtn.disabled = false;
        getLocBtn.textContent = "Include Location";
      },
      { timeout: 10000 }
    );
  });

  // Step 1: Open confirmation modal (NEVER sends immediately)
  triggerBtn.addEventListener("click", () => {
    const contactId = contactSelect ? contactSelect.value : "";
    const msg = (messageInput ? messageInput.value : "").trim();
    if (!contactId) {
      window.EMPATHIX.showToast("Please add and select a trusted contact first.", "warning");
      document.getElementById("contact-name")?.focus();
      return;
    }
    if (!msg) {
      window.EMPATHIX.showToast("Please enter an emergency message.", "warning");
      messageInput?.focus();
      return;
    }

    const opt = contactSelect.options[contactSelect.selectedIndex];
    const contactName = opt.getAttribute("data-name") || opt.textContent;
    const contactDest = opt.getAttribute("data-dest") || "";
    const loc = (locationInput ? locationInput.value : "").trim();

    confirmSummary.innerHTML = "";
    const lines = [
      ["Recipient", `${contactName}${contactDest ? ` (${contactDest})` : ""}`],
      ["Message", msg],
      ["Location", loc || "Not attached"],
    ];
    lines.forEach(([label, val]) => {
      const p = document.createElement("p");
      p.style.marginBottom = "0.5rem";
      const strong = document.createElement("strong");
      strong.textContent = `${label}: `;
      p.appendChild(strong);
      p.appendChild(document.createTextNode(val));
      confirmSummary.appendChild(p);
    });

    window.EMPATHIX.openModal("emg-confirm-modal");
  });

  // Step 2: Send ONLY after user clicks Confirm
  confirmSendBtn?.addEventListener("click", async () => {
    confirmSendBtn.disabled = true;
    confirmSendBtn.textContent = "Processing...";
    try {
      const res = await window.EMPATHIX.apiFetch("/api/emergency/send", {
        method: "POST",
        body: {
          contact_id: Number(contactSelect.value),
          message: messageInput.value.trim(),
          location: (locationInput ? locationInput.value : "").trim(),
        },
      });

      window.EMPATHIX.closeModal("emg-confirm-modal");
      resultBanner.style.display = "block";

      const isSent = res.status === "sent_email";
      const cls = isSent ? "alert-success" : "alert-warning";
      let actionsHtml = "";
      if (res.mailto_url) {
        actionsHtml += `<a class="btn btn-sm btn-primary" href="${res.mailto_url}">Open Email App</a> `;
      }
      if (res.sms_url) {
        actionsHtml += `<a class="btn btn-sm btn-secondary" href="${res.sms_url}">Open SMS App</a> `;
      }
      if (res.tel_url) {
        actionsHtml += `<a class="btn btn-sm btn-danger" href="${res.tel_url}">Call Contact</a>`;
      }

      resultBanner.innerHTML = `
        <div class="alert ${cls}" role="status">
          <div style="width:100%;">
            <strong style="display:block;margin-bottom:0.35rem;">${res.title}</strong>
            <p style="margin-bottom:0.75rem;color:inherit;">${res.delivery_note}</p>
            <div class="row-wrap">${actionsHtml}</div>
          </div>
        </div>
      `;

      window.EMPATHIX.showToast(res.title, isSent ? "success" : "warning");

      // Refresh history table cleanly
      const tbody = document.getElementById("emg-history-body");
      if (tbody && res.alert) {
        const emptyRow = tbody.querySelector(".empty-row");
        if (emptyRow) emptyRow.remove();
        const tr = document.createElement("tr");
        const statusBadge = isSent
          ? '<span class="badge badge-green">Email Sent</span>'
          : '<span class="badge badge-amber">Logged Locally (Not Sent)</span>';
        tr.innerHTML = `
          <td>${escapeHtml(res.alert.created_at)}</td>
          <td><strong>${escapeHtml(res.alert.contact_name)}</strong></td>
          <td>${escapeHtml(res.alert.message)}</td>
          <td>${statusBadge}</td>
        `;
        tbody.prepend(tr);
      }
    } catch (err) {
      window.EMPATHIX.showToast(err.message || "Could not process emergency alert.", "error");
    } finally {
      confirmSendBtn.disabled = false;
      confirmSendBtn.textContent = "Confirm & Send Alert";
    }
  });

  // Delete contact buttons
  document.querySelectorAll("[data-delete-contact]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-delete-contact");
      if (!confirm("Remove this trusted contact?")) return;
      try {
        await window.EMPATHIX.apiFetch(`/api/contacts/${id}`, { method: "DELETE" });
        window.EMPATHIX.showToast("Trusted contact removed.", "info");
        setTimeout(() => window.location.reload(), 400);
      } catch (err) {
        window.EMPATHIX.showToast(err.message || "Failed to delete contact.", "error");
      }
    });
  });

  // Validate contact form has either phone or email
  contactForm?.addEventListener("submit", (e) => {
    const phone = (document.getElementById("contact-phone")?.value || "").trim();
    const email = (document.getElementById("contact-email")?.value || "").trim();
    if (!phone && !email) {
      e.preventDefault();
      window.EMPATHIX.showToast("Please provide at least a phone number or an email address.", "warning");
    }
  });

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
})();

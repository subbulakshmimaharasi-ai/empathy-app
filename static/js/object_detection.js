/* ============================================================
   EMPATHIX AI Object Detection Client
   Supports Live Webcam + Image Upload via /api/objects/detect
   Uses real pretrained EfficientDet-Lite0 (MediaPipe).
   ============================================================ */

(function () {
  let stream = null;
  let running = false;
  let inFlight = false;
  let timer = null;
  let lastDetections = [];
  let lastSpokenAt = 0;
  let currentMode = "webcam";

  const video = document.getElementById("obj-video");
  const overlay = document.getElementById("obj-overlay");
  const ctx = overlay ? overlay.getContext("2d") : null;
  const previewImg = document.getElementById("obj-preview-img");
  const placeholder = document.getElementById("obj-placeholder");
  const statusDot = document.getElementById("obj-live-dot");
  const statusText = document.getElementById("obj-status-text");
  const startBtn = document.getElementById("obj-start-btn");
  const stopBtn = document.getElementById("obj-stop-btn");
  const speakBtn = document.getElementById("obj-speak-btn");
  const autoSpeakCheck = document.getElementById("obj-auto-speak");
  const speakLangSelect = document.getElementById("obj-lang");
  const thresholdInput = document.getElementById("obj-threshold");
  const thresholdVal = document.getElementById("obj-threshold-val");
  const resultsBody = document.getElementById("obj-results-body");
  const summaryEl = document.getElementById("obj-summary");
  const fileInput = document.getElementById("obj-file-input");
  const webcamControls = document.getElementById("obj-webcam-controls");
  const uploadControls = document.getElementById("obj-upload-controls");

  if (!overlay || !resultsBody) return;

  const captureCanvas = document.createElement("canvas");
  const captureCtx = captureCanvas.getContext("2d");

  function setStatus(active, text) {
    if (statusDot) statusDot.classList.toggle("active", active);
    if (statusText) statusText.textContent = text;
  }

  function clearOverlay() {
    ctx.clearRect(0, 0, overlay.width, overlay.height);
  }

  function drawDetections(detections, srcW, srcH, drawMode = "cover") {
    const stageW = overlay.clientWidth || srcW;
    const stageH = overlay.clientHeight || srcH;
    overlay.width = stageW;
    overlay.height = stageH;
    ctx.clearRect(0, 0, stageW, stageH);

    // Compute mapping matching CSS object-fit: cover / contain
    const scaleX = stageW / srcW;
    const scaleY = stageH / srcH;
    const scale = drawMode === "contain" ? Math.min(scaleX, scaleY) : Math.max(scaleX, scaleY);
    const renderW = srcW * scale;
    const renderH = srcH * scale;
    const offsetX = (stageW - renderW) / 2;
    const offsetY = (stageH - renderH) / 2;

    detections.forEach((det) => {
      const b = det.box;
      const x = offsetX + b.x * scale;
      const y = offsetY + b.y * scale;
      const w = b.w * scale;
      const h = b.h * scale;
      const pct = Math.round(det.confidence * 100);
      const label = `${det.label} ${pct}%`;

      ctx.strokeStyle = "#0ea5e9";
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, h);

      ctx.font = "bold 14px system-ui, sans-serif";
      const textW = ctx.measureText(label).width;
      const tagY = Math.max(0, y - 26);
      ctx.fillStyle = "#0284c7";
      ctx.fillRect(x, tagY, textW + 14, 24);

      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, x + 7, tagY + 17);
    });
  }

  function renderResults(detections) {
    lastDetections = detections;
    if (!detections.length) {
      resultsBody.innerHTML = '<tr><td colspan="3" style="color:var(--text-muted);text-align:center;">No everyday objects detected above threshold.</td></tr>';
      summaryEl.textContent = "No objects detected above the selected confidence threshold.";
      return;
    }

    const counts = {};
    detections.forEach((d) => {
      counts[d.label] = (counts[d.label] || 0) + 1;
    });
    const summaryParts = Object.entries(counts).map(([k, v]) => (v > 1 ? `${v} ${k}s` : `1 ${k}`));
    summaryEl.textContent = `Detected: ${summaryParts.join(", ")}.`;

    resultsBody.innerHTML = detections
      .map((d) => {
        const pct = Math.round(d.confidence * 100);
        return `
          <tr>
            <td><strong>${escapeHtml(d.label)}</strong>${d.tamil_label ? `<br><small style="color:var(--text-muted);">${escapeHtml(d.tamil_label)}</small>` : ""}</td>
            <td>
              <div style="display:flex;align-items:center;gap:0.5rem;">
                <div class="conf-bar" style="max-width:110px;"><span style="width:${pct}%"></span></div>
                <span>${pct}%</span>
              </div>
            </td>
            <td>${escapeHtml(d.position || "center")}</td>
          </tr>
        `;
      })
      .join("");
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function buildSpeechSummary(detections, lang) {
    if (!detections.length) {
      return lang === "ta-IN" ? "எந்த பொருளும் கண்டறியப்படவில்லை." : "No common objects detected.";
    }
    const items = detections.slice(0, 5).map((d) => {
      const name = lang === "ta-IN" && d.tamil_label ? d.tamil_label : d.label;
      return `${name} (${Math.round(d.confidence * 100)}%)`;
    });
    if (lang === "ta-IN") {
      return `கண்டறியப்பட்டவை: ${items.join(", ")}`;
    }
    return `Detected ${detections.length} object${detections.length > 1 ? "s" : ""}: ${items.join(", ")}.`;
  }

  function speakObjects(force = false) {
    if (!("speechSynthesis" in window)) {
      if (force) window.EMPATHIX.showToast("Speech synthesis not supported in this browser.", "warning");
      return;
    }
    const now = Date.now();
    if (!force && now - lastSpokenAt < 5000) return;
    if (!force && !lastDetections.length) return;

    const lang = speakLangSelect ? speakLangSelect.value : "en-IN";
    const text = buildSpeechSummary(lastDetections, lang);
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    window.speechSynthesis.speak(utter);
    lastSpokenAt = now;
  }

  async function detectDataUrl(imageDataUrl, srcW, srcH, sourceType) {
    const threshold = parseFloat(thresholdInput ? thresholdInput.value : "0.4");
    const res = await window.EMPATHIX.apiFetch("/api/objects/detect", {
      method: "POST",
      body: {
        image: imageDataUrl,
        threshold,
        source_type: sourceType,
      },
    });

    if (!res.model_ready) {
      setStatus(false, "Object model unavailable");
      summaryEl.textContent = res.message || "Pretrained object detection model could not be loaded.";
      window.EMPATHIX.showToast(summaryEl.textContent, "error");
      if (sourceType === "webcam") stopCamera();
      return;
    }

    const detections = res.detections || [];
    drawDetections(detections, res.image_width || srcW, res.image_height || srcH, sourceType === "upload" ? "contain" : "cover");
    renderResults(detections);
    setStatus(sourceType === "webcam" ? running : false, `${detections.length} object(s) detected`);

    if (autoSpeakCheck && autoSpeakCheck.checked) {
      speakObjects(sourceType === "upload");
    }
  }

  async function processWebcamFrame() {
    if (!running || inFlight || video.readyState < 2) return;
    inFlight = true;
    try {
      const targetW = 512;
      const scale = targetW / (video.videoWidth || 640);
      const targetH = Math.round((video.videoHeight || 480) * scale);
      captureCanvas.width = targetW;
      captureCanvas.height = targetH;
      captureCtx.drawImage(video, 0, 0, targetW, targetH);
      const url = captureCanvas.toDataURL("image/jpeg", 0.72);
      await detectDataUrl(url, targetW, targetH, "webcam");
    } catch (err) {
      if (running) {
        setStatus(true, "Detection warning");
      }
    } finally {
      inFlight = false;
    }
  }

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      window.EMPATHIX.showToast("Webcam is not supported in this browser.", "error");
      return;
    }
    try {
      setStatus(false, "Requesting camera permission...");
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      video.srcObject = stream;
      video.style.display = "block";
      if (previewImg) previewImg.style.display = "none";
      if (placeholder) placeholder.style.display = "none";
      await video.play();

      running = true;
      startBtn.disabled = true;
      stopBtn.disabled = false;
      setStatus(true, "Live · Loading EfficientDet-Lite0...");
      timer = setInterval(processWebcamFrame, 650);
    } catch (err) {
      let msg = "Could not access camera.";
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        msg = "Camera permission denied. Allow camera access or switch to the Upload Image tab.";
      }
      setStatus(false, "Camera stopped");
      window.EMPATHIX.showToast(msg, "error");
    }
  }

  function stopCamera() {
    running = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    video.srcObject = null;
    clearOverlay();
    if (currentMode === "webcam" && placeholder) placeholder.style.display = "block";
    startBtn.disabled = false;
    stopBtn.disabled = true;
    setStatus(false, "Camera stopped");
  }

  // Mode Tabs (Webcam vs Image Upload)
  document.querySelectorAll("[data-obj-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-obj-tab");
      currentMode = mode;
      document.querySelectorAll("[data-obj-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      if (mode === "webcam") {
        webcamControls.style.display = "flex";
        uploadControls.style.display = "none";
        if (previewImg) previewImg.style.display = "none";
        video.style.display = "block";
        if (!running && placeholder) placeholder.style.display = "block";
        clearOverlay();
      } else {
        stopCamera();
        webcamControls.style.display = "none";
        uploadControls.style.display = "flex";
        video.style.display = "none";
        if (!previewImg.src && placeholder) placeholder.style.display = "block";
      }
    });
  });

  fileInput?.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      window.EMPATHIX.showToast("Please choose a valid image file (JPG, PNG, WebP).", "warning");
      return;
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
      const dataUrl = e.target.result;
      previewImg.src = dataUrl;
      previewImg.style.display = "block";
      if (placeholder) placeholder.style.display = "none";
      setStatus(false, "Analyzing image...");

      previewImg.onload = async () => {
        try {
          await detectDataUrl(dataUrl, previewImg.naturalWidth, previewImg.naturalHeight, "upload");
        } catch (err) {
          window.EMPATHIX.showToast(err.message || "Image detection failed.", "error");
          setStatus(false, "Error");
        }
      };
    };
    reader.readAsDataURL(file);
  });

  startBtn?.addEventListener("click", startCamera);
  stopBtn?.addEventListener("click", stopCamera);
  speakBtn?.addEventListener("click", () => speakObjects(true));
  thresholdInput?.addEventListener("input", () => {
    thresholdVal.textContent = `${Math.round(parseFloat(thresholdInput.value) * 100)}%`;
  });

  window.addEventListener("beforeunload", stopCamera);
})();

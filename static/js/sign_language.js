/* ============================================================
   EMPATHIX Sign Language Recognition Client
   Uses webcam (with user permission) -> /api/sign/detect (MediaPipe)
   Draws real 21-point hand landmarks & builds readable text.
   ============================================================ */

(function () {
  const HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17],
  ];

  let stream = null;
  let running = false;
  let inFlight = false;
  let timer = null;
  let lastGesture = "";
  let lastAddedGesture = "";
  let stableCount = 0;

  const video = document.getElementById("sign-video");
  const overlay = document.getElementById("sign-overlay");
  const ctx = overlay ? overlay.getContext("2d") : null;
  const placeholder = document.getElementById("sign-placeholder");
  const statusDot = document.getElementById("sign-live-dot");
  const statusText = document.getElementById("sign-status-text");
  const startBtn = document.getElementById("sign-start-btn");
  const stopBtn = document.getElementById("sign-stop-btn");
  const gestureOut = document.getElementById("sign-gesture-output");
  const tamilOut = document.getElementById("sign-tamil-output");
  const detailOut = document.getElementById("sign-detail-output");
  const handBadge = document.getElementById("sign-hand-badge");
  const sentenceEl = document.getElementById("sign-sentence");
  const autoAddCheck = document.getElementById("sign-auto-add");
  const autoSpeakCheck = document.getElementById("sign-auto-speak");

  if (!video || !overlay) return;

  const captureCanvas = document.createElement("canvas");
  const captureCtx = captureCanvas.getContext("2d");

  function setStatus(active, text) {
    if (statusDot) statusDot.classList.toggle("active", active);
    if (statusText) statusText.textContent = text;
  }

  function resizeOverlay() {
    const w = video.videoWidth || 640;
    const h = video.videoHeight || 400;
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w;
      overlay.height = h;
    }
  }

  function drawLandmarks(landmarksList) {
    resizeOverlay();
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (!landmarksList || !landmarksList.length) return;

    const w = overlay.width;
    const h = overlay.height;

    landmarksList.forEach((landmarks) => {
      // Mirror X coordinate so overlay matches the mirrored video feed
      const pts = landmarks.map((pt) => ({
        x: (1 - pt.x) * w,
        y: pt.y * h,
      }));

      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      HAND_CONNECTIONS.forEach(([a, b]) => {
        if (pts[a] && pts[b]) {
          ctx.beginPath();
          ctx.moveTo(pts[a].x, pts[a].y);
          ctx.lineTo(pts[b].x, pts[b].y);
          ctx.stroke();
        }
      });

      pts.forEach((p, idx) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, idx === 0 ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = [4, 8, 12, 16, 20].includes(idx) ? "#facc15" : "#ffffff";
        ctx.fill();
        ctx.strokeStyle = "#0369a1";
        ctx.lineWidth = 1.8;
        ctx.stroke();
      });
    });
  }

  function appendWord(word) {
    if (!word || word === "Unknown Gesture") return;
    const current = sentenceEl.value.trim();
    sentenceEl.value = current ? `${current} ${word}` : word;
    window.EMPATHIX.announce(`Added gesture ${word} to text output.`);
  }

  function speakText(text) {
    if (!text || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-IN";
    window.speechSynthesis.speak(utter);
  }

  async function processFrame() {
    if (!running || inFlight || video.readyState < 2) return;
    inFlight = true;

    try {
      const targetW = 480;
      const scale = targetW / (video.videoWidth || 640);
      const targetH = Math.round((video.videoHeight || 480) * scale);
      captureCanvas.width = targetW;
      captureCanvas.height = targetH;
      captureCtx.drawImage(video, 0, 0, targetW, targetH);

      const imageData = captureCanvas.toDataURL("image/jpeg", 0.72);
      const res = await window.EMPATHIX.apiFetch("/api/sign/detect", {
        method: "POST",
        body: { image: imageData },
      });

      if (!running) return;

      if (!res.model_ready) {
        setStatus(false, "AI model unavailable");
        detailOut.textContent = res.message || "MediaPipe model could not be loaded.";
        stopCamera();
        window.EMPATHIX.showToast(detailOut.textContent, "error");
        return;
      }

      if (res.hand_detected) {
        drawLandmarks(res.landmarks || []);
        const gesture = res.gesture || "Unknown Gesture";
        gestureOut.textContent = gesture;
        tamilOut.textContent = res.tamil_meaning ? `Tamil: ${res.tamil_meaning}` : "";
        detailOut.textContent = res.description || "";
        if (handBadge) {
          handBadge.textContent = res.hand_label ? `${res.hand_label} hand detected` : "Hand detected";
          handBadge.className = "badge badge-green";
        }
        setStatus(true, `Live · ${gesture}`);

        if (gesture === lastGesture && gesture !== "Unknown Gesture") {
          stableCount += 1;
        } else {
          lastGesture = gesture;
          stableCount = 1;
          lastAddedGesture = "";
        }

        if (autoAddCheck && autoAddCheck.checked && stableCount >= 4 && gesture !== lastAddedGesture) {
          appendWord(gesture);
          lastAddedGesture = gesture;
          if (autoSpeakCheck && autoSpeakCheck.checked) {
            speakText(gesture);
          }
        }
      } else {
        ctx.clearRect(0, 0, overlay.width, overlay.height);
        gestureOut.textContent = "No hand detected";
        tamilOut.textContent = "";
        detailOut.textContent = "Place one hand clearly inside the camera frame with good lighting.";
        if (handBadge) {
          handBadge.textContent = "Waiting for hand";
          handBadge.className = "badge badge-blue";
        }
        lastGesture = "";
        stableCount = 0;
        setStatus(true, "Live · Scanning");
      }
    } catch (err) {
      if (running) {
        setStatus(true, "Processing warning");
        detailOut.textContent = err.message || "Frame detection error.";
      }
    } finally {
      inFlight = false;
    }
  }

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      window.EMPATHIX.showToast("Webcam access is not supported in this browser.", "error");
      return;
    }

    try {
      setStatus(false, "Requesting camera permission...");
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      video.srcObject = stream;
      await video.play();

      running = true;
      if (placeholder) placeholder.style.display = "none";
      startBtn.disabled = true;
      stopBtn.disabled = false;
      setStatus(true, "Live · Initializing MediaPipe...");
      window.EMPATHIX.showToast("Camera started. Show a supported hand gesture.", "success");

      timer = setInterval(processFrame, 280);
    } catch (err) {
      let msg = "Could not access webcam.";
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        msg = "Camera permission denied. Please allow camera access in your browser to use Sign Language Recognition.";
      } else if (err.name === "NotFoundError") {
        msg = "No webcam device was found on this computer.";
      }
      setStatus(false, "Camera stopped");
      window.EMPATHIX.showToast(msg, "error");
      if (detailOut) detailOut.textContent = msg;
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
    if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (placeholder) placeholder.style.display = "block";
    startBtn.disabled = false;
    stopBtn.disabled = true;
    setStatus(false, "Camera stopped");
    if (handBadge) {
      handBadge.textContent = "Camera off";
      handBadge.className = "badge badge-blue";
    }
  }

  startBtn.addEventListener("click", startCamera);
  stopBtn.addEventListener("click", stopCamera);

  document.getElementById("sign-add-btn")?.addEventListener("click", () => {
    if (lastGesture && lastGesture !== "Unknown Gesture") {
      appendWord(lastGesture);
    } else {
      window.EMPATHIX.showToast("No recognized gesture to add yet.", "warning");
    }
  });

  document.getElementById("sign-clear-btn")?.addEventListener("click", () => {
    sentenceEl.value = "";
    lastAddedGesture = "";
  });

  document.getElementById("sign-backspace-btn")?.addEventListener("click", () => {
    const words = sentenceEl.value.trim().split(/\s+/).filter(Boolean);
    words.pop();
    sentenceEl.value = words.join(" ");
  });

  document.getElementById("sign-speak-btn")?.addEventListener("click", () => {
    const txt = sentenceEl.value.trim();
    if (!txt) {
      window.EMPATHIX.showToast("Build or enter text first before speaking.", "warning");
      return;
    }
    speakText(txt);
  });

  document.getElementById("sign-save-btn")?.addEventListener("click", async () => {
    const txt = sentenceEl.value.trim();
    if (!txt) {
      window.EMPATHIX.showToast("Nothing to save yet.", "warning");
      return;
    }
    try {
      await window.EMPATHIX.apiFetch("/api/sign/save", {
        method: "POST",
        body: { text: txt, gesture_count: txt.split(/\s+/).length },
      });
      window.EMPATHIX.showToast("Recognized text saved to your history.", "success");
    } catch (err) {
      window.EMPATHIX.showToast(err.message || "Sign in to save history.", "warning");
    }
  });

  window.addEventListener("beforeunload", stopCamera);
})();

/* ============================================================
   EMPATHIX Voice Navigation (Web Speech Recognition API)
   Requests microphone permission only when user clicks the button.
   ============================================================ */

(function () {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  const COMMANDS = [
    { phrases: ["dashboard", "go to dashboard", "open dashboard", "home page", "main menu"], url: "/dashboard", label: "Dashboard" },
    { phrases: ["sign language", "open sign language", "gesture", "hand gesture"], url: "/sign-language", label: "Sign Language Recognition" },
    { phrases: ["text to speech", "open text to speech", "speak text", "tts", "read text"], url: "/text-to-speech", label: "Text to Speech" },
    { phrases: ["object detection", "open object detection", "detect objects", "camera detection", "what is around"], url: "/object-detection", label: "Object Detection" },
    { phrases: ["emergency", "emergency help", "open emergency", "sos", "help me"], url: "/emergency", label: "Emergency Help" },
    { phrases: ["settings", "accessibility", "open settings", "accessibility settings"], url: "/settings", label: "Accessibility Settings" },
    { phrases: ["about", "about project", "open about"], url: "/about", label: "About Project" },
    { phrases: ["welcome", "welcome page", "start page"], url: "/", label: "Welcome Page" },
    { phrases: ["login", "sign in", "open login"], url: "/login", label: "Login Page" },
    { phrases: ["register", "create account", "sign up"], url: "/register", label: "Registration Page" },
    { phrases: ["large text on", "big text on", "enable large text", "larger text"], action: () => window.EMPATHIX.saveSettings({ large_text: true }), label: "Large Text Enabled" },
    { phrases: ["large text off", "normal text", "disable large text"], action: () => window.EMPATHIX.saveSettings({ large_text: false }), label: "Normal Text Restored" },
    { phrases: ["high contrast on", "enable high contrast", "contrast mode"], action: () => window.EMPATHIX.saveSettings({ high_contrast: true }), label: "High Contrast Enabled" },
    { phrases: ["high contrast off", "disable high contrast", "normal contrast"], action: () => window.EMPATHIX.saveSettings({ high_contrast: false }), label: "Normal Contrast Restored" },
  ];

  let recognition = null;
  let isListening = false;

  function setStatus(text) {
    const statusEl = document.getElementById("voice-nav-status");
    const transcriptEl = document.getElementById("voice-nav-transcript");
    if (statusEl) statusEl.textContent = text;
    if (transcriptEl && text.startsWith("Heard:")) transcriptEl.textContent = text;
  }

  function setButtonsState(active) {
    document.querySelectorAll("[data-voice-nav-trigger]").forEach((btn) => {
      btn.classList.toggle("listening", active);
      btn.setAttribute("aria-pressed", String(active));
      const labelEl = btn.querySelector(".voice-btn-label");
      if (labelEl) labelEl.textContent = active ? "Listening..." : "Voice Nav";
    });
  }

  function handleTranscript(raw) {
    const text = raw.toLowerCase().trim();
    setStatus(`Heard: "${raw}"`);

    for (const cmd of COMMANDS) {
      if (cmd.phrases.some((p) => text.includes(p))) {
        window.EMPATHIX.showToast(`Voice command: ${cmd.label}`, "success");
        if (cmd.action) {
          cmd.action();
          return;
        }
        setStatus(`Opening ${cmd.label}...`);
        setTimeout(() => {
          window.location.href = cmd.url;
        }, 450);
        return;
      }
    }

    window.EMPATHIX.showToast(`Command not recognized: "${raw}". Try "Open Text to Speech" or "Go to Dashboard".`, "warning");
    setStatus(`No match for "${raw}". Try saying "Open Object Detection" or "Go to Dashboard".`);
  }

  function startVoiceNavigation(openModalToo = false) {
    if (openModalToo) {
      window.EMPATHIX.openModal("voice-nav-modal");
    }

    if (!SpeechRecognition) {
      const msg = "Speech Recognition is not supported in this browser. Please use Google Chrome or Microsoft Edge, or use the manual navigation buttons.";
      setStatus(msg);
      window.EMPATHIX.showToast(msg, "warning");
      return;
    }

    if (isListening && recognition) {
      recognition.stop();
      return;
    }

    recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      isListening = true;
      setButtonsState(true);
      setStatus("Listening... Say a command like \"Open Text to Speech\" or \"Go to Dashboard\".");
    };

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      handleTranscript(transcript);
    };

    recognition.onerror = (event) => {
      let msg = `Microphone error: ${event.error}`;
      if (event.error === "not-allowed") {
        msg = "Microphone permission was denied. Please allow microphone access in your browser settings or use manual navigation.";
      } else if (event.error === "no-speech") {
        msg = "No speech detected. Click Start Listening and try again.";
      }
      setStatus(msg);
      window.EMPATHIX.showToast(msg, "warning");
    };

    recognition.onend = () => {
      isListening = false;
      setButtonsState(false);
    };

    try {
      recognition.start();
    } catch (err) {
      isListening = false;
      setButtonsState(false);
      setStatus("Could not start microphone listening.");
    }
  }

  window.EMPATHIX_VOICE_NAV = { start: startVoiceNavigation };

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-voice-nav-trigger]").forEach((btn) => {
      btn.addEventListener("click", () => startVoiceNavigation(true));
    });
    const modalListenBtn = document.getElementById("voice-modal-listen-btn");
    if (modalListenBtn) {
      modalListenBtn.addEventListener("click", () => startVoiceNavigation(false));
    }
  });
})();

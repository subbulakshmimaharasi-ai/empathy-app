/* ============================================================
   EMPATHIX Text-to-Speech Controller
   Supports:
   1. Browser Web Speech API (instant Play / Pause / Resume / Stop)
   2. Flask backend gTTS MP3 fallback (/api/tts/speak) for Tamil & English
   ============================================================ */

(function () {
  const textInput = document.getElementById("tts-text");
  const langSelect = document.getElementById("tts-lang");
  const engineSelect = document.getElementById("tts-engine");
  const voiceSelect = document.getElementById("tts-voice");
  const voiceRow = document.getElementById("tts-voice-row");
  const rateInput = document.getElementById("tts-rate");
  const rateVal = document.getElementById("tts-rate-val");
  const pitchInput = document.getElementById("tts-pitch");
  const pitchVal = document.getElementById("tts-pitch-val");
  const playBtn = document.getElementById("tts-play-btn");
  const pauseBtn = document.getElementById("tts-pause-btn");
  const stopBtn = document.getElementById("tts-stop-btn");
  const statusEl = document.getElementById("tts-status");
  const voiceNotice = document.getElementById("tts-voice-notice");
  const audioEl = document.getElementById("tts-audio");
  const historyList = document.getElementById("tts-history-list");

  if (!textInput || !playBtn) return;

  let voices = [];
  let isPaused = false;
  let activeObjectUrl = null;
  let usingAudioEngine = false;

  const settings = window.EMPATHIX.getSettings();
  if (settings.preferred_language && langSelect) {
    langSelect.value = settings.preferred_language;
  }
  if (settings.tts_rate && rateInput) {
    rateInput.value = String(settings.tts_rate);
    rateVal.textContent = `${Number(settings.tts_rate).toFixed(1)}x`;
  }

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
  }

  function setControls(state) {
    // state: idle | playing | paused
    pauseBtn.disabled = state === "idle";
    stopBtn.disabled = state === "idle";
    if (state === "paused") {
      pauseBtn.textContent = "Resume";
    } else {
      pauseBtn.textContent = "Pause";
    }
  }

  function populateVoices() {
    if (!("speechSynthesis" in window)) {
      if (voiceNotice) {
        voiceNotice.style.display = "flex";
        voiceNotice.textContent = "Your browser does not support Web Speech Synthesis. Switching to Backend gTTS audio engine.";
      }
      if (engineSelect) engineSelect.value = "gtts";
      toggleEngineUI();
      return;
    }

    voices = window.speechSynthesis.getVoices() || [];
    const selectedLang = (langSelect.value || "en-IN").toLowerCase();
    const langPrefix = selectedLang.split("-")[0];

    const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
    const list = matching.length ? matching : voices;

    voiceSelect.innerHTML = "";
    list.forEach((voice) => {
      const opt = document.createElement("option");
      opt.value = voice.name;
      opt.textContent = `${voice.name} (${voice.lang})`;
      if (voice.lang.toLowerCase() === selectedLang) opt.selected = true;
      voiceSelect.appendChild(opt);
    });

    if (matching.length === 0 && engineSelect.value === "browser") {
      voiceNotice.style.display = "flex";
      if (langPrefix === "ta") {
        voiceNotice.textContent =
          "No Tamil voice pack is installed in this browser/OS. Choose the 'Backend Audio (gTTS)' engine below to generate real Tamil spoken audio (requires internet).";
      } else {
        voiceNotice.textContent = `No exact voice found for ${langSelect.value}. Using default available browser voice.`;
      }
    } else {
      voiceNotice.style.display = "none";
    }
  }

  function toggleEngineUI() {
    const isGtts = engineSelect.value === "gtts";
    if (voiceRow) voiceRow.style.display = isGtts ? "none" : "flex";
    if (isGtts) {
      voiceNotice.style.display = "flex";
      voiceNotice.textContent = "Using Flask backend gTTS engine (supports Tamil & English MP3 audio; requires internet connection).";
    } else {
      populateVoices();
    }
  }

  function stopAll() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (audioEl) {
      audioEl.pause();
      audioEl.currentTime = 0;
    }
    isPaused = false;
    usingAudioEngine = false;
    setControls("idle");
    setStatus("Stopped");
  }

  async function saveToHistory(text, lang) {
    if (!window.EMPATHIX_LOGGED_IN) return;
    try {
      const res = await window.EMPATHIX.apiFetch("/api/tts/history", {
        method: "POST",
        body: { text, language: lang },
      });
      if (res.item && historyList) {
        const emptyMsg = historyList.querySelector(".empty-history");
        if (emptyMsg) emptyMsg.remove();
        const row = document.createElement("div");
        row.className = "history-item";
        row.innerHTML = `
          <div>
            <strong style="display:block;"></strong>
            <small style="color:var(--text-muted);">${res.item.language}</small>
          </div>
          <button type="button" class="btn btn-sm btn-soft replay-btn">Load</button>
        `;
        row.querySelector("strong").textContent = res.item.text_content;
        row.querySelector(".replay-btn").addEventListener("click", () => {
          textInput.value = res.item.text_content;
          langSelect.value = res.item.language;
          toggleEngineUI();
        });
        historyList.prepend(row);
      }
    } catch (_) {
      // non-fatal
    }
  }

  async function playWithGtts(text, lang) {
    stopAll();
    usingAudioEngine = true;
    setStatus("Generating speech audio...");
    playBtn.disabled = true;

    try {
      const response = await fetch("/api/tts/speak", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": window.EMPATHIX.getCsrfToken(),
        },
        body: JSON.stringify({ text, language: lang }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || "Backend TTS failed.");
      }

      const blob = await response.blob();
      if (activeObjectUrl) URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = URL.createObjectURL(blob);
      audioEl.src = activeObjectUrl;
      audioEl.playbackRate = parseFloat(rateInput.value) || 1.0;
      await audioEl.play();
      setControls("playing");
      setStatus("Playing (Backend gTTS Audio)...");
      saveToHistory(text, lang);
    } catch (err) {
      setControls("idle");
      setStatus("Audio error");
      window.EMPATHIX.showToast(err.message || "Could not synthesize audio.", "error");
    } finally {
      playBtn.disabled = false;
    }
  }

  function playWithBrowser(text, lang) {
    if (!("speechSynthesis" in window)) {
      playWithGtts(text, lang);
      return;
    }

    stopAll();
    usingAudioEngine = false;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = parseFloat(rateInput.value) || 1.0;
    utter.pitch = parseFloat(pitchInput.value) || 1.0;

    const chosen = voices.find((v) => v.name === voiceSelect.value);
    if (chosen) utter.voice = chosen;

    utter.onstart = () => {
      setControls("playing");
      setStatus(`Speaking (${lang})...`);
    };
    utter.onpause = () => {
      isPaused = true;
      setControls("paused");
      setStatus("Paused");
    };
    utter.onresume = () => {
      isPaused = false;
      setControls("playing");
      setStatus(`Speaking (${lang})...`);
    };
    utter.onend = () => {
      isPaused = false;
      setControls("idle");
      setStatus("Finished speaking");
    };
    utter.onerror = (e) => {
      setControls("idle");
      setStatus(`Speech error: ${e.error}`);
      window.EMPATHIX.showToast("Browser speech failed. You can try the Backend gTTS engine.", "warning");
    };

    window.speechSynthesis.speak(utter);
    saveToHistory(text, lang);
  }

  if (audioEl) {
    audioEl.addEventListener("ended", () => {
      setControls("idle");
      setStatus("Finished speaking");
    });
  }

  playBtn.addEventListener("click", () => {
    const text = textInput.value.trim();
    if (!text) {
      window.EMPATHIX.showToast("Please enter some text first.", "warning");
      textInput.focus();
      return;
    }
    const lang = langSelect.value;
    if (engineSelect.value === "gtts") {
      playWithGtts(text, lang);
    } else {
      playWithBrowser(text, lang);
    }
  });

  pauseBtn.addEventListener("click", () => {
    if (usingAudioEngine && audioEl) {
      if (audioEl.paused) {
        audioEl.play();
        setControls("playing");
        setStatus("Playing (Backend gTTS Audio)...");
      } else {
        audioEl.pause();
        setControls("paused");
        setStatus("Paused");
      }
      return;
    }
    if (!("speechSynthesis" in window)) return;
    if (window.speechSynthesis.paused || isPaused) {
      window.speechSynthesis.resume();
      isPaused = false;
      setControls("playing");
      setStatus("Resumed");
    } else if (window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
      isPaused = true;
      setControls("paused");
      setStatus("Paused");
    }
  });

  stopBtn.addEventListener("click", stopAll);

  rateInput?.addEventListener("input", () => {
    rateVal.textContent = `${Number(rateInput.value).toFixed(1)}x`;
    if (audioEl) audioEl.playbackRate = Number(rateInput.value);
  });

  pitchInput?.addEventListener("input", () => {
    pitchVal.textContent = Number(pitchInput.value).toFixed(1);
  });

  langSelect?.addEventListener("change", () => {
    populateVoices();
    if (langSelect.value.startsWith("ta")) {
      const hasTa = voices.some((v) => v.lang.toLowerCase().startsWith("ta"));
      if (!hasTa && engineSelect.value === "browser") {
        engineSelect.value = "gtts";
        toggleEngineUI();
      }
    }
  });

  engineSelect?.addEventListener("change", toggleEngineUI);

  document.querySelectorAll("[data-sample-text]").forEach((chip) => {
    chip.addEventListener("click", () => {
      textInput.value = chip.getAttribute("data-sample-text");
      const sampleLang = chip.getAttribute("data-sample-lang");
      if (sampleLang && langSelect) {
        langSelect.value = sampleLang;
        if (sampleLang.startsWith("ta") && !voices.some((v) => v.lang.toLowerCase().startsWith("ta"))) {
          engineSelect.value = "gtts";
        }
        toggleEngineUI();
      }
      textInput.focus();
    });
  });

  document.querySelectorAll(".replay-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      textInput.value = btn.getAttribute("data-text") || "";
      const l = btn.getAttribute("data-lang");
      if (l) langSelect.value = l;
      toggleEngineUI();
    });
  });

  if ("speechSynthesis" in window) {
    populateVoices();
    window.speechSynthesis.onvoiceschanged = populateVoices;
  } else {
    populateVoices();
  }
  toggleEngineUI();
})();

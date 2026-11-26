(() => {
  "use strict";

  const { collections, targets } = window.GEODEX;
  const byId = Object.fromEntries(collections.map((c) => [c.id, c]));
  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const fmtTime = (sec) => {
    const s = Math.max(0, Math.round(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  const els = {
    scene: $("ar-scene"),
    startBtn: $("start-btn"),
    startStatus: $("start-status"),
    collectionList: $("collection-list"),
    collectionCount: $("collection-count"),
    hud: $("hud"),
    statusPill: $("status-pill"),
    statusText: $("status-text"),
    exitBtn: $("exit-btn"),
    loading: $("loading"),
    card: $("card"),
    cardEyebrow: $("card-eyebrow"),
    cardTitle: $("card-title"),
    cardSub: $("card-sub"),
    cardX: $("card-x"),
    cardBody: $("card-body"),
    cardFacts: $("card-facts"),
    cardText: $("card-text"),
    gallery: $("gallery"),
    galleryBg: $("gallery-bg"),
    galleryImg: $("gallery-img"),
    galleryCount: $("gallery-count"),
    galleryPrev: $("gallery-prev"),
    galleryNext: $("gallery-next"),
    galleryCaption: $("gallery-caption"),
    galleryZoom: $("gallery-zoom"),
    audioBar: $("audio-bar"),
    audioToggle: $("audio-toggle"),
    audioLabel: $("audio-label"),
    audioTime: $("audio-time"),
    audioProgress: $("audio-progress"),
    btnZoom: $("btn-zoom"),
    btnAudio: $("btn-audio"),
    btnAudioLabel: $("btn-audio-label"),
    btnClose: $("btn-close"),
    zoom: $("zoom"),
    zoomTitle: $("zoom-title"),
    zoomX: $("zoom-x"),
    zoomStage: $("zoom-stage"),
    zoomImg: $("zoom-img"),
    zoomIn: $("zoom-in"),
    zoomOut: $("zoom-out"),
    zoomLevel: $("zoom-level"),
    zoomClose: $("zoom-close"),
  };

  const state = {
    mode: "home", // home | starting | scanning
    starting: false, // MindAR start() issued, waiting for arReady / arError
    cancelStart: false, // user left while MindAR was still starting
    arRunning: false,
    tracked: null, // collection id currently tracked by the camera
    card: null, // collection id shown in the info card
    cardSource: null, // "ar" | "preview"
    photo: 0,
    zoomOpen: false,
    openTimer: 0,
    openTimerFor: null,
    suppressUntil: {}, // collection id -> time before which detection won't auto-open it
    lastDing: { id: null, t: 0 },
  };

  /* ------------------------------------------------------------------ *
   * Show / hide helpers with CSS transitions
   * ------------------------------------------------------------------ */

  function reveal(el) {
    clearTimeout(el._hideTimer);
    el.hidden = false;
    void el.offsetWidth; // start the transition from the hidden state
    el.classList.add("is-open");
  }

  function conceal(el, immediate) {
    el.classList.remove("is-open");
    clearTimeout(el._hideTimer);
    if (immediate) el.hidden = true;
    else el._hideTimer = setTimeout(() => (el.hidden = true), 380);
  }

  /* ------------------------------------------------------------------ *
   * Sound effects (synthesised, no audio files needed)
   * ------------------------------------------------------------------ */

  const sfx = (() => {
    let ctx = null;
    const get = () => {
      try {
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          ctx = new AC();
        }
        if (ctx.state === "suspended") ctx.resume();
        return ctx;
      } catch {
        return null;
      }
    };
    const tone = (freq, delay, dur, vol, type = "sine") => {
      const c = get();
      if (!c) return;
      const t = c.currentTime + delay;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    };
    return {
      unlock: get,
      click: () => tone(720, 0, 0.09, 0.05, "triangle"),
      ding: () => {
        tone(1046.5, 0, 0.55, 0.12);
        tone(1568, 0.09, 0.7, 0.09);
      },
    };
  })();

  /* ------------------------------------------------------------------ *
   * Narration (Web Speech API), spoken sentence by sentence so it can be
   * paused/resumed reliably and the current sentence can be highlighted.
   * ------------------------------------------------------------------ */

  const narrator = (() => {
    const synth = window.speechSynthesis;
    const supported = !!synth && typeof window.SpeechSynthesisUtterance === "function";
    const CHARS_PER_SEC = 14; // rough speaking rate, used for the progress estimate
    let voice = null;
    let chunks = [];
    let starts = [];
    let total = 0;
    let index = 0;
    let within = 0;
    let chunkStartedAt = 0;
    let status = "idle"; // idle | playing | paused | ended
    let run = 0; // invalidates callbacks from cancelled utterances
    let ticker = 0;
    const listeners = new Set();

    const emit = () => listeners.forEach((fn) => fn());
    const pickVoice = () => {
      const voices = synth.getVoices();
      voice =
        voices.find((v) => /^id([-_]|$)/i.test(v.lang)) ||
        voices.find((v) => /indonesia/i.test(v.name)) ||
        null;
    };
    if (supported) {
      pickVoice();
      if (synth.addEventListener) synth.addEventListener("voiceschanged", pickVoice);
    }

    const startTicker = () => {
      clearInterval(ticker);
      ticker = setInterval(emit, 250);
    };
    const stopTicker = () => clearInterval(ticker);

    function speakFrom(i) {
      const myRun = ++run;
      synth.cancel();
      index = i;
      within = 0;
      chunkStartedAt = performance.now();
      status = "playing";
      startTicker();
      emit();
      // Some engines drop a speak() issued in the same tick as cancel().
      setTimeout(() => {
        if (myRun !== run) return;
        for (let k = i; k < chunks.length; k++) {
          const u = new SpeechSynthesisUtterance(chunks[k]);
          u.lang = "id-ID";
          if (voice) u.voice = voice;
          u.onstart = () => {
            if (myRun !== run) return;
            index = k;
            within = 0;
            chunkStartedAt = performance.now();
            emit();
          };
          u.onboundary = (e) => {
            if (myRun !== run || index !== k) return;
            within = e.charIndex;
          };
          u.onend = () => {
            if (myRun !== run || k !== chunks.length - 1) return;
            status = "ended";
            index = chunks.length;
            stopTicker();
            emit();
          };
          u.onerror = (e) => {
            if (myRun !== run || e.error === "interrupted" || e.error === "canceled") return;
            status = "idle";
            index = 0;
            stopTicker();
            emit();
          };
          synth.speak(u);
        }
      }, 60);
    }

    function position() {
      if (!total) return 0;
      if (status === "ended" || index >= chunks.length) return total;
      let w = within;
      if (status === "playing") {
        const est = ((performance.now() - chunkStartedAt) / 1000) * CHARS_PER_SEC;
        w = Math.max(w, Math.min(chunks[index].length, est));
      }
      return Math.min(total, starts[index] + w);
    }

    return {
      supported,
      onChange: (fn) => listeners.add(fn),
      get status() {
        return status;
      },
      get chunk() {
        return status === "playing" || status === "paused" ? index : -1;
      },
      load(list) {
        this.stop();
        chunks = list;
        starts = [];
        let acc = 0;
        for (const c of list) {
          starts.push(acc);
          acc += c.length + 1;
        }
        total = acc;
        emit();
      },
      play() {
        if (!supported || !chunks.length) return;
        if (status === "ended") index = 0;
        speakFrom(clamp(index, 0, chunks.length - 1));
      },
      pause() {
        if (status !== "playing") return;
        run++;
        synth.cancel();
        status = "paused"; // resumes from the start of the current sentence
        within = 0;
        stopTicker();
        emit();
      },
      stop() {
        run++;
        if (supported) synth.cancel();
        status = "idle";
        index = 0;
        within = 0;
        stopTicker();
        emit();
      },
      toggle() {
        if (status === "playing") this.pause();
        else this.play();
      },
      progress: () => (total ? position() / total : 0),
      elapsed: () => position() / CHARS_PER_SEC,
      duration: () => total / CHARS_PER_SEC,
    };
  })();

  /* ------------------------------------------------------------------ *
   * AR targets: highlight + label anchored on each nameplate
   * ------------------------------------------------------------------ */

  const targetEls = [];

  function fxMarkup(c, aspect) {
    // Marker images include a small margin, so the plate itself is a bit smaller.
    const w = 0.93;
    const h = aspect * 0.78;
    const t = 0.014;
    const line = (x, y, lw, lh) =>
      `<a-plane position="${x} ${y} 0.002" width="${lw}" height="${lh}" material="shader: flat; color: #5eead4"></a-plane>`;
    const labelY = -(aspect / 2 + 0.12);
    return `
      <a-entity class="fx" animation__in="property: scale; from: 0.85 0.85 0.85; to: 1 1 1; dur: 450; easing: easeOutBack; startEvents: fx-in">
        <a-plane width="${w}" height="${h}" position="0 0 0.001"
          material="shader: flat; color: #14b8a6; transparent: true; opacity: 0.12; depthWrite: false"
          animation__pulse="property: material.opacity; from: 0.05; to: 0.22; dur: 1000; dir: alternate; loop: true; easing: easeInOutSine"></a-plane>
        ${line(0, h / 2, w + t, t)}${line(0, -h / 2, w + t, t)}${line(-w / 2, 0, t, h)}${line(w / 2, 0, t, h)}
        <a-plane width="0.02" height="${h}" position="${-w / 2} 0 0.003"
          material="shader: flat; color: #ffffff; transparent: true; opacity: 0.75; depthWrite: false"
          animation__sweep="property: position; from: ${-w / 2 + 0.02} 0 0.003; to: ${w / 2 - 0.02} 0 0.003; dur: 1500; dir: alternate; loop: true; easing: easeInOutSine"></a-plane>
        <a-plane class="fx-label" width="0.72" height="${(0.72 * LABEL_H) / LABEL_W}" position="0 ${labelY} 0.004"
          material="shader: flat; color: #ffffff; transparent: true; opacity: 0"></a-plane>
      </a-entity>`;
  }

  // The floating label is drawn on a canvas so it uses the same typeface as the UI
  // (A-Frame's bitmap text renders poorly on some GPUs).
  const LABEL_W = 1024;
  const LABEL_H = 272;

  function roundedRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function fitFont(g, text, weight, size, maxWidth) {
    let s = size;
    do {
      g.font = `${weight} ${s}px "Plus Jakarta Sans", system-ui, sans-serif`;
      s -= 4;
    } while (g.measureText(text).width > maxWidth && s > 24);
  }

  function drawLabel(c) {
    const cv = document.createElement("canvas");
    cv.width = LABEL_W;
    cv.height = LABEL_H;
    const g = cv.getContext("2d");
    roundedRect(g, 6, 6, LABEL_W - 12, LABEL_H - 12, 46);
    g.fillStyle = "rgba(12, 9, 8, 0.88)";
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = "rgba(243, 213, 126, 0.55)";
    g.stroke();
    roundedRect(g, LABEL_W * 0.34, LABEL_H - 40, LABEL_W * 0.32, 9, 4.5);
    g.fillStyle = "#d4a73a";
    g.fill();

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    fitFont(g, c.name.toUpperCase(), 800, 100, LABEL_W - 110);
    g.fillText(c.name.toUpperCase(), LABEL_W / 2, 104);
    g.fillStyle = "#f3d57e";
    fitFont(g, c.alias, 600, 56, LABEL_W - 140);
    g.fillText(c.alias, LABEL_W / 2, 186);
    return cv;
  }

  function paintLabels() {
    targetEls.forEach((el) => {
      const plane = el.querySelector(".fx-label");
      plane.setAttribute("material", { shader: "flat", src: drawLabel(byId[el.dataset.collection]), transparent: true, opacity: 1 });
    });
  }

  function buildTargets() {
    targets.forEach((t, index) => {
      const c = byId[t.collection];
      const el = document.createElement("a-entity");
      el.setAttribute("mindar-image-target", `targetIndex: ${index}`);
      el.dataset.collection = c.id;
      el.innerHTML = fxMarkup(c, t.aspect);
      el.addEventListener("targetFound", () => onTargetFound(c.id, el));
      el.addEventListener("targetLost", () => onTargetLost(c.id));
      els.scene.appendChild(el);
      targetEls.push(el);
    });
    // Paint once the web font is ready (or after a short wait, with the fallback font).
    const fontReady = document.fonts
      ? Promise.all([
          document.fonts.load('800 100px "Plus Jakarta Sans"'),
          document.fonts.load('600 56px "Plus Jakarta Sans"'),
        ])
      : Promise.resolve();
    Promise.race([fontReady, new Promise((r) => setTimeout(r, 3000))])
      .catch(() => {})
      .then(paintLabels);
  }

  function onTargetFound(id, el) {
    if (state.mode !== "scanning") return;
    const fx = el.querySelector(".fx");
    if (fx) fx.emit("fx-in");
    state.tracked = id;

    const now = performance.now();
    if (state.lastDing.id !== id || now - state.lastDing.t > 4000) {
      sfx.ding();
      if (navigator.vibrate) navigator.vibrate(35);
    }
    state.lastDing = { id, t: now };

    if (!state.card && !state.zoomOpen && (state.suppressUntil[id] || 0) < now) {
      clearTimeout(state.openTimer);
      state.openTimerFor = id;
      // Let the AR highlight play briefly before the card slides in.
      state.openTimer = setTimeout(() => {
        state.openTimerFor = null;
        if (state.mode === "scanning" && !state.card) openCard(id, "ar");
        else updateStatus();
      }, 450);
    }
    updateStatus();
  }

  function onTargetLost(id) {
    if (state.tracked === id) state.tracked = null;
    updateStatus();
  }

  function updateStatus() {
    const tracked = state.tracked ? byId[state.tracked] : null;
    let text = "Mendeteksi marker…";
    let cls = "";
    let action = false;
    if (state.mode === "starting") {
      text = "Menyiapkan kamera…";
    } else if (tracked) {
      if (state.card && state.card !== tracked.id) {
        text = `${tracked.name} terdeteksi · ketuk untuk ganti`;
        cls = "is-action";
        action = true;
      } else if (!state.card && state.openTimerFor !== tracked.id) {
        text = `${tracked.name} terdeteksi · ketuk untuk buka`;
        cls = "is-action";
        action = true;
      } else {
        text = `Marker terdeteksi: ${tracked.name}`;
        cls = "is-found";
      }
    }
    els.statusPill.className = `pill ${cls}`;
    els.statusPill.disabled = !action;
    els.statusText.textContent = text;
    document.body.classList.toggle("is-tracking", !!tracked);
  }

  /* ------------------------------------------------------------------ *
   * Start / stop AR (RS-01 → RS-02, KF-12)
   * ------------------------------------------------------------------ */

  const arSystem = () => els.scene.systems && els.scene.systems["mindar-image-system"];

  function setMode(mode) {
    state.mode = mode;
    document.body.classList.toggle("is-ar", mode !== "home");
    els.hud.hidden = mode !== "scanning";
    els.exitBtn.hidden = mode === "home";
    els.loading.hidden = mode !== "starting";
    els.startBtn.disabled = mode === "starting";
    updateStatus();
  }

  function setStartStatus(message, isError) {
    els.startStatus.textContent = message;
    els.startStatus.classList.toggle("is-error", !!isError);
  }

  function startAR() {
    sfx.unlock();
    sfx.click();
    setStartStatus("");
    if (!window.isSecureContext) {
      setStartStatus("Kamera hanya bisa diakses lewat koneksi aman (HTTPS). Buka GeoDex melalui tautan https://.", true);
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStartStatus("Browser ini belum mendukung akses kamera. Coba Chrome atau Safari versi terbaru.", true);
      return;
    }
    if (state.card) closeCard(true);
    setMode("starting");
    if (state.starting) {
      state.cancelStart = false; // a previous start is still in flight; just wait for it
      return;
    }
    state.starting = true;
    state.cancelStart = false;
    const run = () => {
      try {
        arSystem().start();
      } catch (err) {
        console.error(err);
        onArError();
      }
    };
    if (els.scene.hasLoaded) run();
    else els.scene.addEventListener("loaded", run, { once: true });
  }

  function onArReady() {
    state.starting = false;
    state.arRunning = true;
    if (state.cancelStart || state.mode !== "starting") {
      state.cancelStart = false;
      stopAR();
      return;
    }
    setMode("scanning");
  }

  function onArError() {
    state.starting = false;
    state.arRunning = false;
    stopCameraTracks();
    if (state.mode === "home") return;
    setMode("home");
    setStartStatus(
      "Kamera tidak dapat diakses. Izinkan akses kamera untuk situs ini di pengaturan browser, lalu tekan Mulai Scan lagi.",
      true,
    );
  }

  function stopCameraTracks() {
    const video = arSystem() && arSystem().video;
    if (video && video.srcObject) video.srcObject.getTracks().forEach((t) => t.stop());
  }

  function stopAR() {
    try {
      arSystem().stop();
    } catch (err) {
      console.warn(err);
      stopCameraTracks();
    }
    state.arRunning = false;
    targetEls.forEach((el) => (el.object3D.visible = false));
  }

  function exitAR() {
    sfx.click();
    clearTimeout(state.openTimer);
    state.openTimerFor = null;
    closeZoom(true);
    closeCard(true);
    if (state.arRunning) stopAR();
    else if (state.starting) state.cancelStart = true;
    state.tracked = null;
    setMode("home");
  }

  /* ------------------------------------------------------------------ *
   * Info card (RS-03 / RS-04)
   * ------------------------------------------------------------------ */

  const splitSentences = (p) => p.match(/[^.!?]+(?:[.!?]+|$)\s*/g) || [p];

  function renderCard(c) {
    els.cardEyebrow.textContent = `No. ${c.no} · ${c.category}`;
    els.cardTitle.textContent = c.name;
    els.cardSub.textContent = c.alias;
    els.cardFacts.innerHTML = c.facts
      .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
      .join("");

    const chunks = [`${c.name}.`];
    els.cardText.innerHTML = c.description
      .map(
        (p) =>
          `<p>${splitSentences(p)
            .map((s) => {
              chunks.push(s.trim());
              return `<span data-chunk="${chunks.length - 1}">${esc(s)}</span>`;
            })
            .join("")}</p>`,
      )
      .join("");
    narrator.load(chunks);
    els.cardBody.scrollTop = 0;
  }

  function openCard(id, source) {
    const c = byId[id];
    if (!c) return;
    clearTimeout(state.openTimer);
    state.openTimerFor = null;
    closeZoom(true);
    state.card = id;
    state.cardSource = source;
    renderCard(c);
    showPhoto(0);
    document.body.classList.add("has-card");
    reveal(els.card);
    updateStatus();
  }

  function closeCard(immediate) {
    if (!state.card) return;
    if (state.cardSource === "ar") state.suppressUntil[state.card] = performance.now() + 2500;
    narrator.stop();
    closeZoom(true);
    conceal(els.card, immediate);
    state.card = null;
    state.cardSource = null;
    document.body.classList.remove("has-card");
    updateStatus();
  }

  let photoToken = 0;

  function showPhoto(i) {
    const c = byId[state.card];
    if (!c) return;
    const n = c.images.length;
    state.photo = ((i % n) + n) % n;
    const photo = c.images[state.photo];
    const token = ++photoToken;

    els.galleryImg.classList.add("is-swapping");
    const pre = new Image();
    pre.onload = pre.onerror = () => {
      if (token !== photoToken) return;
      els.galleryImg.src = photo.src;
      els.galleryImg.alt = `${c.name}: ${photo.caption}`;
      els.galleryBg.style.backgroundImage = `url("${photo.src}")`;
      requestAnimationFrame(() => els.galleryImg.classList.remove("is-swapping"));
    };
    pre.src = photo.src;

    els.galleryCaption.textContent = photo.caption;
    els.galleryCount.textContent = `${state.photo + 1} / ${n}`;
    const multi = n > 1;
    els.galleryPrev.hidden = !multi;
    els.galleryNext.hidden = !multi;
    els.galleryCount.hidden = !multi;
    if (multi) new Image().src = c.images[(state.photo + 1) % n].src;
  }

  // Swipe left/right on the photo to change it; tap to zoom.
  let swipe = null;
  els.gallery.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  els.gallery.addEventListener("pointerup", (e) => {
    if (!swipe || e.pointerId !== swipe.id) return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) showPhoto(state.photo + (dx < 0 ? 1 : -1));
    else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) openZoom();
  });
  els.gallery.addEventListener("pointercancel", () => (swipe = null));

  function renderAudio() {
    const st = narrator.status;
    const playing = st === "playing";
    els.audioBar.hidden = st === "idle";
    els.audioBar.classList.toggle("is-playing", playing);
    els.btnAudio.classList.toggle("is-playing", playing);
    els.btnAudioLabel.textContent = playing ? "Jeda Audio" : st === "paused" ? "Lanjutkan" : "Narasi Audio";
    els.audioToggle.setAttribute("aria-label", playing ? "Jeda narasi" : "Putar narasi");
    els.audioLabel.textContent =
      playing ? "Memutar narasi" : st === "paused" ? "Narasi dijeda" : st === "ended" ? "Narasi selesai" : "Narasi Audio";
    els.audioProgress.style.width = `${(narrator.progress() * 100).toFixed(1)}%`;
    els.audioTime.textContent = `${fmtTime(narrator.elapsed())} / ${fmtTime(narrator.duration())}`;

    // Highlight the sentence being read and keep it in view.
    const k = narrator.chunk;
    const current = els.cardText.querySelector(".is-reading");
    const next = k > 0 ? els.cardText.querySelector(`[data-chunk="${k}"]`) : null;
    if (current !== next) {
      if (current) current.classList.remove("is-reading");
      if (next) {
        next.classList.add("is-reading");
        const body = els.cardBody;
        const top = next.offsetTop - body.offsetTop;
        if (top < body.scrollTop || top + next.offsetHeight > body.scrollTop + body.clientHeight - 30) {
          body.scrollTo({ top: Math.max(0, top - 60), behavior: "smooth" });
        }
      }
    }
  }
  narrator.onChange(renderAudio);

  if (!narrator.supported) {
    els.btnAudio.disabled = true;
    els.btnAudio.title = "Browser ini tidak mendukung narasi suara";
  }

  /* ------------------------------------------------------------------ *
   * Zoom viewer (RS-05): pinch, drag, double-tap, wheel, +/− buttons
   * ------------------------------------------------------------------ */

  const Z = { s: 1, x: 0, y: 0, max: 5, pointers: new Map(), g: null, tap: null, lastTap: null };

  function applyZoom(animate) {
    els.zoomImg.style.transition = animate ? "transform 0.22s ease" : "none";
    els.zoomImg.style.transform = `translate(${Z.x}px, ${Z.y}px) scale(${Z.s})`;
    els.zoomLevel.textContent = `${Z.s.toFixed(1)}x`;
    els.zoomOut.disabled = Z.s <= 1.001;
    els.zoomIn.disabled = Z.s >= Z.max - 0.001;
  }

  function clampPan() {
    const W = els.zoomStage.clientWidth;
    const H = els.zoomStage.clientHeight;
    Z.s = clamp(Z.s, 1, Z.max);
    Z.x = clamp(Z.x, W - W * Z.s, 0);
    Z.y = clamp(Z.y, H - H * Z.s, 0);
  }

  function zoomAt(scale, px, py, animate) {
    const s = clamp(scale, 1, Z.max);
    Z.x = px - (px - Z.x) * (s / Z.s);
    Z.y = py - (py - Z.y) * (s / Z.s);
    Z.s = s;
    clampPan();
    applyZoom(animate);
  }

  function resetZoom() {
    Z.s = 1;
    Z.x = 0;
    Z.y = 0;
    Z.pointers.clear();
    Z.g = null;
    applyZoom(false);
  }

  const stagePoint = (e) => {
    const r = els.zoomStage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function beginGesture() {
    const pts = [...Z.pointers.values()];
    if (pts.length >= 2) {
      const [a, b] = pts;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      Z.g = {
        type: "pinch",
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        s: Z.s,
        cx: (mid.x - Z.x) / Z.s, // content point under the fingers
        cy: (mid.y - Z.y) / Z.s,
      };
    } else if (pts.length === 1) {
      Z.g = { type: "pan", p: { ...pts[0] }, x: Z.x, y: Z.y };
    } else {
      Z.g = null;
    }
  }

  els.zoomStage.addEventListener("pointerdown", (e) => {
    els.zoomStage.setPointerCapture(e.pointerId);
    const p = stagePoint(e);
    Z.pointers.set(e.pointerId, p);
    Z.tap = Z.pointers.size === 1 ? { ...p, t: performance.now() } : null;
    beginGesture();
  });

  els.zoomStage.addEventListener("pointermove", (e) => {
    if (!Z.pointers.has(e.pointerId) || !Z.g) return;
    Z.pointers.set(e.pointerId, stagePoint(e));
    const pts = [...Z.pointers.values()];
    if (Z.g.type === "pinch" && pts.length >= 2) {
      const [a, b] = pts;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      Z.s = clamp((Z.g.s * Math.hypot(a.x - b.x, a.y - b.y)) / Z.g.dist, 1, Z.max);
      Z.x = mid.x - Z.g.cx * Z.s;
      Z.y = mid.y - Z.g.cy * Z.s;
    } else if (Z.g.type === "pan") {
      Z.x = Z.g.x + (pts[0].x - Z.g.p.x);
      Z.y = Z.g.y + (pts[0].y - Z.g.p.y);
    }
    clampPan();
    applyZoom(false);
  });

  function endPointer(e) {
    if (!Z.pointers.has(e.pointerId)) return;
    const p = stagePoint(e);
    Z.pointers.delete(e.pointerId);
    beginGesture();
    // Double-tap toggles between 1x and 2.5x at the tapped point.
    if (e.type === "pointerup" && Z.tap && Z.pointers.size === 0) {
      const moved = Math.hypot(p.x - Z.tap.x, p.y - Z.tap.y);
      const now = performance.now();
      if (moved < 10 && now - Z.tap.t < 300) {
        const last = Z.lastTap;
        if (last && now - last.t < 320 && Math.hypot(p.x - last.x, p.y - last.y) < 40) {
          zoomAt(Z.s > 1.05 ? 1 : 2.5, p.x, p.y, true);
          Z.lastTap = null;
        } else {
          Z.lastTap = { ...p, t: now };
        }
      }
    }
    Z.tap = null;
  }
  els.zoomStage.addEventListener("pointerup", endPointer);
  els.zoomStage.addEventListener("pointercancel", endPointer);

  els.zoomStage.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const p = stagePoint(e);
      zoomAt(Z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), p.x, p.y, false);
    },
    { passive: false },
  );

  const zoomStep = (delta) =>
    zoomAt(Z.s + delta, els.zoomStage.clientWidth / 2, els.zoomStage.clientHeight / 2, true);
  els.zoomIn.addEventListener("click", () => zoomStep(0.5));
  els.zoomOut.addEventListener("click", () => zoomStep(-0.5));

  function openZoom() {
    const c = byId[state.card];
    if (!c) return;
    const photo = c.images[state.photo];
    els.zoomImg.src = photo.src;
    els.zoomImg.alt = `${c.name}: ${photo.caption}`;
    els.zoomTitle.textContent = `${c.name} (${c.alias})`;
    state.zoomOpen = true;
    reveal(els.zoom);
    resetZoom();
  }

  function closeZoom(immediate) {
    if (!state.zoomOpen) return;
    state.zoomOpen = false;
    conceal(els.zoom, immediate);
  }

  window.addEventListener("resize", () => {
    if (!state.zoomOpen) return;
    clampPan();
    applyZoom(false);
  });

  /* ------------------------------------------------------------------ *
   * Home screen
   * ------------------------------------------------------------------ */

  els.collectionList.innerHTML = collections
    .map(
      (c) => `<li>
        <button class="coll" type="button" data-id="${esc(c.id)}">
          <img src="${esc(c.thumb)}" alt="" loading="lazy" />
          <span class="coll__meta">
            <span class="coll__no">NO. ${esc(c.no)}</span>
            <span class="coll__name">${esc(c.name)}</span>
          </span>
        </button>
      </li>`,
    )
    .join("");
  els.collectionCount.textContent = `${collections.length} koleksi`;

  /* ------------------------------------------------------------------ *
   * Wiring
   * ------------------------------------------------------------------ */

  els.startBtn.addEventListener("click", startAR);
  els.exitBtn.addEventListener("click", exitAR);
  els.scene.addEventListener("arReady", onArReady);
  els.scene.addEventListener("arError", onArError);

  els.collectionList.addEventListener("click", (e) => {
    const btn = e.target.closest(".coll");
    if (!btn) return;
    sfx.unlock();
    openCard(btn.dataset.id, "preview");
  });

  els.statusPill.addEventListener("click", () => {
    if (state.tracked) openCard(state.tracked, "ar");
  });

  els.cardX.addEventListener("click", () => closeCard());
  els.btnClose.addEventListener("click", () => closeCard());
  els.galleryPrev.addEventListener("click", () => showPhoto(state.photo - 1));
  els.galleryNext.addEventListener("click", () => showPhoto(state.photo + 1));
  els.galleryZoom.addEventListener("click", openZoom);
  els.btnZoom.addEventListener("click", openZoom);
  els.btnAudio.addEventListener("click", () => narrator.toggle());
  els.audioToggle.addEventListener("click", () => narrator.toggle());
  els.zoomClose.addEventListener("click", () => closeZoom());
  els.zoomX.addEventListener("click", () => closeCard());

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (state.zoomOpen) closeZoom();
    else if (state.card) closeCard();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) narrator.pause();
  });

  buildTargets();
  renderAudio();
  setMode("home");
})();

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
    camZoom: $("cam-zoom"),
    camZoomOut: $("cam-zoom-out"),
    camZoomIn: $("cam-zoom-in"),
    camZoomLevel: $("cam-zoom-level"),
    loading: $("loading"),
    card: $("card"),
    cardEyebrow: $("card-eyebrow"),
    cardTitle: $("card-title"),
    cardSub: $("card-sub"),
    cardX: $("card-x"),
    cardBody: $("card-body"),
    cardFacts: $("card-facts"),
    cardText: $("card-text"),
    cardTrivia: $("card-trivia"),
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
    tracked: null, // collection id the camera currently sees
    active: null, // collection id whose AR panel / narration is current
    collapsed: {}, // collection id -> true when the user closed its AR panel
    page: "info", // AR panel tab: "info" | "fact"
    photo: 0, // gallery index, shared by the AR panel, reader card and zoom
    card: null, // collection id shown in the 2D reader card
    cardSource: null, // "preview" (from home) | "reader" (from the AR panel)
    zoomOpen: false,
    narratorFor: null, // collection id the narrator is loaded with
    lastDing: { id: null, t: 0 },
  };

  /* ------------------------------------------------------------------ *
   * Content helpers
   * ------------------------------------------------------------------ */

  const splitSentences = (p) => p.match(/[^.!?]+(?:[.!?]+|$)\s*/g) || [p];
  const prepared = {};

  // Narration is spoken sentence by sentence; chunk 0 is the stone's name.
  function prep(c) {
    if (prepared[c.id]) return prepared[c.id];
    const chunks = [`${c.name}.`];
    const paras = c.description.map((p) =>
      splitSentences(p).map((s) => {
        chunks.push(s.trim());
        return chunks.length - 1;
      }),
    );
    return (prepared[c.id] = { chunks, paras });
  }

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

  function loadNarration(id) {
    if (state.narratorFor === id) return;
    narrator.load(prep(byId[id]).chunks);
    state.narratorFor = id;
  }

  /* ------------------------------------------------------------------ *
   * Canvas drawing helpers (textures for the AR panel)
   * ------------------------------------------------------------------ */

  const FONT = '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
  const font = (weight, size) => `${weight} ${size}px ${FONT}`;
  const C = {
    teal: "#0f766e",
    gold: "#d4a73a",
    goldSoft: "#f3d57e",
    ink: "#1c1917",
    ink2: "#4a4440",
    ink3: "#857b73",
    paper: "#fbf8f3",
    paper2: "#f3ede4",
    line: "#e7dfd4",
  };

  // Dark glass for the AR panel: the display case stays visible through the background
  // while text, photo and buttons are solid. Lower GLASS_OPACITY = more see-through.
  const GLASS_OPACITY = 0.55;
  const G = {
    bg: `rgba(14, 10, 9, ${GLASS_OPACITY})`,
    chip: "rgba(255, 255, 255, 0.1)",
    line: "rgba(255, 255, 255, 0.2)",
    text: "#ffffff",
    text2: "#f1ebe3",
    text3: "#cfc5ba",
    accent: "#5eead4",
  };

  function makeCanvas(w, h) {
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    return cv;
  }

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
    g.font = font(weight, s);
    while (g.measureText(text).width > maxWidth && s > 16) {
      s -= 2;
      g.font = font(weight, s);
    }
  }

  function drawIcon(g, name, cx, cy, s, color) {
    g.save();
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = Math.max(2, s * 0.13);
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    switch (name) {
      case "zoom":
        g.arc(cx - s * 0.08, cy - s * 0.08, s * 0.3, 0, Math.PI * 2);
        g.moveTo(cx + s * 0.15, cy + s * 0.15);
        g.lineTo(cx + s * 0.42, cy + s * 0.42);
        g.stroke();
        break;
      case "play":
        g.moveTo(cx - s * 0.26, cy - s * 0.36);
        g.lineTo(cx + s * 0.38, cy);
        g.lineTo(cx - s * 0.26, cy + s * 0.36);
        g.closePath();
        g.fill();
        break;
      case "pause":
        roundedRect(g, cx - s * 0.32, cy - s * 0.36, s * 0.22, s * 0.72, s * 0.06);
        g.fill();
        roundedRect(g, cx + s * 0.1, cy - s * 0.36, s * 0.22, s * 0.72, s * 0.06);
        g.fill();
        break;
      case "book":
        roundedRect(g, cx - s * 0.34, cy - s * 0.42, s * 0.68, s * 0.84, s * 0.1);
        g.stroke();
        g.beginPath();
        for (const dy of [-0.16, 0.02, 0.2]) {
          g.moveTo(cx - s * 0.16, cy + s * dy);
          g.lineTo(cx + s * 0.16, cy + s * dy);
        }
        g.stroke();
        break;
      case "close":
        g.moveTo(cx - s * 0.3, cy - s * 0.3);
        g.lineTo(cx + s * 0.3, cy + s * 0.3);
        g.moveTo(cx + s * 0.3, cy - s * 0.3);
        g.lineTo(cx - s * 0.3, cy + s * 0.3);
        g.stroke();
        break;
      case "prev":
      case "next": {
        const d = name === "prev" ? -1 : 1;
        g.moveTo(cx - d * s * 0.14, cy - s * 0.32);
        g.lineTo(cx + d * s * 0.18, cy);
        g.lineTo(cx - d * s * 0.14, cy + s * 0.32);
        g.stroke();
        break;
      }
      case "tap":
        g.arc(cx, cy, s * 0.36, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.arc(cx, cy, s * 0.13, 0, Math.PI * 2);
        g.fill();
        break;
    }
    g.restore();
  }

  // Marks a canvas-backed texture as changed so three.js re-uploads it.
  function refresh(el) {
    const mesh = el.getObject3D("mesh");
    if (mesh && mesh.material && mesh.material.map) mesh.material.map.needsUpdate = true;
  }

  function setCanvasMaterial(el, cv) {
    el.setAttribute("material", { shader: "flat", src: cv, transparent: true, depthWrite: false });
  }

  /* ------------------------------------------------------------------ *
   * AR panel: 3D content anchored to each nameplate
   *
   * Units: the nameplate marker is 1 unit wide, centred at the origin.
   * Everything hangs below the plate so the real stone above stays visible.
   * ------------------------------------------------------------------ */

  // Kept compact so plate + panel fit a phone screen when the plate fills the scan frame.
  // The whole panel is then scaled so it is about as wide as the nameplate itself.
  const PANEL_SCALE = 0.88;
  const P = {
    W: 1.1, // panel width
    photoY: -0.5, // photo frame centre
    photoH: 0.56,
    captionH: 0.065,
    infoY: -1.235, // info panel centre
    infoH: 0.81,
    btnY: -1.74, // button row centre
    btnH: 0.14,
  };
  const INFO = { W: 1024, H: Math.round((1024 * P.infoH) / P.W), pad: 46, textTop: 440, size: 38, lh: 54 };
  INFO.textBottom = INFO.H - 34;
  const BUTTONS = [
    { key: "zoom", w: 0.25 },
    { key: "audio", w: 0.29 },
    { key: "read", w: 0.25 },
    { key: "close", w: 0.25 },
  ];
  // Tab buttons inside the info panel; x/y/w/h in pixels of the info texture.
  const TABS = [
    { page: "info", label: "Info", x: 46, w: 458 },
    { page: "fact", label: "Fun Fact", x: 520, w: 458 },
  ];
  const TAB = { y: 188, h: 62 };
  const LABEL = { W: 1024, H: 272, w: 0.72 };

  const panels = []; // one per image target
  const panelsFor = (id) => panels.filter((p) => p.id === id);
  const visiblePanels = () => panels.filter((p) => p.target.object3D.visible);

  function plateFxMarkup(aspect) {
    // Marker images include a small margin, so the plate itself is a bit smaller.
    const w = 0.93;
    const h = aspect * 0.78;
    const t = 0.014;
    const line = (x, y, lw, lh) =>
      `<a-plane position="${x} ${y} 0.002" width="${lw}" height="${lh}" material="shader: flat; color: #5eead4"></a-plane>`;
    return `
      <a-entity class="fx" animation__in="property: scale; from: 0.85 0.85 0.85; to: 1 1 1; dur: 450; easing: easeOutBack; startEvents: fx-in">
        <a-plane width="${w}" height="${h}" position="0 0 0.001"
          material="shader: flat; color: #14b8a6; transparent: true; opacity: 0.12; depthWrite: false"
          animation__pulse="property: material.opacity; from: 0.05; to: 0.22; dur: 1000; dir: alternate; loop: true; easing: easeInOutSine"></a-plane>
        ${line(0, h / 2, w + t, t)}${line(0, -h / 2, w + t, t)}${line(-w / 2, 0, t, h)}${line(w / 2, 0, t, h)}
        <a-plane width="0.02" height="${h}" position="${-w / 2} 0 0.003"
          material="shader: flat; color: #ffffff; transparent: true; opacity: 0.75; depthWrite: false"
          animation__sweep="property: position; from: ${-w / 2 + 0.02} 0 0.003; to: ${w / 2 - 0.02} 0 0.003; dur: 1500; dir: alternate; loop: true; easing: easeInOutSine"></a-plane>
      </a-entity>`;
  }

  function panelMarkup(c, aspect) {
    const W = P.W;
    const areaH = P.photoH - 0.04 - P.captionH; // photo area inside the frame
    const areaY = P.photoH / 2 - 0.02 - areaH / 2;
    const captionY = -P.photoH / 2 + 0.02 + P.captionH / 2;
    let x = -W / 2;
    const gap = (W - BUTTONS.reduce((s, b) => s + b.w, 0)) / (BUTTONS.length - 1);
    const edge = (ex, ey, ew, eh) =>
      `<a-box width="${ew}" height="${eh}" depth="0.036" position="${ex} ${ey} 0" material="shader: flat; color: #d4a73a"></a-box>`;
    const px = W / INFO.W; // panel units per texture pixel
    const tabs = TABS.map(
      (t) => `<a-plane class="ar-tab clickable" data-action="tab-${t.page}" width="${t.w * px}" height="${TAB.h * px}"
        position="${(t.x + t.w / 2) * px - W / 2} ${P.infoH / 2 - (TAB.y + TAB.h / 2) * px} 0.035"
        animation__press="property: scale; from: 0.92 0.92 1; to: 1 1 1; dur: 260; easing: easeOutBack; startEvents: press"></a-plane>`,
    ).join("");
    const buttons = BUTTONS.map((b) => {
      const cx = x + b.w / 2;
      x += b.w + gap;
      return `<a-plane class="ar-btn ar-btn-${b.key} clickable" data-action="${b.key}" width="${b.w}" height="${P.btnH}" position="${cx} 0 0"
        animation__press="property: scale; from: 0.88 0.88 1; to: 1 1 1; dur: 260; easing: easeOutBack; startEvents: press"></a-plane>`;
    }).join("");

    return `
      <a-entity class="panel" visible="false" scale="${PANEL_SCALE} ${PANEL_SCALE} ${PANEL_SCALE}"
        animation__in="property: position; from: 0 0.3 0; to: 0 0 0; dur: 520; easing: easeOutCubic; startEvents: panel-in">
        <a-entity>

          <a-entity class="part part-photo" position="0 ${P.photoY} 0.07" rotation="-5 0 0"
            animation__in="property: scale; from: 1 0.02 1; to: 1 1 1; dur: 460; easing: easeOutCubic; startEvents: panel-in">
            ${edge(0, P.photoH / 2, W + 0.01, 0.01)}${edge(0, -P.photoH / 2, W + 0.01, 0.01)}
            ${edge(-W / 2, 0, 0.01, P.photoH)}${edge(W / 2, 0, 0.01, P.photoH)}
            <a-plane width="${W}" height="${P.photoH}"
              material="shader: flat; color: #0e0a09; transparent: true; opacity: ${GLASS_OPACITY}; depthWrite: false"></a-plane>
            <a-plane class="ar-photo clickable" data-action="zoom" width="${W - 0.04}" height="${areaH}" position="0 ${areaY} 0.0185"
              material="shader: flat; color: #ffffff"></a-plane>
            <a-plane class="ar-caption" width="${W - 0.04}" height="${P.captionH}" position="0 ${captionY} 0.019"></a-plane>
            <a-plane class="ar-arrow clickable" data-action="prev" width="0.13" height="0.13" position="${-(W / 2 - 0.1)} ${areaY} 0.06"
              animation__press="property: scale; from: 0.82 0.82 1; to: 1 1 1; dur: 260; easing: easeOutBack; startEvents: press"></a-plane>
            <a-plane class="ar-arrow clickable" data-action="next" width="0.13" height="0.13" position="${W / 2 - 0.1} ${areaY} 0.06"
              animation__press="property: scale; from: 0.82 0.82 1; to: 1 1 1; dur: 260; easing: easeOutBack; startEvents: press"></a-plane>
          </a-entity>

          <a-entity class="part part-info" position="0 ${P.infoY} 0.045"
            animation__in="property: scale; from: 1 0.02 1; to: 1 1 1; dur: 460; delay: 130; easing: easeOutCubic; startEvents: panel-in">
            <a-plane class="ar-info clickable" data-action="text" width="${W}" height="${P.infoH}" position="0 0 0.013"></a-plane>
            ${tabs}
            <a-entity class="gem" position="${W / 2 - 0.12} ${P.infoH / 2 - 0.1} 0.13"
              animation__in="property: scale; from: 0.01 0.01 0.01; to: 1 1 1; dur: 520; delay: 380; easing: easeOutBack; startEvents: panel-in">
              <a-octahedron radius="0.068" scale="1 1.35 1"
                material="color: ${c.color}; emissive: ${c.color}; emissiveIntensity: 0.28; metalness: 0.35; roughness: 0.18; flatShading: true"
                animation__spin="property: rotation; from: 0 0 0; to: 0 360 0; dur: 6000; loop: true; easing: linear"></a-octahedron>
              <a-ring radius-inner="0.085" radius-outer="0.095" rotation="-75 0 0" position="0 -0.08 0"
                material="shader: flat; color: #d4a73a; transparent: true; opacity: 0.8; side: double"
                animation__spin="property: rotation; from: -75 0 0; to: -75 0 360; dur: 9000; loop: true; easing: linear"></a-ring>
            </a-entity>
          </a-entity>

          <a-entity class="part part-buttons" position="0 ${P.btnY} 0.09"
            animation__in="property: scale; from: 0.6 0.6 0.6; to: 1 1 1; dur: 420; delay: 250; easing: easeOutBack; startEvents: panel-in">
            ${buttons}
          </a-entity>
        </a-entity>
      </a-entity>

      <a-plane class="ar-label clickable" data-action="expand" visible="false"
        width="${LABEL.w}" height="${(LABEL.w * LABEL.H) / LABEL.W}" position="0 ${-(aspect / 2 + 0.13)} 0.02"
        animation__in="property: scale; from: 0.7 0.7 0.7; to: 1 1 1; dur: 380; easing: easeOutBack; startEvents: label-in"></a-plane>`;
  }

  function createPanel(index, t) {
    const c = byId[t.collection];
    const target = document.createElement("a-entity");
    target.setAttribute("mindar-image-target", `targetIndex: ${index}`);
    target.innerHTML = plateFxMarkup(t.aspect) + panelMarkup(c, t.aspect);
    els.scene.appendChild(target);

    const q = (sel) => target.querySelector(sel);
    const p = {
      id: c.id,
      target,
      fx: q(".fx"),
      root: q(".panel"),
      parts: [...target.querySelectorAll(".part, .gem, .panel")],
      photo: q(".ar-photo"),
      caption: q(".ar-caption"),
      captionCv: makeCanvas(1024, Math.round((1024 * P.captionH) / (P.W - 0.04))),
      arrows: [...target.querySelectorAll(".ar-arrow")],
      info: q(".ar-info"),
      infoCv: makeCanvas(INFO.W, INFO.H),
      buttons: {},
      tabs: {},
      steady: new PoseSteadier(),
      steadyMatrix: new THREE.Matrix4(),
      label: q(".ar-label"),
      labelCv: makeCanvas(LABEL.W, LABEL.H),
      clickables: [...target.querySelectorAll(".clickable")],
      layout: null,
      scroll: 0,
      lostAt: 0,
      photoSrc: null,
      drawn: {},
    };
    for (const b of BUTTONS) {
      const el = q(`.ar-btn-${b.key}`);
      p.buttons[b.key] = { el, cv: makeCanvas(Math.round(b.w * 1000), Math.round(P.btnH * 1000)) };
      setCanvasMaterial(el, p.buttons[b.key].cv);
    }
    for (const t of TABS) {
      const el = q(`.ar-tab[data-action="tab-${t.page}"]`);
      p.tabs[t.page] = { el, cv: makeCanvas(t.w, TAB.h) };
      setCanvasMaterial(el, p.tabs[t.page].cv);
    }
    setCanvasMaterial(p.caption, p.captionCv);
    setCanvasMaterial(p.info, p.infoCv);
    setCanvasMaterial(p.label, p.labelCv);
    p.arrows.forEach((el) => {
      const cv = makeCanvas(160, 160);
      const g = cv.getContext("2d");
      g.beginPath();
      g.arc(80, 80, 74, 0, Math.PI * 2);
      g.fillStyle = "rgba(14, 10, 9, 0.7)";
      g.fill();
      g.lineWidth = 4;
      g.strokeStyle = "rgba(243, 213, 126, 0.7)";
      g.stroke();
      drawIcon(g, el.dataset.action, 80, 80, 74, "#ffffff");
      setCanvasMaterial(el, cv);
    });
    // Fit each photo inside its frame once the texture has loaded.
    p.photo.addEventListener("materialtextureloaded", (e) => {
      const img = e.detail.texture && e.detail.texture.image;
      if (!img || !img.width) return;
      const boxW = P.W - 0.04;
      const boxH = P.photoH - 0.04 - P.captionH;
      const ratio = img.height / img.width;
      const w = ratio > boxH / boxW ? boxH / ratio : boxW;
      p.photo.setAttribute("width", w);
      p.photo.setAttribute("height", w * ratio);
    });

    target.addEventListener("targetFound", () => onTargetFound(p));
    target.addEventListener("targetLost", () => onTargetLost(p));
    panels.push(p);
    return p;
  }

  function drawLabel(p) {
    const c = byId[p.id];
    const g = p.labelCv.getContext("2d");
    const { W, H } = LABEL;
    g.clearRect(0, 0, W, H);
    roundedRect(g, 6, 6, W - 12, H - 12, 46);
    g.fillStyle = "rgba(12, 9, 8, 0.88)";
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = "rgba(243, 213, 126, 0.6)";
    g.stroke();
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    fitFont(g, c.name.toUpperCase(), 800, 96, W - 110);
    g.fillText(c.name.toUpperCase(), W / 2, 100);
    g.fillStyle = C.goldSoft;
    g.font = font(600, 50);
    const hint = "Ketuk untuk buka info";
    const tw = g.measureText(hint).width;
    drawIcon(g, "tap", W / 2 - tw / 2 - 30, 188, 44, C.goldSoft);
    g.fillText(hint, W / 2 + 26, 190);
    refresh(p.label);
  }

  function drawCaption(p) {
    const c = byId[p.id];
    const photo = c.images[state.photo];
    const cv = p.captionCv;
    const g = cv.getContext("2d");
    g.clearRect(0, 0, cv.width, cv.height);
    g.textBaseline = "middle";
    g.textAlign = "left";
    g.fillStyle = C.goldSoft;
    g.font = font(800, 30);
    const count = c.images.length > 1 ? `${state.photo + 1}/${c.images.length}` : "";
    g.fillText(count, 20, cv.height / 2 + 1);
    const cx = count ? 20 + g.measureText(count).width + 16 : 20;
    g.fillStyle = "#ffffff";
    fitFont(g, photo.caption, 600, 28, 560);
    g.fillText(photo.caption, cx, cv.height / 2 + 1);
    g.textAlign = "right";
    g.fillStyle = "rgba(255, 255, 255, 0.75)";
    g.font = font(600, 26);
    g.fillText("Ketuk foto untuk zoom", cv.width - 20, cv.height / 2 + 1);
    drawIcon(g, "zoom", cv.width - 20 - g.measureText("Ketuk foto untuk zoom").width - 26, cv.height / 2, 30, "rgba(255,255,255,0.75)");
    refresh(p.caption);
  }

  function renderPhoto(p) {
    const c = byId[p.id];
    const src = c.images[state.photo].src;
    if (p.photoSrc !== src) {
      p.photoSrc = src;
      p.photo.setAttribute("material", { shader: "flat", src, color: "#ffffff" });
    }
    const multi = c.images.length > 1;
    p.arrows.forEach((a) => a.setAttribute("visible", multi));
    drawCaption(p);
  }

  function layoutText(g, c) {
    const { chunks, paras } = prep(c);
    g.font = font(500, INFO.size);
    const maxW = INFO.W - INFO.pad * 2 - 26;
    const space = g.measureText(" ").width;
    const lines = [];
    let y = 0;
    for (const para of paras) {
      let words = [];
      let x = 0;
      for (const k of para) {
        for (const text of chunks[k].split(/\s+/).filter(Boolean)) {
          const w = g.measureText(text).width;
          if (words.length && x + w > maxW) {
            lines.push({ y, words });
            y += INFO.lh;
            words = [];
            x = 0;
          }
          words.push({ x, w, text, chunk: k });
          x += w + space;
        }
      }
      if (words.length) {
        lines.push({ y, words });
        y += INFO.lh;
      }
      y += INFO.lh * 0.45; // paragraph gap
    }
    return { lines, height: y - INFO.lh * 0.45 };
  }

  const textViewH = () => INFO.textBottom - INFO.textTop;
  const maxScroll = (p) => Math.max(0, (p.layout ? p.layout.height : 0) - textViewH() + 12);

  function drawInfo(p) {
    const c = byId[p.id];
    const g = p.infoCv.getContext("2d");
    const { W, H, pad } = INFO;
    if (!p.layout) p.layout = layoutText(g, c);
    p.scroll = clamp(p.scroll, 0, maxScroll(p));

    g.clearRect(0, 0, W, H);
    roundedRect(g, 4, 4, W - 8, H - 8, 40);
    g.fillStyle = G.bg;
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = "rgba(212, 167, 58, 0.65)";
    g.stroke();

    // Soft shadow keeps text readable when something bright is behind the glass.
    g.shadowColor = "rgba(0, 0, 0, 0.85)";
    g.shadowBlur = 7;

    // Header (the 3D crystal floats over the right side).
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.fillStyle = G.accent;
    g.font = font(800, 27);
    g.fillText(`NO. ${c.no} · ${c.category.toUpperCase()}`, pad, 62);
    g.fillStyle = G.text;
    fitFont(g, c.name, 800, 64, W - pad * 2 - 170);
    g.fillText(c.name, pad, 126);
    g.fillStyle = G.text3;
    g.font = font(500, 30);
    g.fillText(c.alias, pad, 168);

    if (state.page === "fact") {
      drawTrivia(g, c);
      p.drawn.reading = state.narratorFor === p.id ? narrator.chunk : -1;
      g.shadowBlur = 0;
      refresh(p.info);
      return;
    }

    // Fact chips, 2 x 2.
    const fw = (W - pad * 2 - 16) / 2;
    const fh = 72;
    c.facts.forEach(([k, v], i) => {
      const x = pad + (i % 2) * (fw + 16);
      const y = 264 + Math.floor(i / 2) * (fh + 10);
      roundedRect(g, x, y, fw, fh, 16);
      g.fillStyle = G.chip;
      g.fill();
      g.strokeStyle = G.line;
      g.lineWidth = 2;
      g.stroke();
      g.fillStyle = G.text3;
      g.font = font(700, 19);
      g.fillText(k.toUpperCase(), x + 16, y + 27);
      g.fillStyle = G.text;
      fitFont(g, v, 700, 27, fw - 32);
      g.fillText(v, x + 16, y + 58);
    });

    // Scrollable description with the narrated sentence highlighted.
    const top = INFO.textTop;
    const bottom = INFO.textBottom;
    const max = maxScroll(p);
    // Lines fade out at the edges through the text colour itself, since there is no
    // opaque background to paint a fade onto.
    const fading = (rgb) => {
      const grad = g.createLinearGradient(0, top, 0, bottom);
      const at = (px, alpha) => grad.addColorStop(px / (bottom - top), `rgba(${rgb}, ${alpha})`);
      at(0, p.scroll > 2 ? 0 : 1);
      at(46, 1);
      at(bottom - top - 44, 1);
      at(bottom - top, p.scroll < max - 2 ? 0 : 1);
      return grad;
    };
    const bright = fading("255, 255, 255");
    const soft = fading("241, 235, 227");
    g.save();
    g.beginPath();
    g.rect(pad - 12, top, W - pad * 2 + 24, bottom - top);
    g.clip();
    const reading = state.narratorFor === p.id ? narrator.chunk : -1;
    g.textBaseline = "middle";
    for (const line of p.layout.lines) {
      const y = top + 24 + line.y - p.scroll;
      if (y < top - INFO.lh || y > bottom + INFO.lh) continue;
      if (reading > 0) {
        const hl = line.words.filter((w) => w.chunk === reading);
        if (hl.length) {
          const a = hl[0];
          const b = hl[hl.length - 1];
          roundedRect(g, pad + a.x - 7, y - INFO.lh / 2 + 4, b.x + b.w - a.x + 14, INFO.lh - 8, 8);
          g.fillStyle = "rgba(20, 184, 166, 0.38)";
          g.fill();
        }
      }
      g.font = font(500, INFO.size);
      for (const w of line.words) {
        g.fillStyle = reading > 0 && w.chunk === reading ? bright : soft;
        g.fillText(w.text, pad + w.x, y);
      }
    }
    g.restore();

    // Scroll affordances.
    if (max > 0) {
      const trackH = bottom - top - 10;
      const thumbH = Math.max(40, (trackH * textViewH()) / (textViewH() + max));
      const thumbY = top + 5 + (trackH - thumbH) * (p.scroll / max);
      roundedRect(g, W - pad + 18, top + 5, 8, trackH, 4);
      g.fillStyle = G.line;
      g.fill();
      roundedRect(g, W - pad + 18, thumbY, 8, thumbH, 4);
      g.fillStyle = "rgba(255, 255, 255, 0.65)";
      g.fill();
      if (p.scroll < 4) {
        const hint = "Geser teks ke atas untuk membaca";
        g.font = font(700, 24);
        const hw = g.measureText(hint).width + 40;
        roundedRect(g, W / 2 - hw / 2, bottom - 44, hw, 38, 19);
        g.fillStyle = "rgba(15, 118, 110, 0.92)";
        g.fill();
        g.fillStyle = "#ffffff";
        g.textAlign = "center";
        g.fillText(hint, W / 2, bottom - 24);
      }
    }
    g.shadowBlur = 0;
    p.drawn.reading = reading;
    refresh(p.info);
  }

  function drawButton(p, key) {
    const b = p.buttons[key];
    const cv = b.cv;
    const g = cv.getContext("2d");
    const W = cv.width;
    const H = cv.height;
    const mine = state.narratorFor === p.id;
    const st = mine ? narrator.status : "idle";
    let label = "";
    let icon = key;
    let bg = C.teal;
    let fg = "#ffffff";
    if (key === "zoom") label = "Zoom";
    else if (key === "read") {
      label = "Baca";
      icon = "book";
    } else if (key === "close") {
      label = "Tutup";
      bg = C.paper2;
      fg = C.ink;
    } else if (key === "audio") {
      label = st === "playing" ? "Jeda" : st === "paused" ? "Lanjut" : "Narasi";
      icon = st === "playing" ? "pause" : "play";
      if (st === "playing") {
        bg = C.gold;
        fg = C.ink;
      }
      if (!narrator.supported) {
        label = "Audio —";
        bg = "#6b625b";
      }
    }
    g.clearRect(0, 0, W, H);
    // Darker lower rim gives the flat button a bit of thickness.
    roundedRect(g, 4, 8, W - 8, H - 10, H * 0.28);
    g.fillStyle = "rgba(0, 0, 0, 0.28)";
    g.fill();
    roundedRect(g, 4, 2, W - 8, H - 12, H * 0.28);
    g.fillStyle = bg;
    g.fill();
    if (key === "audio" && (st === "playing" || st === "paused")) {
      g.save();
      roundedRect(g, 4, 2, W - 8, H - 12, H * 0.28);
      g.clip();
      g.fillStyle = st === "playing" ? "rgba(28, 25, 23, 0.25)" : "rgba(255, 255, 255, 0.25)";
      g.fillRect(4, H - 24, (W - 8) * narrator.progress(), 14);
      g.restore();
    }
    g.font = font(700, Math.round(H * 0.34));
    const tw = g.measureText(label).width;
    const is = H * 0.32;
    const gap = H * 0.1;
    const x0 = (W - (is + gap + tw)) / 2;
    drawIcon(g, icon, x0 + is / 2, H / 2 - 4, is, fg);
    g.fillStyle = fg;
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.fillText(label, x0 + is + gap, H / 2 - 3);
    refresh(b.el);
  }

  function wrapText(g, text, maxW) {
    const lines = [];
    let line = "";
    for (const word of text.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && g.measureText(next).width > maxW) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    return [...lines, line];
  }

  const triviaRows = (c) => [
    ["Kisaran harga", c.trivia.price, `Sumber: ${c.trivia.priceSource}`],
    ["Asal batu / mineral", c.trivia.origin, ""],
    ["Tahukah kamu?", c.trivia.fact, ""],
  ];

  // "Fun Fact" tab: price, where the stone comes from, and one surprising fact.
  function drawTrivia(g, c) {
    const { pad } = INFO;
    const top = TAB.y + TAB.h + 22;
    const maxW = INFO.W - pad * 2 - 34;
    const space = INFO.H - 30 - top;
    let size = 36;
    let rows;
    let used;
    do {
      size -= 1;
      g.font = font(600, size);
      rows = triviaRows(c).map(([title, text, note]) => ({ title, note, lines: wrapText(g, text, maxW) }));
      used = rows.reduce((h, r) => h + 36 + r.lines.length * size * 1.3 + (r.note ? 30 : 0), 0);
    } while (used > space - 28 && size > 22);

    const gap = Math.min(26, (space - used) / 2);
    let y = top;
    g.textAlign = "left";
    g.textBaseline = "top";
    rows.forEach((r) => {
      const h = 36 + r.lines.length * size * 1.3 + (r.note ? 30 : 0);
      roundedRect(g, pad, y + 2, 8, h - 8, 4);
      g.fillStyle = C.gold;
      g.fill();
      g.fillStyle = G.accent;
      g.font = font(800, 25);
      g.fillText(r.title, pad + 28, y);
      g.fillStyle = G.text;
      g.font = font(600, size);
      r.lines.forEach((line, i) => g.fillText(line, pad + 28, y + 36 + i * size * 1.3));
      if (r.note) {
        g.fillStyle = G.text3;
        fitFont(g, r.note, 500, 23, maxW);
        g.fillText(r.note, pad + 28, y + 38 + r.lines.length * size * 1.3);
      }
      y += h + gap;
    });
  }

  function drawTabs(p) {
    for (const t of TABS) {
      const { el, cv } = p.tabs[t.page];
      const g = cv.getContext("2d");
      const on = state.page === t.page;
      g.clearRect(0, 0, cv.width, cv.height);
      roundedRect(g, 2, 2, cv.width - 4, cv.height - 4, 20);
      g.fillStyle = on ? C.teal : G.chip;
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = on ? C.teal : G.line;
      g.stroke();
      g.fillStyle = on ? "#ffffff" : G.text2;
      g.font = font(800, 30);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(t.label, cv.width / 2, cv.height / 2 + 1);
      refresh(el);
    }
  }

  function renderPanel(p) {
    drawTabs(p);
    renderPhoto(p);
    drawInfo(p);
    for (const b of BUTTONS) drawButton(p, b.key);
    drawLabel(p);
  }

  function expandPanel(p, animate) {
    p.label.setAttribute("visible", false);
    p.root.setAttribute("visible", true);
    if (animate) {
      p.root.object3D.position.set(0, 0.3, 0);
      p.target.querySelectorAll(".part-photo, .part-info").forEach((el) => el.object3D.scale.set(1, 0.02, 1));
      p.target.querySelector(".part-buttons").object3D.scale.set(0.6, 0.6, 0.6);
      p.target.querySelector(".gem").object3D.scale.set(0.01, 0.01, 0.01);
      p.parts.forEach((el) => el.emit("panel-in", null, false));
    }
  }

  function collapsePanel(p) {
    p.root.setAttribute("visible", false);
    p.label.setAttribute("visible", true);
    p.label.emit("label-in", null, false);
  }

  function hidePanel(p) {
    p.root.setAttribute("visible", false);
    p.label.setAttribute("visible", false);
  }

  /* ------------------------------------------------------------------ *
   * Tracking events
   * ------------------------------------------------------------------ */

  function activate(id) {
    if (state.active === id) return;
    state.active = id;
    state.photo = 0;
    state.page = "info";
    state.collapsed = {};
    loadNarration(id);
    panelsFor(id).forEach((p) => (p.scroll = 0));
  }

  // Looping animations only run while their nameplate is tracked, so the phone's
  // main thread is free for MindAR's detection while scanning.
  function setLive(p, on) {
    for (const el of [p.fx, p.root, p.label]) {
      if (!el.hasLoaded) continue;
      if (on) el.play();
      else el.pause();
    }
  }

  function onTargetFound(p) {
    if (state.mode !== "scanning") return;
    const id = p.id;
    const now = performance.now();
    const quickReturn = state.tracked === null && now - p.lostAt < 1200;
    state.tracked = id;
    p.steady.reset(quickReturn);
    setLive(p, true);
    p.fx.emit("fx-in", null, false);

    if (state.lastDing.id !== id || now - state.lastDing.t > 4000) {
      sfx.ding();
      if (navigator.vibrate) navigator.vibrate(35);
    }
    state.lastDing = { id, t: now };

    activate(id);
    renderPanel(p);
    if (state.collapsed[id]) collapsePanel(p);
    else expandPanel(p, !quickReturn); // don't replay the intro on a brief tracking flicker
    updateStatus();
  }

  // Replace MindAR's raw pose with the stabilised one before every rendered frame.
  // MindAR assigns a new Matrix4 per camera update, so a changed object means new data.
  AFRAME.registerComponent("steady-anchors", {
    tick(time, dt) {
      for (const p of panels) {
        const o = p.target.object3D;
        if (!o.visible) continue;
        if (o.matrix !== p.steadyMatrix) p.steady.sample(o.matrix.elements, performance.now() / 1000);
        if (!p.steady.step(dt / 1000, p.steadyMatrix.elements)) continue;
        o.matrix = p.steadyMatrix;
        o.matrixWorldNeedsUpdate = true;
      }
    },
  });
  els.scene.setAttribute("steady-anchors", "");

  function onTargetLost(p) {
    p.lostAt = performance.now();
    setLive(p, false);
    if (state.tracked === p.id) state.tracked = null;
    updateStatus();
  }

  // When the plate is aimed at the middle of the screen the panel hanging below it
  // can run off the bottom; tell the visitor to tilt down (the panel stays anchored).
  const panelHint = $("panel-hint");
  const bottomPoint = new THREE.Vector3();
  setInterval(() => {
    let show = false;
    if (state.mode === "scanning" && state.tracked && !state.collapsed[state.tracked] && !state.card && !state.zoomOpen) {
      const p = visiblePanels().find((x) => x.id === state.tracked);
      const row = p && p.target.querySelector(".part-buttons");
      if (row && row.object3D && els.scene.camera) {
        bottomPoint.set(0, -P.btnH / 2, 0);
        row.object3D.localToWorld(bottomPoint);
        bottomPoint.project(els.scene.camera);
        const r = els.scene.canvas.getBoundingClientRect();
        const y = r.top + ((1 - bottomPoint.y) / 2) * r.height;
        show = y > window.innerHeight - 70;
      }
    }
    if (show !== !panelHint.hidden) panelHint.hidden = !show;
  }, 300);

  function updateStatus() {
    const tracked = state.tracked ? byId[state.tracked] : null;
    const active = state.active ? byId[state.active] : null;
    let text = "Mendeteksi marker…";
    let cls = "";
    let action = false;
    if (state.mode === "starting") {
      text = "Menyiapkan kamera…";
    } else if (tracked) {
      cls = "is-found";
      if (state.collapsed[tracked.id]) {
        text = `${tracked.name} · ketuk untuk buka info`;
        action = true;
      } else {
        text = `Marker terdeteksi: ${tracked.name}`;
      }
    } else if (active && !state.collapsed[active.id]) {
      text = `Papan ${active.name} tidak terlihat · ketuk untuk baca kartu`;
      cls = "is-action";
      action = true;
    }
    els.statusPill.className = `pill ${cls}`;
    els.statusPill.disabled = !action;
    els.statusText.textContent = text;
    document.body.classList.toggle("is-tracking", !!tracked);
  }

  /* ------------------------------------------------------------------ *
   * Touch interaction with the 3D panel (tap buttons, drag to scroll,
   * two-finger pinch to zoom camera)
   * ------------------------------------------------------------------ */

  const ray = { caster: null, ndc: null };
  let press = null;

  function isShown(obj) {
    for (let o = obj; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  function entityOf(obj) {
    for (let o = obj; o; o = o.parent) if (o.el) return o.el;
    return null;
  }

  function pick(e) {
    const canvas = els.scene.canvas;
    const r = canvas.getBoundingClientRect();
    ray.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.caster.setFromCamera(ray.ndc, els.scene.camera);
    const meshes = [];
    for (const p of visiblePanels()) {
      for (const el of p.clickables) {
        const mesh = el.getObject3D("mesh");
        if (mesh && isShown(mesh)) meshes.push(mesh);
      }
    }
    const hit = ray.caster.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    const el = entityOf(hit.object);
    const p = el && panels.find((x) => x.clickables.includes(el));
    return p ? { el, p, action: el.dataset.action } : null;
  }

  // Canvas pixels of the info texture per screen pixel, for drag scrolling.
  function infoPixelsPerScreenPixel(p) {
    const mesh = p.info.getObject3D("mesh");
    const camera = els.scene.camera;
    const r = els.scene.canvas.getBoundingClientRect();
    const toScreenY = (y) => {
      const v = new THREE.Vector3(0, y, 0);
      mesh.localToWorld(v);
      v.project(camera);
      return ((1 - v.y) / 2) * r.height;
    };
    const px = Math.abs(toScreenY(-P.infoH / 2) - toScreenY(P.infoH / 2)) || 1;
    return INFO.H / px;
  }

  function runAction(action, p) {
    const c = byId[p.id];
    switch (action) {
      case "prev":
      case "next":
        sfx.click();
        state.photo = (state.photo + (action === "next" ? 1 : -1) + c.images.length) % c.images.length;
        panelsFor(p.id).forEach(renderPhoto);
        break;
      case "zoom":
        sfx.click();
        openZoom(p.id);
        break;
      case "audio":
        loadNarration(p.id);
        narrator.toggle();
        break;
      case "tab-info":
      case "tab-fact":
        sfx.click();
        state.page = action.slice(4);
        panelsFor(p.id).forEach(renderPanel);
        break;
      case "read":
        sfx.click();
        openCard(p.id, "reader");
        break;
      case "close":
        sfx.click();
        state.collapsed[p.id] = true;
        if (state.narratorFor === p.id) narrator.stop();
        panelsFor(p.id).forEach((x) => x.target.object3D.visible && collapsePanel(x));
        updateStatus();
        break;
      case "expand":
        sfx.click();
        state.collapsed[p.id] = false;
        activate(p.id);
        panelsFor(p.id).forEach((x) => x.target.object3D.visible && expandPanel(x, true));
        updateStatus();
        break;
    }
  }

  function bindPanelInput() {
    const canvas = els.scene.canvas;
    ray.caster = new THREE.Raycaster();
    ray.ndc = new THREE.Vector2();
    const touches = new Map();
    let pinch = null;

    canvas.addEventListener("pointerdown", (e) => {
      if (state.mode !== "scanning" || state.card || state.zoomOpen) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}

      // Jika 2 jari menyentuh layar, alihkan ke pinch-to-zoom kamera
      if (touches.size >= 2 && camZoom.active) {
        press = null;
        const [a, b] = [...touches.values()];
        pinch = {
          dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          zoom: camZoom.value,
        };
        e.preventDefault();
        return;
      }

      const hit = pick(e);
      if (!hit) return;
      e.preventDefault();
      if (hit.action !== "text") hit.el.emit("press", null, false);
      press = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        moved: false,
        ...hit,
        scroll0: hit.p.scroll,
        ratio: hit.action === "text" ? infoPixelsPerScreenPixel(hit.p) : 1,
      };
    });

    canvas.addEventListener("pointermove", (e) => {
      if (touches.has(e.pointerId)) {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (pinch && touches.size >= 2) {
        const [a, b] = [...touches.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        camZoom.set(pinch.zoom * (dist / pinch.dist));
        return;
      }
      if (!press || e.pointerId !== press.id) return;
      const dy = e.clientY - press.y;
      if (Math.hypot(e.clientX - press.x, dy) > 8) press.moved = true;
      if (press.action === "text" && press.moved && state.page === "info") {
        press.p.scroll = clamp(press.scroll0 - dy * press.ratio, 0, maxScroll(press.p));
        drawInfo(press.p);
      }
    });

    const end = (e) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = null;
      if (!press || e.pointerId !== press.id) return;
      const done = press;
      press = null;
      if (e.type === "pointerup" && !done.moved && done.action !== "text") runAction(done.action, done.p);
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);

    canvas.addEventListener(
      "wheel",
      (e) => {
        if (state.mode !== "scanning" || state.card || state.zoomOpen) return;
        const hit = pick(e);
        if (!hit || hit.action !== "text" || state.page !== "info") return;
        e.preventDefault();
        hit.p.scroll = clamp(hit.p.scroll + e.deltaY, 0, maxScroll(hit.p));
        drawInfo(hit.p);
      },
      { passive: false },
    );
  }

  // Keep the AR narration button and highlighted sentence in sync.
  narrator.onChange(() => {
    for (const p of visiblePanels()) {
      if (p.id !== state.narratorFor) continue;
      drawButton(p, "audio");
      const k = narrator.chunk;
      if (k !== p.drawn.reading) {
        if (k > 0 && p.layout) {
          const line = p.layout.lines.find((l) => l.words.some((w) => w.chunk === k));
          if (line && (line.y < p.scroll || line.y + INFO.lh > p.scroll + textViewH() - 40)) {
            p.scroll = clamp(line.y - INFO.lh * 0.5, 0, maxScroll(p));
          }
        }
        drawInfo(p);
      }
    }
  });

  /* ------------------------------------------------------------------ *
   * Camera zoom (hardware MediaStreamTrack zoom + CSS fallback)
   * ------------------------------------------------------------------ */

  const camZoom = (() => {
    const arContainer = $("ar-container");
    let track = null;
    let mode = "none"; // "hardware" | "digital" | "none"
    let min = 1;
    let max = 4;
    let step = 0.1;
    let value = 1;
    let applying = false;
    let pending = null;
    let lastApplied = 1;

    function snap(v) {
      const c = clamp(v, min, max);
      if (mode === "hardware" && step > 0) {
        const s = min + Math.round((c - min) / step) * step;
        return clamp(Number(s.toFixed(3)), min, max);
      }
      return Number(c.toFixed(2));
    }

    function renderUI() {
      const base = clamp(1, min, max);
      els.camZoomLevel.textContent = `${value.toFixed(1)}x`;
      els.camZoomOut.disabled = value <= min + 0.001;
      els.camZoomIn.disabled = value >= max - 0.001;
      els.camZoomLevel.title =
        Math.abs(value - base) > 0.05 ? "Ketuk untuk reset ke 1.0x" : "Ketuk untuk zoom 2.0x";
    }

    function pushHardware(v) {
      if (!track) return;
      if (applying) {
        pending = v;
        return;
      }
      applying = true;
      lastApplied = v;
      track
        .applyConstraints({ advanced: [{ zoom: v }] })
        .catch((err) => console.warn("Gagal mengatur hardware zoom kamera:", err))
        .finally(() => {
          applying = false;
          if (pending !== null) {
            const next = pending;
            pending = null;
            if (Math.abs(next - lastApplied) > 0.001) pushHardware(next);
          }
        });
    }

    function apply(v) {
      value = snap(v);
      if (mode === "hardware") {
        pushHardware(value);
      } else if (mode === "digital") {
        arContainer.style.transformOrigin = "center center";
        arContainer.style.transform = value > 1.001 ? `scale(${value})` : "";
      }
      renderUI();
    }

    return {
      get value() {
        return value;
      },
      get active() {
        return mode !== "none";
      },
      init(video) {
        track = video && video.srcObject ? video.srcObject.getVideoTracks()[0] || null : null;
        const caps = track && typeof track.getCapabilities === "function" ? track.getCapabilities() : null;
        if (caps && caps.zoom && caps.zoom.max > caps.zoom.min) {
          mode = "hardware";
          min = caps.zoom.min || 1;
          max = Math.min(caps.zoom.max, 4); // dibatasi maks 4x agar tracking tetap stabil
          step = caps.zoom.step || 0.1;
          const settings = typeof track.getSettings === "function" ? track.getSettings() : {};
          value = snap(settings.zoom || min);
          arContainer.style.transform = "";
        } else {
          mode = "digital";
          min = 1;
          max = 3;
          step = 0.1;
          value = 1;
          arContainer.style.transform = "";
        }
        applying = false;
        pending = null;
        lastApplied = value;
        els.camZoom.hidden = false;
        els.camZoom.dataset.mode = mode;
        renderUI();
      },
      set(v) {
        if (mode === "none") return;
        apply(v);
      },
      stepBy(delta) {
        if (mode === "none") return;
        apply(value + delta);
      },
      togglePreset() {
        if (mode === "none") return;
        const base = clamp(1, min, max);
        apply(Math.abs(value - base) > 0.05 ? base : Math.min(2, max));
      },
      reset() {
        if (mode === "hardware" && track && track.readyState === "live") {
          track.applyConstraints({ advanced: [{ zoom: clamp(1, min, max) }] }).catch(() => {});
        }
        arContainer.style.transform = "";
        track = null;
        mode = "none";
        value = 1;
        applying = false;
        pending = null;
        els.camZoom.hidden = true;
      },
    };
  })();

  /* ------------------------------------------------------------------ *
   * Start / stop AR (RS-01 → RS-02, KF-12)
   * ------------------------------------------------------------------ */

  const arSystem = () => els.scene.systems && els.scene.systems["mindar-image-system"];

  // Field-test switch: add ?hd=1 to the URL to ask the camera for 1280x720 instead of
  // the browser default (usually 640x480). More pixels on the small nameplate, but
  // heavier processing, so it is opt-in until it has been tried on real phones.
  const HD = new URLSearchParams(location.search).has("hd");
  if (HD && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (constraints) => {
      if (constraints && constraints.video && typeof constraints.video === "object") {
        constraints = {
          ...constraints,
          video: { ...constraints.video, width: { ideal: 1280 }, height: { ideal: 720 } },
        };
      }
      return getUserMedia(constraints);
    };
  }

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
    const v = arSystem().video;
    camZoom.init(v);
    if (HD) {
      $("reticle-note").textContent = `Mode HD · kamera ${v.videoWidth}×${v.videoHeight}`;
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
    camZoom.reset();
    try {
      arSystem().stop();
    } catch (err) {
      console.warn(err);
      stopCameraTracks();
    }
    state.arRunning = false;
    panels.forEach((p) => {
      p.target.object3D.visible = false;
      hidePanel(p);
      setLive(p, false);
    });
  }

  function exitAR() {
    sfx.click();
    closeZoom(true);
    closeCard(true);
    narrator.stop();
    if (state.arRunning) stopAR();
    else if (state.starting) state.cancelStart = true;
    state.tracked = null;
    state.active = null;
    state.collapsed = {};
    setMode("home");
  }

  /* ------------------------------------------------------------------ *
   * 2D reader card: home preview and "Baca" from the AR panel
   * ------------------------------------------------------------------ */

  function renderCard(c) {
    els.cardEyebrow.textContent = `No. ${c.no} · ${c.category}`;
    els.cardTitle.textContent = c.name;
    els.cardSub.textContent = c.alias;
    els.cardFacts.innerHTML = c.facts
      .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
      .join("");
    const { chunks, paras } = prep(c);
    els.cardText.innerHTML = paras
      .map((para) => `<p>${para.map((k) => `<span data-chunk="${k}">${esc(chunks[k])} </span>`).join("")}</p>`)
      .join("");
    els.cardTrivia.innerHTML = triviaRows(c)
      .map(([title, text, note]) => `<dt>${esc(title)}</dt><dd>${esc(text)}${note ? `<small>${esc(note)}</small>` : ""}</dd>`)
      .join("");
    loadNarration(c.id);
    els.cardBody.scrollTop = 0;
  }

  function openCard(id, source) {
    const c = byId[id];
    if (!c) return;
    closeZoom(true);
    if (source === "preview" && state.card !== id) state.photo = 0;
    state.card = id;
    state.cardSource = source;
    renderCard(c);
    showPhoto(state.photo);
    renderAudio();
    document.body.classList.add("has-card");
    reveal(els.card);
    updateStatus();
  }

  function closeCard(immediate) {
    if (!state.card) return;
    const { card: id, cardSource: source } = state;
    if (source === "preview") narrator.stop(); // narration keeps going when returning to AR
    closeZoom(true);
    conceal(els.card, immediate);
    state.card = null;
    state.cardSource = null;
    document.body.classList.remove("has-card");
    if (source === "reader") panelsFor(id).forEach(renderPhoto); // gallery may have moved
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
    else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) openZoom(state.card);
  });
  els.gallery.addEventListener("pointercancel", () => (swipe = null));

  function renderAudio() {
    const st = state.card && state.narratorFor === state.card ? narrator.status : "idle";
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
    const k = st === "idle" ? -1 : narrator.chunk;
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

  function openZoom(id) {
    const c = byId[id];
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
  els.camZoomOut.addEventListener("click", () => {
    sfx.click();
    camZoom.stepBy(-0.5);
  });
  els.camZoomIn.addEventListener("click", () => {
    sfx.click();
    camZoom.stepBy(0.5);
  });
  els.camZoomLevel.addEventListener("click", () => {
    sfx.click();
    camZoom.togglePreset();
  });
  els.scene.addEventListener("arReady", onArReady);
  els.scene.addEventListener("arError", onArError);

  els.collectionList.addEventListener("click", (e) => {
    const btn = e.target.closest(".coll");
    if (!btn) return;
    sfx.unlock();
    openCard(btn.dataset.id, "preview");
  });

  els.statusPill.addEventListener("click", () => {
    if (state.tracked && state.collapsed[state.tracked]) {
      const p = visiblePanels().find((x) => x.id === state.tracked);
      if (p) runAction("expand", p);
    } else if (!state.tracked && state.active) {
      openCard(state.active, "reader");
    }
  });

  els.cardX.addEventListener("click", () => closeCard());
  els.btnClose.addEventListener("click", () => closeCard());
  els.galleryPrev.addEventListener("click", () => showPhoto(state.photo - 1));
  els.galleryNext.addEventListener("click", () => showPhoto(state.photo + 1));
  els.galleryZoom.addEventListener("click", () => openZoom(state.card));
  els.btnZoom.addEventListener("click", () => openZoom(state.card));
  els.btnAudio.addEventListener("click", () => {
    loadNarration(state.card);
    narrator.toggle();
  });
  els.audioToggle.addEventListener("click", () => narrator.toggle());
  els.zoomClose.addEventListener("click", () => closeZoom());
  els.zoomX.addEventListener("click", () => {
    closeZoom();
    closeCard();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (state.zoomOpen) closeZoom();
    else if (state.card) closeCard();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) narrator.pause();
  });

  targets.forEach((t, i) => createPanel(i, t));
  // Redraw panel textures once the web font is ready (they fall back to system fonts until then).
  const fontReady = document.fonts
    ? Promise.all([
        document.fonts.load(font(800, 66)),
        document.fonts.load(font(700, 29)),
        document.fonts.load(font(500, 38)),
      ])
    : Promise.resolve();
  Promise.race([fontReady, new Promise((r) => setTimeout(r, 3000))])
    .catch(() => {})
    .then(() => panels.forEach((p) => (p.layout = null)));

  const onSceneLoaded = () => {
    bindPanelInput();
    // The scene starts every entity on load; park the AR animations until a plate is found.
    setTimeout(() => panels.forEach((p) => setLive(p, false)), 0);
  };
  if (els.scene.hasLoaded) onSceneLoaded();
  else els.scene.addEventListener("loaded", onSceneLoaded, { once: true });

  renderAudio();
  setMode("home");
})();
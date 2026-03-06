export function createCameraController({
  ui,
  board,
  getCurrentCell,
  getLookAheadCell,
  getCurrentZoneBounds
}) {
  const state = {
    fitScale: 1,
    zoomMul: 1,
    motionActive: false,
    mode: "auto",
    smoothMs: 520,

    lastBase: null,

    breathingOn: false,
    breathRaf: 0
  };

  let animTimer = null;

  function recalcFitScale() {
    if (!ui.boardWrap) return;

    const scaleX = ui.boardWrap.clientWidth / board.width;
    const scaleY = ui.boardWrap.clientHeight / board.height;
    state.fitScale = Math.min(scaleX, scaleY) * 0.98;
  }

  function setMotion(active) {
    state.motionActive = !!active;
    ui.boardWrap?.classList.toggle("is-moving", state.motionActive);

    if (state.motionActive) {
      stopBreathing();
    }
  }

  function setMode(mode) {
    if (!["auto", "follow", "overview"].includes(mode)) return;
    state.mode = mode;

    if (state.mode !== "auto") {
      stopBreathing();
    }
  }

  function cycleMode() {
    if (state.mode === "auto") {
      state.mode = "follow";
      stopBreathing();
      return state.mode;
    }

    if (state.mode === "follow") {
      state.mode = "overview";
      stopBreathing();
      return state.mode;
    }

    state.mode = "auto";
    return state.mode;
  }

  function getMode() {
    return state.mode;
  }

  function getModeLabel() {
    if (state.mode === "auto") return "AUTO";
    if (state.mode === "follow") return "FOLLOW";
    return "OVERVIEW";
  }

  function getEffectiveFollow() {
    return state.mode !== "overview";
  }

  function setZoomMultiplier(nextZoom) {
    state.zoomMul = clamp(nextZoom, 0.82, 2.6);
  }

  function getZoomMultiplier() {
    return state.zoomMul;
  }

  function markCameraAnimating(enabled) {
    if (!ui.boardWrap) return;

    if (!enabled) {
      ui.boardWrap.classList.remove("is-camera-anim");
      if (animTimer) {
        clearTimeout(animTimer);
        animTimer = null;
      }
      return;
    }

    ui.boardWrap.classList.add("is-camera-anim");
    if (animTimer) clearTimeout(animTimer);
    animTimer = setTimeout(() => {
      ui.boardWrap?.classList.remove("is-camera-anim");
      animTimer = null;
    }, state.smoothMs + 60);
  }

  function quantizeTransform(tx, ty, scale) {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const q = 1 / dpr;

    const qTx = Math.round(tx / q) * q;
    const qTy = Math.round(ty / q) * q;
    const qScale = Math.round(scale * 1000) / 1000;

    return { tx: qTx, ty: qTy, scale: qScale };
  }

  function applyTransform({ tx, ty, scale }, { smooth, markAnim }) {
    if (!ui.board) return;

    const snapped = quantizeTransform(tx, ty, scale);

    ui.board.style.transition = smooth
      ? `transform ${state.smoothMs}ms cubic-bezier(0.12, 0.9, 0.18, 1)`
      : "none";

    ui.board.style.transform = `translate3d(${snapped.tx}px, ${snapped.ty}px, 0) scale(${snapped.scale})`;

    if (markAnim && smooth) markCameraAnimating(true);
    if (markAnim && !smooth) markCameraAnimating(false);

    if (ui.focusVignette) ui.focusVignette.classList.remove("is-on");
  }

  function shouldBreath({ overview }) {
    if (!ui.boardWrap || !ui.board) return false;
    if (overview) return false;
    if (state.mode !== "auto") return false;
    if (state.motionActive) return false;
    if (!state.lastBase) return false;
    if (document.visibilityState === "hidden") return false;
    return true;
  }

  function startBreathing() {
    if (state.breathingOn) return;
    state.breathingOn = true;

    const amp = 0.012; // ~1.2%
    const periodMs = 980;

    const tick = () => {
      if (!state.breathingOn) return;

      if (document.visibilityState === "hidden") {
        state.breathRaf = requestAnimationFrame(tick);
        return;
      }

      const base = state.lastBase;
      if (!base) {
        state.breathRaf = requestAnimationFrame(tick);
        return;
      }

      const t = performance.now() / periodMs;
      const mul = 1 + Math.sin(t * Math.PI * 2) * amp;

      applyTransform(
        { tx: base.tx, ty: base.ty, scale: base.scale * mul },
        { smooth: false, markAnim: false }
      );

      state.breathRaf = requestAnimationFrame(tick);
    };

    state.breathRaf = requestAnimationFrame(tick);
  }

  function stopBreathing() {
    state.breathingOn = false;
    if (state.breathRaf) {
      cancelAnimationFrame(state.breathRaf);
      state.breathRaf = 0;
    }
  }

  function update({ smooth = true, forceOverview = false } = {}) {
    if (!ui.boardWrap || !ui.board) return;

    const currentCell = getCurrentCell();
    if (!currentCell) return;

    const wrapW = ui.boardWrap.clientWidth;
    const wrapH = ui.boardWrap.clientHeight;
    const isMobile = window.matchMedia("(max-width: 980px)").matches;

    const overview = forceOverview || state.mode === "overview";

    let scale = state.fitScale;
    let tx = 0;
    let ty = 0;

    if (!overview) {
      const autoIdleZoom = isMobile ? 1.12 : 1.36;
      const autoMoveZoom = isMobile ? 1.18 : 1.48;
      const followZoom = isMobile ? 1.24 : 1.62;

      const baseZoom = state.mode === "follow"
        ? followZoom
        : (state.motionActive ? autoMoveZoom : autoIdleZoom);

      scale = state.fitScale * baseZoom * state.zoomMul;

      const lookAheadCell = state.motionActive
        ? (getLookAheadCell?.() || null)
        : null;

      const leadX = lookAheadCell ? (lookAheadCell.x - currentCell.x) * 0.22 : 0;
      const leadY = lookAheadCell ? (lookAheadCell.y - currentCell.y) * 0.12 : 0;

      tx = wrapW * 0.50 - (currentCell.x + leadX) * scale;
      ty = wrapH * 0.56 - (currentCell.y + leadY) * scale;

      const minTx = wrapW - board.width * scale;
      const minTy = wrapH - board.height * scale;
      tx = clamp(tx, minTx, 0);
      ty = clamp(ty, minTy, 0);
    } else {
      const zoneBounds = getCurrentZoneBounds?.();

      if (zoneBounds) {
        const padX = isMobile ? 56 : 72;
        const padY = isMobile ? 64 : 84;

        const targetWidth = zoneBounds.width + padX * 2;
        const targetHeight = zoneBounds.height + padY * 2;

        const zoneScaleX = wrapW / targetWidth;
        const zoneScaleY = wrapH / targetHeight;

        scale = Math.min(zoneScaleX, zoneScaleY) * 1.04 * state.zoomMul;

        const centerX = zoneBounds.x + zoneBounds.width / 2;
        const centerY = zoneBounds.y + zoneBounds.height / 2;

        tx = wrapW / 2 - centerX * scale;
        ty = wrapH / 2 - centerY * scale;

        const minTx = wrapW - board.width * scale;
        const minTy = wrapH - board.height * scale;
        tx = clamp(tx, minTx, 0);
        ty = clamp(ty, minTy, 0);
      } else {
        scale = state.fitScale * 1.02 * state.zoomMul;
        tx = (wrapW - board.width * scale) / 2;
        ty = (wrapH - board.height * scale) / 2;
      }
    }

    state.lastBase = { tx, ty, scale };

    applyTransform({ tx, ty, scale }, { smooth, markAnim: true });

    if (shouldBreath({ overview })) startBreathing();
    else stopBreathing();
  }

  return {
    recalcFitScale,
    setMotion,
    setMode,
    cycleMode,
    getMode,
    getModeLabel,
    getEffectiveFollow,
    setZoomMultiplier,
    getZoomMultiplier,
    update
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
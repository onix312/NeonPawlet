// File: src/app.js
import { APP_VERSION, STORAGE_KEYS, EVENT_META, HOTKEYS, SAFE_AREA_DEFAULTS } from "./config.js";
import { loadContent } from "./data/content.js";
import {
  buildBoard,
  createCellsById,
  createZoneBoundsMap,
  getZoneById
} from "./logic/board.js";
import {
  createSeason,
  repairSeason,
  createHistoryItem
} from "./logic/season.js";
import {
  rollDiceAction,
  completeCurrentGame,
  skipCurrentGame,
  rerollCurrentGame
} from "./logic/actions.js";
import { loadJsonState, saveJsonState, downloadJsonFile, readJsonFile } from "./services/storage.js";
import { createAudioService } from "./services/audio.js";
import { createCoverService } from "./services/covers.js";
import { createModalController } from "./ui/modal.js";
import { createCameraController } from "./director/camera.js";
import { createCinematicsController } from "./director/cinematics.js";
import { renderBoard } from "./render/board.js";
import { renderSidebar } from "./render/sidebar.js";

const SEASON_STORAGE_KEY = STORAGE_KEYS.previewState;

const ui = {
  app: document.getElementById("app"),
  scanline: document.querySelector(".scanline"),

  statLapki: document.getElementById("statLapki"),
  statRerolls: document.getElementById("statRerolls"),
  statShields: document.getElementById("statShields"),
  statCleared: document.getElementById("statCleared"),
  statZone: document.getElementById("statZone"),

  boardWrap: document.getElementById("boardWrap"),
  board: document.getElementById("board"),
  boardSvg: document.getElementById("boardSvg"),
  boardNodes: document.getElementById("boardNodes"),
  pawn: document.getElementById("pawn"),
  focusVignette: document.getElementById("focusVignette"),
  particles: document.getElementById("particles"),
  diceContainer: document.getElementById("diceContainer"),
  dice3d: document.getElementById("dice3d"),

  directorBanner: document.getElementById("directorBanner"),
  directorBannerKicker: document.getElementById("directorBannerKicker"),
  directorBannerTitle: document.getElementById("directorBannerTitle"),
  directorBannerSubtitle: document.getElementById("directorBannerSubtitle"),

  selectedStatus: document.getElementById("selectedStatus"),
  selectedCellNumber: document.getElementById("selectedCellNumber"),
  selectedCover: document.getElementById("selectedCover"),
  selectedCoverFallback: document.getElementById("selectedCoverFallback"),
  selectedCoverFallbackText: document.getElementById("selectedCoverFallbackText"),
  selectedTitle: document.getElementById("selectedTitle"),
  selectedGenre: document.getElementById("selectedGenre"),
  selectedHours: document.getElementById("selectedHours"),
  selectedDescription: document.getElementById("selectedDescription"),
  selectedTags: document.getElementById("selectedTags"),
  selectedEffect: document.getElementById("selectedEffect"),

  currentTask: document.getElementById("currentTask"),
  history: document.getElementById("history"),
  miniRadarCanvas: document.getElementById("miniRadarCanvas"),

  mobileSheetBackdrop: document.getElementById("mobileSheetBackdrop"),
  mobileSheet: document.getElementById("mobileSheet"),
  mobileSheetClose: document.getElementById("mobileSheetClose"),
  mobileSheetStatus: document.getElementById("mobileSheetStatus"),
  mobileSheetCell: document.getElementById("mobileSheetCell"),
  mobileSheetTitle: document.getElementById("mobileSheetTitle"),
  mobileSheetMeta: document.getElementById("mobileSheetMeta"),
  mobileSheetDesc: document.getElementById("mobileSheetDesc"),
  mobileSheetEffect: document.getElementById("mobileSheetEffect"),
  mobileSheetTask: document.getElementById("mobileSheetTask"),

  btnRoll: document.getElementById("btnRoll"),
  btnComplete: document.getElementById("btnComplete"),
  btnSkip: document.getElementById("btnSkip"),
  btnReroll: document.getElementById("btnReroll"),
  btnFocus: document.getElementById("btnFocus"),
  btnZoomIn: document.getElementById("btnZoomIn"),
  btnZoomOut: document.getElementById("btnZoomOut"),
  btnZoomReset: document.getElementById("btnZoomReset"),
  btnReset: document.getElementById("btnReset"),
  btnNextSeason: document.getElementById("btnNextSeason"),
  btnExportSeason: document.getElementById("btnExportSeason"),
  btnImportSeason: document.getElementById("btnImportSeason"),
  seasonImportInput: document.getElementById("seasonImportInput"),

  modalBackdrop: document.getElementById("modalBackdrop"),
  modalTitle: document.getElementById("modalTitle"),
  modalBody: document.getElementById("modalBody"),
  modalActions: document.getElementById("modalActions"),
  modalClose: document.getElementById("modalClose")
};

const app = {
  ui,
  content: null,
  board: null,
  cellsById: new Map(),
  zoneBounds: new Map(),
  state: null,

  audio: null,
  modal: null,
  covers: null,
  camera: null,
  cinematics: null,

  coverRequestToken: 0,

  getCurrentCell() {
    return this.cellsById.get(this.state.currentCellId) || this.board.cells[0];
  },

  getSelectedCell() {
    return this.cellsById.get(this.state.selectedCellId) || this.getCurrentCell();
  },

  getZone(zoneId) {
    return getZoneById(this.board, zoneId);
  },

  getCurrentZoneBounds() {
    return this.zoneBounds.get(this.getCurrentCell().zone) || null;
  },

  getCellType(cellId) {
    return this.state.cellTypesById[cellId] || "game";
  },

  getGameForCell(cellId) {
    const gameId = this.state.cellGameBindings[cellId];
    return this.content.gamesById.get(gameId) || null;
  },

  getSkipCost(game, type) {
    if (type === "boss") return 12;
    const hoursMax = game?.hoursMax ?? 0;
    return hoursMax > 25 ? 9 : 7;
  },

  getRewardLabel(cellId) {
    const type = this.getCellType(cellId);
    const game = this.getGameForCell(cellId);

    let reward = 1;
    if ((game?.hoursMax || 0) > 15) reward += 1;
    if (type === "boss") reward += 2;

    return `${reward} 🐾`;
  },

  getCellDetails(cell) {
    const type = this.getCellType(cell.id);

    if (type === "game" || type === "boss") {
      const game = this.getGameForCell(cell.id);
      const zone = this.getZone(cell.zone);

      return {
        statusLabel: EVENT_META[type]?.label || type.toUpperCase(),
        title: game?.title || "UNKNOWN",
        genre: (game?.genre || "—").toUpperCase(),
        hours: game?.hoursLabel || "—",
        description: game?.description || "—",
        tags: [
          `zone ${zone?.id ?? "?"}`,
          ...(game?.tags || []).slice(0, 6)
        ],
        effect: `Reward: ${this.getRewardLabel(cell.id)} / Skip: ${this.getSkipCost(game, type)}`
      };
    }

    return {
      statusLabel: EVENT_META[type]?.label || type.toUpperCase(),
      title: EVENT_META[type]?.label || type.toUpperCase(),
      genre: "EVENT",
      hours: "--",
      description: EVENT_META[type]?.description || "—",
      tags: ["event", `zone ${cell.zone}`, cell.localKey],
      effect: "Instant Effect"
    };
  },

  getSelectedTitle(cellId) {
    const cell = this.cellsById.get(cellId);
    if (!cell) return "UNKNOWN";
    return this.getCellDetails(cell).title;
  },

  getSelectedDescription(cellId) {
    const cell = this.cellsById.get(cellId);
    if (!cell) return "—";
    return this.getCellDetails(cell).description;
  },

  getLookAheadCell() {
    const currentCell = this.getCurrentCell();
    if (!currentCell?.links?.length) return null;

    const preferredNextId = currentCell.links[0];
    return this.cellsById.get(preferredNextId) || null;
  },

  addHistory(text) {
    this.state.history.push(createHistoryItem(text));
    if (this.state.history.length > 140) {
      this.state.history.shift();
    }
  },

  persist() {
    saveJsonState(SEASON_STORAGE_KEY, this.state);
  },

  showCoverFallback(title) {
    this.ui.selectedCover.style.display = "none";
    this.ui.selectedCoverFallback.style.display = "flex";
    this.ui.selectedCoverFallbackText.textContent = String(title || "NO DATA").toUpperCase();
  },

  async showCoverForGame(game) {
    if (!game) {
      this.showCoverFallback("NO DATA");
      return;
    }

    const requestToken = ++this.coverRequestToken;
    this.showCoverFallback(game.title);

    const url = await this.covers.resolveGameCover(game).catch(() => null);
    if (requestToken !== this.coverRequestToken) return;

    if (!url) {
      this.showCoverFallback(game.title);
      return;
    }

    this.ui.selectedCover.onload = () => {
      if (requestToken !== this.coverRequestToken) return;
      this.ui.selectedCover.style.display = "block";
      this.ui.selectedCoverFallback.style.display = "none";
    };

    this.ui.selectedCover.onerror = () => {
      if (requestToken !== this.coverRequestToken) return;
      this.showCoverFallback("NO SIGNAL");
    };

    this.ui.selectedCover.src = url;
  },

  openMobileSheet() {
    this.state.uiFlags.mobileSheetOpen = true;
  },

  closeMobileSheet() {
    this.state.uiFlags.mobileSheetOpen = false;
  },

  toggleMobileSheet(forceValue) {
    if (typeof forceValue === "boolean") {
      this.state.uiFlags.mobileSheetOpen = forceValue;
      return;
    }

    this.state.uiFlags.mobileSheetOpen = !this.state.uiFlags.mobileSheetOpen;
  },

  fx: {
    async animate3DDice() {
      const roll = Math.floor(Math.random() * 6) + 1;
      ui.diceContainer.classList.remove("hidden");
      ui.diceContainer.setAttribute("aria-hidden", "false");

      ui.dice3d.style.transition = "transform 0.1s linear";
      for (let i = 0; i < 10; i += 1) {
        ui.dice3d.style.transform = `rotateX(${Math.random() * 720}deg) rotateY(${Math.random() * 720}deg)`;
        await wait(70);
      }

      ui.dice3d.style.transition = "transform 0.55s cubic-bezier(0.2, 1, 0.3, 1)";
      const rotations = {
        1: [0, 0],
        2: [90, 0],
        3: [0, -90],
        4: [0, 90],
        5: [-90, 0],
        6: [180, 0]
      };
      const [rx, ry] = rotations[roll];
      ui.dice3d.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;

      await wait(950);
      ui.diceContainer.classList.add("hidden");
      ui.diceContainer.setAttribute("aria-hidden", "true");
      return roll;
    },

    shakeBoard(strength = 1) {
      const level = clamp(Math.round(Number(strength) || 1), 1, 3);
      ui.boardWrap.dataset.shake = String(level);

      ui.boardWrap.classList.remove("shake");
      void ui.boardWrap.offsetWidth;
      ui.boardWrap.classList.add("shake");
    },

    spawnParticles(x, y, opts = {}) {
      if (app.state.uiFlags.safeMode) return;

      const count = opts.count ?? 32;

      for (let i = 0; i < count; i += 1) {
        const particle = document.createElement("div");
        particle.className = "particle";

        const theme = opts.theme || "mix";
        let color = "var(--neon-cyan)";
        if (theme === "good") color = Math.random() > 0.5 ? "var(--neon-cyan)" : "var(--neon-green)";
        if (theme === "bad") color = Math.random() > 0.5 ? "var(--neon-red)" : "var(--neon-pink)";
        if (theme === "mix") color = Math.random() > 0.5 ? "var(--neon-cyan)" : "var(--neon-pink)";

        particle.style.background = color;
        particle.style.boxShadow = `0 0 10px ${color}`;
        particle.style.left = `${x}px`;
        particle.style.top = `${y}px`;
        ui.particles.appendChild(particle);

        const angle = Math.random() * Math.PI * 2;
        const velocity = Math.random() * 180 + 60;
        const gravity = 180;
        const dx = Math.cos(angle) * velocity;
        const dy = Math.sin(angle) * velocity;

        const animation = particle.animate(
          [
            { transform: "translate(0,0) scale(1)", opacity: 1 },
            { transform: `translate(${dx}px, ${dy + gravity}px) scale(0)`, opacity: 0 }
          ],
          {
            duration: 900 + Math.random() * 350,
            easing: "cubic-bezier(0, .9, .57, 1)"
          }
        );

        animation.onfinish = () => particle.remove();
      }
    },

    spawnParticlesAtPawn(opts = {}) {
      const pos = getElementCenterRelativeTo(ui.pawn, ui.particles);
      this.spawnParticles(pos.x, pos.y, opts);
    },

    showMapToast({ x, y, text = "", tone = "default", duration = 2000 } = {}) {
      if (!ui.particles) return;

      const el = document.createElement("div");
      el.className = `map-toast map-toast--${tone}`;
      el.textContent = String(text || "").trim() || "—";
      el.style.left = `${Math.round(x)}px`;
      el.style.top = `${Math.round(y)}px`;

      ui.particles.appendChild(el);

      const anim = el.animate(
        [
          { transform: "translate(-50%, -115%) scale(0.98)", opacity: 0 },
          { transform: "translate(-50%, -130%) scale(1)", opacity: 1, offset: 0.16 },
          { transform: "translate(-50%, -155%) scale(1)", opacity: 1, offset: 0.70 },
          { transform: "translate(-50%, -170%) scale(0.98)", opacity: 0 }
        ],
        {
          duration: Math.max(600, Number(duration) || 2000),
          easing: "cubic-bezier(0.12, 0.9, 0.18, 1)"
        }
      );

      anim.onfinish = () => el.remove();
    },

    showMapToastAtPawn({ text, tone = "default", duration = 2000 } = {}) {
      if (!ui.pawn || !ui.particles) return;
      const pos = getElementCenterRelativeTo(ui.pawn, ui.particles);
      this.showMapToast({
        x: pos.x,
        y: pos.y,
        text,
        tone,
        duration
      });
    },

    wait
  },

  render(options = {}) {
    renderStats(this);
    renderControls(this);
    renderBoard(this, options);
    renderSidebar(this);
    applyUiModes(this);
    updateCameraButton(this);
    this.persist();
  }
};

init().catch(showFatalError);

async function init() {
  app.audio = createAudioService();
  app.modal = createModalController(ui);
  app.covers = createCoverService({ cacheKey: STORAGE_KEYS.coverCache });
  app.cinematics = createCinematicsController(ui);

  app.content = await loadContent();
  app.board = buildBoard(app.content.map);
  app.cellsById = createCellsById(app.board);
  app.zoneBounds = createZoneBoundsMap(app.board, 24);

  ui.board.style.width = `${app.board.width}px`;
  ui.board.style.height = `${app.board.height}px`;

  ui.boardSvg.setAttribute("viewBox", `0 0 ${app.board.width} ${app.board.height}`);
  ui.boardSvg.style.width = `${app.board.width}px`;
  ui.boardSvg.style.height = `${app.board.height}px`;

  ui.boardNodes.style.width = `${app.board.width}px`;
  ui.boardNodes.style.height = `${app.board.height}px`;

  app.camera = createCameraController({
    ui,
    board: app.board,
    getCurrentCell: () => app.getCurrentCell(),
    getLookAheadCell: () => app.getLookAheadCell(),
    getCurrentZoneBounds: () => app.getCurrentZoneBounds()
  });

  app.state = restoreOrCreateSeason();

  bindUi();
  app.camera.recalcFitScale();
  app.camera.setMode("auto");
  app.camera.setZoomMultiplier(1);
  app.addHistory(`Engine ${APP_VERSION} online.`);
  app.addHistory(`Content signature: ${app.content.signature}`);
  app.render({ smoothCamera: false });
}

function restoreOrCreateSeason() {
  const saved = loadJsonState(SEASON_STORAGE_KEY, null);

  if (!saved) {
    return createSeason({
      board: app.board,
      map: app.content.map,
      games: app.content.games,
      contentSignature: app.content.signature
    });
  }

  if (saved.contentSignature && saved.contentSignature !== app.content.signature) {
    const shouldRestore = confirm("Контент изменился. Попробовать восстановить старый сезон поверх новой базы?");
    if (!shouldRestore) {
      return createSeason({
        board: app.board,
        map: app.content.map,
        games: app.content.games,
        contentSignature: app.content.signature
      });
    }
  }

  const restored = repairSeason(saved, {
    board: app.board,
    gamesById: app.content.gamesById,
    contentSignature: app.content.signature
  });

  if (restored) {
    restored.history.push(createHistoryItem("Сезон восстановлен из сохранения."));
    return restored;
  }

  const fresh = createSeason({
    board: app.board,
    map: app.content.map,
    games: app.content.games,
    contentSignature: app.content.signature
  });

  fresh.history.push(createHistoryItem("Старое сохранение было несовместимо. Создан новый сезон."));
  return fresh;
}

function bindUi() {
  ui.btnRoll.addEventListener("click", () => rollDiceAction(app));
  ui.btnComplete.addEventListener("click", () => completeCurrentGame(app));
  ui.btnSkip.addEventListener("click", () => skipCurrentGame(app));
  ui.btnReroll.addEventListener("click", () => rerollCurrentGame(app));

  ui.btnFocus.addEventListener("click", () => {
    const mode = app.camera.cycleMode();
    app.audio.play("click");
    app.addHistory(`CAMERA: ${mode.toUpperCase()}`);
    app.render({ smoothCamera: true });
  });

  ui.btnZoomIn.addEventListener("click", () => {
    app.camera.setZoomMultiplier(app.camera.getZoomMultiplier() + 0.14);
    app.audio.play("click");
    app.render({ smoothCamera: false });
  });

  ui.btnZoomOut.addEventListener("click", () => {
    app.camera.setZoomMultiplier(app.camera.getZoomMultiplier() - 0.14);
    app.audio.play("click");
    app.render({ smoothCamera: false });
  });

  ui.btnZoomReset.addEventListener("click", () => {
    app.camera.setZoomMultiplier(1);
    app.audio.play("click");
    app.render({ smoothCamera: true });
  });

  ui.btnReset.addEventListener("click", () => {
    const confirmed = confirm("Сбросить прогресс текущего сезона?");
    if (!confirmed) return;

    app.state = createSeason({
      board: app.board,
      map: app.content.map,
      games: app.content.games,
      contentSignature: app.content.signature
    });

    app.addHistory("Сезон сброшен вручную.");
    app.render({ smoothCamera: false });
  });

  ui.btnNextSeason.addEventListener("click", () => {
    const confirmed = confirm("Начать новый сезон с новой раскладкой событий?");
    if (!confirmed) return;

    app.state = createSeason({
      board: app.board,
      map: app.content.map,
      games: app.content.games,
      contentSignature: app.content.signature
    });

    app.addHistory("Запущен новый сезон.");
    app.render({ smoothCamera: false });
  });

  ui.btnExportSeason.addEventListener("click", exportSeason);
  ui.btnImportSeason.addEventListener("click", () => ui.seasonImportInput.click());

  ui.seasonImportInput.addEventListener("change", async (event) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;

    try {
      const payload = await readJsonFile(file);
      await importSeason(payload);
    } catch (error) {
      alert(error?.message || "Не удалось импортировать JSON.");
    } finally {
      event.currentTarget.value = "";
    }
  });

  ui.mobileSheetClose.addEventListener("click", () => {
    app.closeMobileSheet();
    app.render({ smoothCamera: false });
  });

  ui.mobileSheetBackdrop.addEventListener("click", () => {
    app.closeMobileSheet();
    app.render({ smoothCamera: false });
  });

  document.addEventListener("pointerdown", () => app.audio.unlock(), { once: true });

  document.addEventListener("keydown", async (event) => {
    if (event.repeat) return;

    if (event.code === HOTKEYS.roll) {
      event.preventDefault();
      await rollDiceAction(app);
      return;
    }

    if (event.code === HOTKEYS.done) {
      event.preventDefault();
      completeCurrentGame(app);
      return;
    }

    if (event.code === HOTKEYS.skip) {
      event.preventDefault();
      skipCurrentGame(app);
      return;
    }

    if (event.code === HOTKEYS.reroll) {
      event.preventDefault();
      rerollCurrentGame(app);
      return;
    }

    if (event.code === HOTKEYS.follow) {
      event.preventDefault();
      app.camera.setMode("follow");
      app.addHistory("CAMERA: FOLLOW");
      app.audio.play("click");
      app.render({ smoothCamera: true });
      return;
    }

    if (event.code === HOTKEYS.overview) {
      event.preventDefault();
      app.camera.setMode("overview");
      app.addHistory("CAMERA: OVERVIEW");
      app.audio.play("click");
      app.render({ smoothCamera: true });
      return;
    }

    if (event.code === HOTKEYS.safeMode) {
      event.preventDefault();
      app.state.uiFlags.safeMode = !app.state.uiFlags.safeMode;
      app.addHistory(`SAFE MODE: ${app.state.uiFlags.safeMode ? "ON" : "OFF"}`);
      app.audio.play("click");
      app.render({ smoothCamera: false });
      return;
    }

    if (event.code === "Equal" || event.code === "NumpadAdd") {
      event.preventDefault();
      app.camera.setZoomMultiplier(app.camera.getZoomMultiplier() + 0.14);
      app.render({ smoothCamera: false });
      return;
    }

    if (event.code === "Minus" || event.code === "NumpadSubtract") {
      event.preventDefault();
      app.camera.setZoomMultiplier(app.camera.getZoomMultiplier() - 0.14);
      app.render({ smoothCamera: false });
      return;
    }

    if (event.code === "Digit0" || event.code === "Numpad0") {
      event.preventDefault();
      app.camera.setZoomMultiplier(1);
      app.render({ smoothCamera: true });
      return;
    }

    if (event.code === "ArrowRight") {
      event.preventDefault();
      selectRelative(1);
      return;
    }

    if (event.code === "ArrowLeft") {
      event.preventDefault();
      selectRelative(-1);
    }
  });

  ui.boardWrap.addEventListener("wheel", (event) => {
    event.preventDefault();

    const direction = Math.sign(event.deltaY);
    const currentZoom = app.camera.getZoomMultiplier();
    const nextZoom = direction > 0 ? currentZoom - 0.08 : currentZoom + 0.08;
    app.camera.setZoomMultiplier(nextZoom);
    app.render({ smoothCamera: false });
  }, { passive: false });

  window.addEventListener("resize", () => {
    if (!window.matchMedia("(max-width: 980px)").matches) {
      app.closeMobileSheet();
    }

    app.camera.recalcFitScale();
    app.render({ smoothCamera: false });
  });
}

function renderStats(context) {
  const currentCell = context.getCurrentCell();
  const zone = context.getZone(currentCell.zone);

  context.ui.statLapki.textContent = context.state.lapki;
  context.ui.statRerolls.textContent = context.state.rerolls;
  context.ui.statShields.textContent = context.state.shields;
  context.ui.statCleared.textContent = context.state.clearedCellIds.length;
  context.ui.statZone.textContent = zone ? zone.name.toUpperCase() : "UNKNOWN";
  context.ui.statZone.style.color = zone?.theme || "#ffffff";
}

function renderControls(context) {
  const currentCell = context.getCurrentCell();
  const type = context.getCellType(currentCell.id);
  const hasTask = (type === "game" || type === "boss") && context.state.unresolved;
  const currentGame = context.getGameForCell(currentCell.id);

  context.ui.btnRoll.disabled = context.state.unresolved || context.state.isBusy || type === "finish" || !!context.state.pendingFork;
  context.ui.btnComplete.disabled = !hasTask || context.state.isBusy;
  context.ui.btnReroll.disabled = !hasTask || context.state.rerolls <= 0 || type === "boss" || context.state.isBusy;

  if (hasTask) {
    const cost = context.getSkipCost(currentGame, type);
    context.ui.btnSkip.disabled = context.state.lapki < cost || context.state.isBusy;
    context.ui.btnSkip.innerHTML = `<i class="ri-skip-forward-line"></i> SKIP (${cost})`;
  } else {
    context.ui.btnSkip.disabled = true;
    context.ui.btnSkip.innerHTML = `<i class="ri-skip-forward-line"></i> SKIP`;
  }
}

function updateCameraButton(context) {
  const zoom = context.camera.getZoomMultiplier().toFixed(2);
  context.ui.btnFocus.title = `Camera: ${context.camera.getModeLabel()}`;
  context.ui.btnZoomReset.title = `Reset Zoom (${zoom}x)`;
}

function applyUiModes(context) {
  const safeMode = !!context.state.uiFlags.safeMode;
  const safeRight = !!(SAFE_AREA_DEFAULTS.enabled && context.state.uiFlags.obsSafeRight !== false);

  document.body.classList.toggle("obs-safe-right", safeRight);
  document.body.style.setProperty("--obs-safe-right", `${safeRight ? SAFE_AREA_DEFAULTS.rightPx : 0}px`);
  document.body.classList.toggle("safe-mode", safeMode);

  context.ui.selectedDescription.style.display = safeMode ? "none" : "";
  context.ui.selectedTags.style.display = safeMode ? "none" : "";
}

function selectRelative(step) {
  const nextId = clamp(app.state.selectedCellId + step, 1, app.board.cells.length);
  app.state.selectedCellId = nextId;
  app.render({ smoothCamera: true });
}

function exportSeason() {
  downloadJsonFile("neon-pawtlet-season.json", {
    appVersion: APP_VERSION,
    mode: "season",
    exportedAt: new Date().toISOString(),
    contentSignature: app.content.signature,
    state: app.state
  });

  app.addHistory("Сезон экспортирован в JSON.");
  app.render({ smoothCamera: false });
}

async function importSeason(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Некорректный JSON импорта.");
  }

  const importedState = payload.state || payload;

  if (payload.contentSignature && payload.contentSignature !== app.content.signature) {
    const accepted = confirm("Сигнатура контента отличается. Продолжить импорт сезона?");
    if (!accepted) return;
  }

  const repaired = repairSeason(importedState, {
    board: app.board,
    gamesById: app.content.gamesById,
    contentSignature: app.content.signature
  });

  if (!repaired) {
    throw new Error("Импортируемый сезон несовместим с текущей картой.");
  }

  app.state = repaired;
  app.addHistory("Сезон импортирован из JSON.");
  app.render({ smoothCamera: false });
}

function getElementCenterRelativeTo(element, relativeToElement) {
  const rect = element.getBoundingClientRect();
  const parentRect = relativeToElement.getBoundingClientRect();

  return {
    x: rect.left + rect.width / 2 - parentRect.left,
    y: rect.top + rect.height / 2 - parentRect.top
  };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function showFatalError(error) {
  document.body.innerHTML = `
    <div style="padding:20px;color:#ff5555;font-family:system-ui,sans-serif">
      <h1>CRITICAL ERROR</h1>
      <pre style="white-space:pre-wrap">${escapeHtml(error?.stack || error?.message || String(error))}</pre>
    </div>
  `;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
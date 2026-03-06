import { scoreGameForZone } from "../data/content.js";
import { getStructuralCellType } from "./board.js";
import { createDefaultUpgradesState, normalizeUpgradesState } from "../director/upgrades.js";

export function createSeason({ board, map, games, contentSignature }) {
  const seed = `S-${Math.floor(Date.now() / 1000)}`;
  const rng = createRng(seed);

  const cellTypesById = assignCellTypes({ board, events: map.events, rng });
  const cellGameBindings = assignGames({ board, games, cellTypesById, rng });

  return {
    stateVersion: 2,
    contentSignature,
    seed,

    currentCellId: 1,
    selectedCellId: 1,

    lapki: 0,
    rerolls: 1,
    shields: 0,

    clearedCellIds: [],
    skippedCellIds: [],
    routeHistory: [1],
    traversedEdges: [],

    history: [createHistoryItem(`Сезон начат. Сид: ${seed}`)],

    currentTaskCellId: null,
    unresolved: false,
    pendingFork: null,
    isBusy: false,

    uiFlags: {
      safeMode: false,
      obsSafeRight: true,
      mobileSheetOpen: false
    },

    director: {
      enteredZoneIds: [1],

      // Director v1 systems
      heat: 0,
      streak: 0,
      lastHeatTierIndex: 0,

      act: {
        keysByZoneId: { "1": 0 },
        keyPurchasesByZoneId: { "1": 0 },
        gateOverrideByZoneId: {},
        actStreakByZoneId: { "1": 0 },
        contractByZoneId: {},
        shopStockByCellId: {}
      },

      upgrades: createDefaultUpgradesState(),

      routeTokens: [],
      pending: {
        rewardBoost: 0,
        forcedFork: null
      }
    },

    cellTypesById,
    cellGameBindings
  };
}

export function repairSeason(raw, { board, gamesById, contentSignature }) {
  if (!raw || typeof raw !== "object") return null;
  if (!raw.cellTypesById || !raw.cellGameBindings) return null;

  const validCellIds = new Set(board.cells.map((cell) => cell.id));

  const repaired = {
    stateVersion: 2,
    contentSignature: raw.contentSignature || contentSignature,
    seed: String(raw.seed || `S-${Math.floor(Date.now() / 1000)}`),

    currentCellId: validCellIds.has(raw.currentCellId) ? raw.currentCellId : 1,
    selectedCellId: validCellIds.has(raw.selectedCellId)
      ? raw.selectedCellId
      : (validCellIds.has(raw.currentCellId) ? raw.currentCellId : 1),

    lapki: toSafeNumber(raw.lapki, 0),
    rerolls: toSafeNumber(raw.rerolls, 1),
    shields: toSafeNumber(raw.shields, 0),

    clearedCellIds: sanitizeCellIdArray(raw.clearedCellIds, validCellIds),
    skippedCellIds: sanitizeCellIdArray(raw.skippedCellIds, validCellIds),
    routeHistory: sanitizeCellIdArray(raw.routeHistory, validCellIds, [1]),
    traversedEdges: sanitizeEdges(raw.traversedEdges, validCellIds),

    history: sanitizeHistory(raw.history),
    currentTaskCellId: validCellIds.has(raw.currentTaskCellId) ? raw.currentTaskCellId : null,
    unresolved: !!raw.unresolved,
    pendingFork: sanitizePendingFork(raw.pendingFork, validCellIds),
    isBusy: false,

    uiFlags: {
      safeMode: !!raw?.uiFlags?.safeMode,
      obsSafeRight: raw?.uiFlags?.obsSafeRight !== false,
      mobileSheetOpen: false
    },

    director: repairDirectorState(raw?.director, board),

    cellTypesById: { ...raw.cellTypesById },
    cellGameBindings: { ...raw.cellGameBindings }
  };

  for (const cell of board.cells) {
    const structural = getStructuralCellType(board, cell);

    if (!repaired.cellTypesById[cell.id]) {
      repaired.cellTypesById[cell.id] = structural;
    }

    if ((repaired.cellTypesById[cell.id] === "game" || repaired.cellTypesById[cell.id] === "boss")) {
      const gameId = repaired.cellGameBindings[cell.id];
      if (!gameId || !gamesById.has(gameId)) {
        repaired.cellGameBindings[cell.id] = findFallbackGameId(gamesById);
      }
    }
  }

  if (!repaired.history.length) {
    repaired.history.push(createHistoryItem("Сезон восстановлен из сохранения."));
  }

  return repaired;
}

function repairDirectorState(rawDirector, board) {
  const zoneIds = board.zones.map((z) => z.id);
  const firstZoneId = zoneIds[0] || 1;

  const enteredZoneIds = Array.isArray(rawDirector?.enteredZoneIds)
    ? rawDirector.enteredZoneIds.filter((zoneId) => Number.isInteger(zoneId))
    : [firstZoneId];

  const heat = Number.isFinite(rawDirector?.heat) ? clamp(rawDirector.heat, 0, 100) : 0;
  const streak = Number.isFinite(rawDirector?.streak) ? Math.max(0, rawDirector.streak) : 0;
  const lastHeatTierIndex = Number.isFinite(rawDirector?.lastHeatTierIndex) ? rawDirector.lastHeatTierIndex : 0;

  const act = rawDirector?.act && typeof rawDirector.act === "object" ? rawDirector.act : {};

  const keysByZoneId = isPlainObject(act.keysByZoneId) ? { ...act.keysByZoneId } : {};
  const keyPurchasesByZoneId = isPlainObject(act.keyPurchasesByZoneId) ? { ...act.keyPurchasesByZoneId } : {};
  const gateOverrideByZoneId = isPlainObject(act.gateOverrideByZoneId) ? { ...act.gateOverrideByZoneId } : {};
  const actStreakByZoneId = isPlainObject(act.actStreakByZoneId) ? { ...act.actStreakByZoneId } : {};
  const contractByZoneId = isPlainObject(act.contractByZoneId) ? { ...act.contractByZoneId } : {};
  const shopStockByCellId = isPlainObject(act.shopStockByCellId) ? { ...act.shopStockByCellId } : {};

  // Ensure keys entries exist for zones
  for (const zid of zoneIds) {
    const k = String(zid);
    if (!Number.isFinite(Number(keysByZoneId[k]))) keysByZoneId[k] = 0;
    if (!Number.isFinite(Number(keyPurchasesByZoneId[k]))) keyPurchasesByZoneId[k] = 0;
    if (!Number.isFinite(Number(actStreakByZoneId[k]))) actStreakByZoneId[k] = 0;
  }

  const upgrades = normalizeUpgradesState(rawDirector?.upgrades || createDefaultUpgradesState());

  const routeTokens = Array.isArray(rawDirector?.routeTokens) ? rawDirector.routeTokens.slice(0, 20) : [];
  const pending = rawDirector?.pending && typeof rawDirector.pending === "object" ? rawDirector.pending : {};

  return {
    enteredZoneIds,
    heat,
    streak,
    lastHeatTierIndex,

    act: {
      keysByZoneId,
      keyPurchasesByZoneId,
      gateOverrideByZoneId,
      actStreakByZoneId,
      contractByZoneId,
      shopStockByCellId
    },

    upgrades,
    routeTokens,
    pending: {
      rewardBoost: Number.isFinite(pending.rewardBoost) ? pending.rewardBoost : 0,
      forcedFork: pending.forcedFork && typeof pending.forcedFork === "object" ? pending.forcedFork : null
    }
  };
}

export function createHistoryItem(text) {
  const date = new Date();
  return {
    text: String(text || ""),
    time: `${date.getHours()}:${date.getMinutes().toString().padStart(2, "0")}`
  };
}

export function assignCellTypes({ board, events, rng }) {
  const types = {};

  for (const cell of board.cells) {
    types[cell.id] = getStructuralCellType(board, cell);
  }

  const protectedIds = new Set(
    board.cells
      .filter((cell) => types[cell.id] !== "game")
      .map((cell) => cell.id)
  );

  const candidatesByZone = new Map(board.zones.map((zone) => [zone.id, []]));
  const forbidden = new Set(["m1", "m2", "m7", "m8", "m12", "m18", "m22", "m26", "m27", "m28", "a1", "b1"]);

  for (const cell of board.cells) {
    if (protectedIds.has(cell.id)) continue;
    if (forbidden.has(cell.localKey)) continue;
    candidatesByZone.get(cell.zone)?.push(cell.id);
  }

  for (const ids of candidatesByZone.values()) {
    shuffleInPlace(ids, rng);
  }

  const zoneLoads = new Map(board.zones.map((zone) => [zone.id, 0]));

  for (const [eventType, count] of Object.entries(events || {})) {
    for (let i = 0; i < count; i += 1) {
      const availableZones = [...candidatesByZone.entries()]
        .filter(([, ids]) => ids.length > 0)
        .sort((a, b) => zoneLoads.get(a[0]) - zoneLoads.get(b[0]));

      if (!availableZones.length) break;

      const minLoad = zoneLoads.get(availableZones[0][0]);
      const bestZones = availableZones.filter(([zoneId]) => zoneLoads.get(zoneId) === minLoad);
      const chosenZone = pickRandom(bestZones, rng)?.[0];

      if (!chosenZone) break;

      const nextCellId = candidatesByZone.get(chosenZone)?.pop();
      if (!nextCellId) continue;

      types[nextCellId] = eventType;
      zoneLoads.set(chosenZone, zoneLoads.get(chosenZone) + 1);
    }
  }

  return types;
}

export function assignGames({ board, games, cellTypesById, rng }) {
  const bindings = {};
  const usedGameIds = new Set();

  const gameCells = board.cells.filter((cell) => {
    const type = cellTypesById[cell.id];
    return type === "game" || type === "boss";
  });

  for (const cell of gameCells) {
    const zone = board.zones.find((zoneItem) => zoneItem.id === cell.zone);
    const type = cellTypesById[cell.id];

    let pool = buildWeightedPool({
      games,
      zone,
      type,
      usedGameIds,
      allowDuplicates: false
    });

    if (!pool.length) {
      pool = buildWeightedPool({
        games,
        zone,
        type,
        usedGameIds,
        allowDuplicates: true
      });
    }

    if (!pool.length) continue;

    const chosen = weightedChoice(pool, rng);
    if (!chosen) continue;

    bindings[cell.id] = chosen.id;
    usedGameIds.add(chosen.id);
  }

  return bindings;
}

export function buildAlternativeGamePool({ games, zone, type, excludeGameId }) {
  return buildWeightedPool({
    games,
    zone,
    type,
    usedGameIds: new Set(excludeGameId ? [excludeGameId] : []),
    allowDuplicates: true
  }).map((item) => item.game);
}

function buildWeightedPool({ games, zone, type, usedGameIds, allowDuplicates }) {
  const pool = [];

  for (const game of games) {
    if (!game?.id) continue;
    if (!allowDuplicates && usedGameIds.has(game.id)) continue;

    const score = scoreGameForZone(game, zone, type);
    if (score <= 0) continue;

    pool.push({
      game,
      score
    });
  }

  return pool;
}

function weightedChoice(pool, rng) {
  if (!pool.length) return null;

  const total = pool.reduce((sum, item) => sum + item.score, 0);
  let cursor = rng() * total;

  for (const item of pool) {
    cursor -= item.score;
    if (cursor <= 0) return item.game;
  }

  return pool[pool.length - 1]?.game || null;
}

function shuffleInPlace(array, rng) {
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
}

function pickRandom(array, rng) {
  if (!array.length) return null;
  return array[Math.floor(rng() * array.length)];
}

function createRng(seed) {
  let h = 0xdeadbeef;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 2654435761);
  }

  return function next() {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function sanitizeCellIdArray(input, validCellIds, fallback = []) {
  if (!Array.isArray(input)) return [...fallback];
  return input.filter((value) => validCellIds.has(value));
}

function sanitizeEdges(input, validCellIds) {
  if (!Array.isArray(input)) return [];
  return input.filter((entry) => {
    return Array.isArray(entry)
      && entry.length === 2
      && validCellIds.has(entry[0])
      && validCellIds.has(entry[1]);
  });
}

function sanitizeHistory(input) {
  if (!Array.isArray(input)) return [];
  return input
    .filter((item) => item && typeof item.text === "string")
    .map((item) => ({
      text: item.text,
      time: typeof item.time === "string" ? item.time : "--:--"
    }));
}

function sanitizePendingFork(input, validCellIds) {
  if (!input || typeof input !== "object") return null;
  if (!validCellIds.has(input.fromCellId)) return null;
  if (!Array.isArray(input.options) || !input.options.every((id) => validCellIds.has(id))) return null;

  return {
    fromCellId: input.fromCellId,
    options: [...input.options]
  };
}

function findFallbackGameId(gamesById) {
  return [...gamesById.keys()][0] || null;
}

function toSafeNumber(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
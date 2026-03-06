import { ZONE_DISPLAY_PRESETS } from "../config.js";

export async function loadContent({
  mapPath = "./src/data/map.json",
  gamesPath = "./src/data/games.json"
} = {}) {
  const [rawMap, rawGames] = await Promise.all([
    loadJson(mapPath),
    loadJson(gamesPath)
  ]);

  const map = normalizeMap(rawMap);
  const games = normalizeGames(rawGames?.games || []);
  const gamesById = new Map(games.map((game) => [game.id, game]));

  return {
    map,
    games,
    gamesById,
    versions: {
      map: map.version ?? 1,
      games: Number(rawGames?.version ?? 1)
    },
    signature: createContentSignature(map, games, rawGames?.version ?? 1)
  };
}

export async function loadJson(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Не удалось загрузить ${path}`);
  }
  return response.json();
}

export function normalizeMap(rawMap = {}) {
  const zones = Array.isArray(rawMap.zones) ? [...rawMap.zones] : [];

  return {
    mapName: String(rawMap.mapName || "Neon Pawtlet"),
    version: Number(rawMap.version ?? 1),
    board: {
      width: Number(rawMap?.board?.width ?? 1280),
      height: Number(rawMap?.board?.height ?? 980)
    },
    cellsTotal: Number(rawMap.cellsTotal ?? 0),
    cellsPerZone: Number(rawMap.cellsPerZone ?? 36),
    events: { ...(rawMap.events || {}) },
    zones: zones
      .sort((a, b) => Number(a.id) - Number(b.id))
      .map((zone) => normalizeZone(zone))
  };
}

export function normalizeZone(rawZone = {}) {
  const preset = ZONE_DISPLAY_PRESETS[Number(rawZone.id)] || ZONE_DISPLAY_PRESETS[1];

  return {
    id: Number(rawZone.id ?? 1),
    name: String(rawZone.name || `Zone ${rawZone.id ?? 1}`),
    theme: String(rawZone.theme || "#00f3ff"),
    origin: {
      x: Number(rawZone?.origin?.x ?? 0),
      y: Number(rawZone?.origin?.y ?? 0)
    },
    preferred: Array.isArray(rawZone.preferred) ? rawZone.preferred.map(String) : [],
    display: {
      nodeShape: rawZone?.display?.nodeShape || preset.nodeShape,
      lineProfile: rawZone?.display?.lineProfile || preset.lineProfile,
      banner: rawZone?.display?.banner || preset.banner,
      danger: rawZone?.display?.danger || preset.danger,
      fx: rawZone?.display?.fx || preset.fx
    }
  };
}

export function normalizeGames(rawGames = []) {
  return rawGames
    .map((game, index) => normalizeGame(game, index))
    .filter(isPlayableGame);
}

export function normalizeGame(rawGame = {}, index = 0) {
  const tags = Array.isArray(rawGame.tags) ? rawGame.tags.filter(Boolean).map(String) : [];
  const aliases = Array.isArray(rawGame.aliases) ? rawGame.aliases.filter(Boolean).map(String) : [];

  return {
    id: String(rawGame.id || `game-${index + 1}`),
    title: String(rawGame.title || `Untitled ${index + 1}`),
    hoursMin: Number.isFinite(rawGame.hoursMin) ? rawGame.hoursMin : 0,
    hoursMax: Number.isFinite(rawGame.hoursMax) ? rawGame.hoursMax : 0,
    hoursLabel: String(rawGame.hoursLabel || "—"),
    description: String(rawGame.description || "—"),
    genre: String(rawGame.genre || "unknown"),
    difficulty: String(rawGame.difficulty || "mid"),
    tags,
    cover: String(rawGame.cover || ""),
    enabled: rawGame.enabled !== false,
    weight: Number.isFinite(rawGame.weight) ? Math.max(0, rawGame.weight) : 1,
    steamAppId: rawGame.steamAppId ?? null,
    sgdbGameId: rawGame.sgdbGameId ?? null,
    coverOverride: String(rawGame.coverOverride || ""),
    series: String(rawGame.series || ""),
    mood: String(rawGame.mood || ""),
    streamNote: String(rawGame.streamNote || ""),
    aliases,
    zoneBias: isPlainObject(rawGame.zoneBias) ? { ...rawGame.zoneBias } : {}
  };
}

export function isPlayableGame(game) {
  if (!game || !game.id) return false;
  if (!game.enabled) return false;
  if (game.weight <= 0) return false;
  if (Array.isArray(game.tags) && game.tags.includes("remove")) return false;
  return true;
}

export function createContentSignature(map, games, gamesVersion = 1) {
  const compact = JSON.stringify({
    mapVersion: map.version,
    gamesVersion: Number(gamesVersion ?? 1),
    zones: map.zones.map((zone) => ({
      id: zone.id,
      name: zone.name,
      preferred: zone.preferred
    })),
    games: games.map((game) => ({
      id: game.id,
      title: game.title,
      genre: game.genre,
      weight: game.weight,
      enabled: game.enabled,
      cover: game.cover,
      coverOverride: game.coverOverride
    }))
  });

  return `content-${hashString(compact)}`;
}

export function scoreGameForZone(game, zone, type = "game") {
  let score = Math.max(1, Number(game.weight || 1));
  const preferred = new Set(zone?.preferred || []);

  if (preferred.has(game.genre)) score += 5;

  for (const tag of game.tags || []) {
    if (preferred.has(tag)) score += 2;
  }

  const zoneBiasValue = Number(game?.zoneBias?.[zone?.id] ?? 0);
  if (Number.isFinite(zoneBiasValue)) score += zoneBiasValue;

  if (type === "boss" && game.tags?.includes("bossCandidate")) {
    score += 10;
  }

  if (type === "boss" && game.hoursMax >= 20) {
    score += 4;
  }

  return score;
}

export function getLocalCoverUrl(game) {
  if (!game?.cover) return "";
  return `./src/data/${game.cover}`;
}

function hashString(input) {
  let hash = 2166136261;

  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(16);
}

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
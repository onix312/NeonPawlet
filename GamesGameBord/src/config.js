export const APP_VERSION = "4.1.0-stream-director";

export const STORAGE_KEYS = {
  previewState: "neon-pawtlet-preview-state-v4",
  coverCache: "neon-pawtlet-cover-cache-v2"
};

export const ICONS = {
  start: "ri-flag-2-fill",
  finish: "ri-trophy-fill",
  game: "ri-gamepad-line",
  boss: "ri-skull-2-fill",
  shop: "ri-store-3-fill",
  trap: "ri-alert-fill",
  safe: "ri-shield-check-fill",
  reroll: "ri-refresh-line",
  back: "ri-rewind-fill",
  forward: "ri-speed-fill",
  chat_vote: "ri-chat-poll-fill",
  boss_gate: "ri-door-lock-fill",
  random: "ri-question-mark"
};

export const EVENT_META = {
  start: { label: "START", description: "Точка входа в систему." },
  finish: { label: "FINISH", description: "Финальная цель сезона." },
  game: { label: "GAME", description: "Игровая сессия." },
  boss: { label: "BOSS", description: "БОСС. Реролл запрещен. Скип дорогой." },
  shop: { label: "SHOP", description: "Магазин улучшений." },
  trap: { label: "TRAP", description: "Опасность! Потеря ресурсов." },
  safe: { label: "SAFE", description: "Безопасная зона. Бонус." },
  reroll: { label: "REROLL", description: "+1 модуль смены игры." },
  back: { label: "BACK", description: "Сбой навигации. Откат назад." },
  forward: { label: "FORWARD", description: "Ускорение маршрута." },
  chat_vote: { label: "CHAT VOTE", description: "Событие на выбор чата." },
  boss_gate: { label: "GATE", description: "Врата к боссу." },
  random: { label: "RND", description: "Нестабильный сигнал." }
};

export const HOTKEYS = {
  roll: "Space",
  done: "Enter",
  skip: "KeyS",
  reroll: "KeyR",
  follow: "KeyF",
  overview: "KeyO",
  safeMode: "KeyM"
};

export const SAFE_AREA_DEFAULTS = {
  enabled: true,
  rightPx: 140
};

export const ZONE_DISPLAY_PRESETS = {
  1: {
    nodeShape: "hex",
    lineProfile: "clean",
    banner: "ENTRY",
    danger: "LOW",
    fx: "clean"
  },
  2: {
    nodeShape: "ticket",
    lineProfile: "archive",
    banner: "ARCHIVE",
    danger: "MID",
    fx: "signal"
  },
  3: {
    nodeShape: "shard",
    lineProfile: "abyss",
    banner: "ABYSS",
    danger: "HIGH",
    fx: "void"
  },
  4: {
    nodeShape: "spike",
    lineProfile: "gauntlet",
    banner: "GAUNTLET",
    danger: "HIGH",
    fx: "impact"
  },
  5: {
    nodeShape: "glitch",
    lineProfile: "glitch",
    banner: "MIND",
    danger: "CHAOS",
    fx: "glitch"
  },
  6: {
    nodeShape: "core",
    lineProfile: "core",
    banner: "BLACK CORE",
    danger: "MAX",
    fx: "core"
  }
};
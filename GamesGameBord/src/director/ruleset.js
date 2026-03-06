// File: src/director/ruleset.js
export const DIRECTOR_RULESET = {
  heat: {
    min: 0,
    max: 100,

    deltas: {
      roll: 8,
      done: 4,
      skip: 14,
      safe: -18,
      shopBuy: -6,
      trap: 10,
      random: 6,
      back: 6,
      forward: 6,
      chatVote: 4
    },

    tiers: [
      { id: "NORMAL", at: 0, tone: "default" },
      { id: "TAX", at: 25, tone: "route" },
      { id: "DAMAGE", at: 50, tone: "danger" },
      { id: "INSTABILITY", at: 75, tone: "danger" },
      { id: "BLACKOUT", at: 90, tone: "boss" }
    ]
  },

  streak: {
    resetOn: new Set(["skip", "trap", "back"]),
    milestones: [
      { at: 3, reward: { lapki: 1 }, label: "+1 LAPKI" },
      { at: 5, reward: { key: 1 }, label: "+1 KEY" },
      { at: 7, reward: { reroll: 1 }, label: "+1 REROLL" }
    ],
    // extra heat when snowballing (hardcore feel)
    extraHeatFromStreakAt: 3,
    extraHeatPerDone: 2
  },

  keys: {
    required: 3,
    purchaseLimitPerAct: 1,
    purchase: {
      baseCostLapki: 8,
      actStepCostLapki: 2,
      heatSpike: 15
    }
  },

  bossGate: {
    // when keys insufficient: allow override (pay) OR rollback.
    override: {
      lapkiCost: 6,
      heatSpike: 18
    },
    rollbackSteps: -2
  },

  shop: {
    stockSize: 3,
    refreshCostLapki: 3
  },

  chatVote: {
    durationSec: 25
  },

  upgrades: {
    slotsDefault: 4,
    catalog: [
      {
        id: "chip_skip_coupon",
        name: "SKIP COUPON",
        desc: "1 раз за ACT: SKIP дешевле на -2 🐾.",
        costLapki: 6,
        rarity: "rare"
      },
      {
        id: "chip_heat_sink",
        name: "HEAT SINK",
        desc: "SAFE снижает heat дополнительно на -10.",
        costLapki: 7,
        rarity: "common"
      },
      {
        id: "chip_shield_battery",
        name: "SHIELD BATTERY",
        desc: "+1 к max shields (кап).",
        costLapki: 8,
        rarity: "rare"
      },
      {
        id: "chip_contract_insurance",
        name: "CONTRACT INSURANCE",
        desc: "Первый FAIL контракта в сезоне: штраф 50% (один раз).",
        costLapki: 10,
        rarity: "legendary"
      },
      {
        id: "chip_overclock_reroll",
        name: "OVERCLOCK REROLL",
        desc: "Реролл мощнее: при REROLL heat +6, но DONE даёт +1 🐾 (пока активен).",
        costLapki: 9,
        rarity: "rare"
      }
    ]
  },

  contracts: {
    // Templates picked per ACT, but we always draft 2 and operator chooses 1.
    templates: [
      {
        id: "c_clear4_noSkip",
        title: "CLEAR 4 · NO SKIP",
        desc: "Пройди 4 цели в ACT. Нельзя SKIP.",
        clause: { type: "no_skip" },
        goal: { type: "clear_targets", target: 4 },
        reward: { lapki: 2, key: 1 },
        penalty: { heat: 20, lapki: -2 }
      },
      {
        id: "c_clear3_noReroll",
        title: "CLEAR 3 · NO REROLL",
        desc: "Пройди 3 цели в ACT. Нельзя REROLL.",
        clause: { type: "no_reroll" },
        goal: { type: "clear_targets", target: 3 },
        reward: { reroll: 1, lapki: 1 },
        penalty: { heat: 18, reroll: -1 }
      },
      {
        id: "c_streak3_noSkip",
        title: "STREAK 3 · NO SKIP",
        desc: "Сделай 3 DONE подряд в ACT. Нельзя SKIP.",
        clause: { type: "no_skip" },
        goal: { type: "act_streak", target: 3 },
        reward: { lapki: 3 },
        penalty: { heat: 22, lapki: -3 }
      },
      {
        id: "c_clear5_takeRisk",
        title: "CLEAR 5 · TAKE RISK",
        desc: "Пройди 5 целей в ACT. Минимум 1 TRAP/Random должен случиться (хаос).",
        clause: { type: "require_chaos" },
        goal: { type: "clear_targets", target: 5 },
        reward: { lapki: 4, key: 1 },
        penalty: { heat: 15, shields: -1 }
      },
      {
        id: "c_noShieldLoss_clear3",
        title: "NO SHIELD LOSS",
        desc: "Пройди 3 цели в ACT, не теряя shields.",
        clause: { type: "no_shield_loss" },
        goal: { type: "clear_targets", target: 3 },
        reward: { shields: 1, lapki: 1 },
        penalty: { heat: 20, shields: -1 }
      }
    ]
  }
};

export function clampHeat(value) {
  return clamp(value, DIRECTOR_RULESET.heat.min, DIRECTOR_RULESET.heat.max);
}

export function getHeatTier(heatValue) {
  const heat = clampHeat(heatValue);
  const tiers = DIRECTOR_RULESET.heat.tiers;

  let tierIndex = 0;
  for (let i = 0; i < tiers.length; i += 1) {
    if (heat >= tiers[i].at) tierIndex = i;
  }

  const tier = tiers[tierIndex] || tiers[0];
  return { index: tierIndex, ...tier };
}

export function getKeyShopCost({ zoneId, heat }) {
  const base = DIRECTOR_RULESET.keys.purchase.baseCostLapki;
  const actStep = DIRECTOR_RULESET.keys.purchase.actStepCostLapki;
  const actIndex = Math.max(1, Number(zoneId) || 1);

  // heat tax: 0..6
  const heatTax = Math.floor(clampHeat(heat) / 18);

  return Math.max(1, base + (actIndex - 1) * actStep + heatTax);
}

export function createRng(seed) {
  let h = 0xdeadbeef;
  const s = String(seed ?? "");
  for (let i = 0; i < s.length; i += 1) {
    h = Math.imul(h ^ s.charCodeAt(i), 2654435761);
  }

  return function rng() {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function pickRandom(array, rng) {
  if (!array?.length) return null;
  const r = typeof rng === "function" ? rng() : Math.random();
  return array[Math.floor(r * array.length)] ?? null;
}

export function shuffleInPlace(array, rng) {
  const random = typeof rng === "function" ? rng : Math.random;
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
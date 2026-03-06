// File: src/director/upgrades.js
import { DIRECTOR_RULESET } from "./ruleset.js";

export function createDefaultUpgradesState() {
  return {
    slots: DIRECTOR_RULESET.upgrades.slotsDefault,
    owned: [],
    active: [],

    // one-time / per-act usage trackers
    perAct: {
      skipCouponUsedByZoneId: {}
    },

    // one-time season effects
    seasonFlags: {
      contractInsuranceUsed: false
    }
  };
}

export function normalizeUpgradesState(raw) {
  const base = createDefaultUpgradesState();

  if (!raw || typeof raw !== "object") return base;

  const slots = Number.isFinite(raw.slots) ? Math.max(1, Math.min(6, raw.slots)) : base.slots;
  const owned = Array.isArray(raw.owned) ? raw.owned.filter(Boolean).map(String) : base.owned;
  const active = Array.isArray(raw.active) ? raw.active.filter(Boolean).map(String) : base.active;

  const perAct = raw.perAct && typeof raw.perAct === "object" ? raw.perAct : {};
  const seasonFlags = raw.seasonFlags && typeof raw.seasonFlags === "object" ? raw.seasonFlags : {};

  return {
    slots,
    owned,
    active,
    perAct: {
      skipCouponUsedByZoneId: isPlainObject(perAct.skipCouponUsedByZoneId) ? { ...perAct.skipCouponUsedByZoneId } : {}
    },
    seasonFlags: {
      contractInsuranceUsed: !!seasonFlags.contractInsuranceUsed
    }
  };
}

export function getUpgradeCatalog() {
  return DIRECTOR_RULESET.upgrades.catalog.slice();
}

export function getUpgradeById(id) {
  return DIRECTOR_RULESET.upgrades.catalog.find((item) => item.id === id) || null;
}

export function isOwned(upgradesState, id) {
  return !!upgradesState?.owned?.includes(id);
}

export function isActive(upgradesState, id) {
  return !!upgradesState?.active?.includes(id);
}

export function countActive(upgradesState) {
  return Array.isArray(upgradesState?.active) ? upgradesState.active.length : 0;
}

export function canActivateMore(upgradesState) {
  return countActive(upgradesState) < (upgradesState?.slots ?? DIRECTOR_RULESET.upgrades.slotsDefault);
}

export function addOwned(upgradesState, id) {
  if (!upgradesState || !id) return false;
  if (!Array.isArray(upgradesState.owned)) upgradesState.owned = [];
  if (upgradesState.owned.includes(id)) return false;
  upgradesState.owned.push(id);
  return true;
}

export function setActive(upgradesState, id, enabled) {
  if (!upgradesState || !id) return false;
  if (!Array.isArray(upgradesState.active)) upgradesState.active = [];

  const has = upgradesState.active.includes(id);

  if (enabled) {
    if (has) return false;
    if (!canActivateMore(upgradesState)) return false;
    upgradesState.active.push(id);
    return true;
  }

  if (!has) return false;
  upgradesState.active = upgradesState.active.filter((entry) => entry !== id);
  return true;
}

export function resetPerActUsage(upgradesState, zoneId) {
  if (!upgradesState?.perAct) upgradesState.perAct = {};
  if (!isPlainObject(upgradesState.perAct.skipCouponUsedByZoneId)) {
    upgradesState.perAct.skipCouponUsedByZoneId = {};
  }
  upgradesState.perAct.skipCouponUsedByZoneId[String(zoneId)] = false;
}

export function tryUseSkipCoupon(upgradesState, zoneId) {
  if (!upgradesState) return false;
  if (!isActive(upgradesState, "chip_skip_coupon")) return false;

  if (!upgradesState.perAct || !isPlainObject(upgradesState.perAct.skipCouponUsedByZoneId)) {
    upgradesState.perAct = upgradesState.perAct || {};
    upgradesState.perAct.skipCouponUsedByZoneId = upgradesState.perAct.skipCouponUsedByZoneId || {};
  }

  const key = String(zoneId);
  if (upgradesState.perAct.skipCouponUsedByZoneId[key]) return false;

  upgradesState.perAct.skipCouponUsedByZoneId[key] = true;
  return true;
}

export function getMaxShields(upgradesState) {
  let max = 99; // default uncapped behavior
  if (isActive(upgradesState, "chip_shield_battery")) {
    // introduce a meaningful cap
    max = 2;
  } else {
    // mild cap for sanity
    max = 1;
  }
  return max;
}

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
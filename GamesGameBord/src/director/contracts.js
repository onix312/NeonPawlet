// File: src/director/contracts.js
import { DIRECTOR_RULESET, createRng, pickRandom, shuffleInPlace } from "./ruleset.js";

export function createContractDraft({ seasonSeed, zoneId, heat = 0 } = {}) {
  const zid = Number(zoneId) || 1;
  const rng = createRng(`${String(seasonSeed || "S")}|contractDraft|z:${zid}|h:${Math.floor(heat)}`);

  const pool = DIRECTOR_RULESET.contracts.templates.map((t) => ({ ...t }));

  // light bias: later acts slightly harder by shuffling but we keep readable.
  shuffleInPlace(pool, rng);

  const a = pickRandom(pool, rng) || pool[0];
  const remaining = pool.filter((t) => t.id !== a?.id);
  const b = pickRandom(remaining, rng) || remaining[0] || a;

  return [materializeContract(a, zid), materializeContract(b, zid)];
}

export function materializeContract(template, zoneId) {
  const now = Date.now();
  return {
    id: `${template.id}|z${Number(zoneId)}|t${now.toString(36)}`,
    templateId: template.id,
    zoneId: Number(zoneId) || 1,
    title: template.title,
    desc: template.desc,
    clause: { ...(template.clause || {}) },
    goal: { ...(template.goal || {}) },
    reward: { ...(template.reward || {}) },
    penalty: { ...(template.penalty || {}) },

    status: "active", // active|complete|failed
    progress: 0,

    // extra tracking for some clauses
    flags: {
      chaosSeen: false,
      shieldLossSeen: false
    }
  };
}

export function applyContractEvent(contract, event) {
  if (!contract || contract.status !== "active") {
    return { changed: false };
  }

  // event = { type, ... }
  const type = String(event?.type || "");

  // Track chaos
  if (type === "trap" || type === "random") {
    contract.flags.chaosSeen = true;
  }

  // Track shield loss
  if (type === "shield_loss") {
    contract.flags.shieldLossSeen = true;
  }

  // Clause violations -> instant fail (user choice A)
  const clause = contract.clause?.type;

  if (clause === "no_skip" && type === "skip") {
    contract.status = "failed";
    return { changed: true, outcome: "failed", reason: "NO SKIP violated" };
  }

  if (clause === "no_reroll" && type === "reroll") {
    contract.status = "failed";
    return { changed: true, outcome: "failed", reason: "NO REROLL violated" };
  }

  if (clause === "no_shield_loss" && type === "shield_loss") {
    contract.status = "failed";
    return { changed: true, outcome: "failed", reason: "NO SHIELD LOSS violated" };
  }

  // Goal progress
  const goal = contract.goal?.type;

  if (goal === "clear_targets" && type === "done") {
    contract.progress += 1;
  }

  if (goal === "act_streak" && type === "act_streak") {
    // event.value = current act streak
    contract.progress = Math.max(contract.progress, Number(event?.value || 0));
  }

  // Goal completion check
  const target = Number(contract.goal?.target || 0);

  if (goal === "clear_targets" && contract.progress >= target) {
    // if clause requires chaos and it wasn't seen -> fail on completion moment
    if (contract.clause?.type === "require_chaos" && !contract.flags.chaosSeen) {
      contract.status = "failed";
      return { changed: true, outcome: "failed", reason: "CHAOS requirement not met" };
    }

    contract.status = "complete";
    return { changed: true, outcome: "complete" };
  }

  if (goal === "act_streak" && contract.progress >= target) {
    contract.status = "complete";
    return { changed: true, outcome: "complete" };
  }

  return { changed: true, outcome: "progress" };
}
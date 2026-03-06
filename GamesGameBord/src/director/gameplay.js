// File: src/director/gameplay.js
import { DIRECTOR_RULESET, clampHeat, getHeatTier, getKeyShopCost, createRng, pickRandom, shuffleInPlace } from "./ruleset.js";
import { createContractDraft, applyContractEvent } from "./contracts.js";
import { createDefaultUpgradesState, normalizeUpgradesState, getUpgradeCatalog, getUpgradeById, addOwned, setActive, canActivateMore, isActive, tryUseSkipCoupon, resetPerActUsage, getMaxShields } from "./upgrades.js";

export function createGameplayDirector(app) {
  if (!app) throw new Error("createGameplayDirector: app is required");

  function ensureDirectorState() {
    if (!app.state.director || typeof app.state.director !== "object") {
      app.state.director = {};
    }

    const d = app.state.director;

    d.enteredZoneIds = Array.isArray(d.enteredZoneIds) ? d.enteredZoneIds : [1];
    d.heat = Number.isFinite(d.heat) ? clampHeat(d.heat) : 0;
    d.streak = Number.isFinite(d.streak) ? Math.max(0, d.streak) : 0;

    if (!d.act || typeof d.act !== "object") d.act = {};

    d.act.keysByZoneId = isPlainObject(d.act.keysByZoneId) ? d.act.keysByZoneId : {};
    d.act.keyPurchasesByZoneId = isPlainObject(d.act.keyPurchasesByZoneId) ? d.act.keyPurchasesByZoneId : {};
    d.act.gateOverrideByZoneId = isPlainObject(d.act.gateOverrideByZoneId) ? d.act.gateOverrideByZoneId : {};
    d.act.actStreakByZoneId = isPlainObject(d.act.actStreakByZoneId) ? d.act.actStreakByZoneId : {};
    d.act.contractByZoneId = isPlainObject(d.act.contractByZoneId) ? d.act.contractByZoneId : {};
    d.act.shopStockByCellId = isPlainObject(d.act.shopStockByCellId) ? d.act.shopStockByCellId : {};

    d.lastHeatTierIndex = Number.isFinite(d.lastHeatTierIndex) ? d.lastHeatTierIndex : getHeatTier(d.heat).index;

    d.upgrades = normalizeUpgradesState(d.upgrades || createDefaultUpgradesState());

    d.routeTokens = Array.isArray(d.routeTokens) ? d.routeTokens : [];
    d.pending = isPlainObject(d.pending) ? d.pending : {};
    d.pending.rewardBoost = Number.isFinite(d.pending.rewardBoost) ? d.pending.rewardBoost : 0;
    d.pending.forcedFork = d.pending.forcedFork && typeof d.pending.forcedFork === "object" ? d.pending.forcedFork : null;
  }

  function getHeat() {
    ensureDirectorState();
    return app.state.director.heat;
  }

  function addHeat(delta, reason = "") {
    ensureDirectorState();
    const d = app.state.director;

    const before = d.heat;
    d.heat = clampHeat(before + (Number(delta) || 0));

    const nextTier = getHeatTier(d.heat);
    const prevTierIndex = Number(d.lastHeatTierIndex || 0);

    if (nextTier.index !== prevTierIndex) {
      d.lastHeatTierIndex = nextTier.index;
      announceHeatTier(nextTier, before);
    }

    if (reason) {
      // optional: keep it compact
      app.addHistory(`HEAT ${before}→${d.heat} (${reason})`);
    }

    return d.heat;
  }

  function announceHeatTier(tier, beforeHeat) {
    const label = tier.id;

    let subtitle = "";
    if (label === "TAX") subtitle = "Skip cost +1. Система требует плату.";
    if (label === "DAMAGE") subtitle = "Traps сильнее. Риск растёт.";
    if (label === "INSTABILITY") subtitle = "Reroll нестабилен. Возможен burn.";
    if (label === "BLACKOUT") subtitle = "Blackout: preview ухудшен. Система в ярости.";

    app.audio.play(label === "BLACKOUT" ? "boss" : "event");
    app.cinematics.show({
      kicker: "SYSTEM HEAT",
      title: `${label}`,
      subtitle: subtitle || `HEAT: ${beforeHeat} → ${getHeat()}`,
      tone: tier.tone || "route",
      duration: 2400
    });
  }

  function getHeatLaws() {
    const tier = getHeatTier(getHeat()).id;
    return {
      taxSkip: tier === "TAX" || tier === "DAMAGE" || tier === "INSTABILITY" || tier === "BLACKOUT",
      damageMode: tier === "DAMAGE" || tier === "INSTABILITY" || tier === "BLACKOUT",
      instability: tier === "INSTABILITY" || tier === "BLACKOUT",
      blackout: tier === "BLACKOUT"
    };
  }

  function getKeys(zoneId) {
    ensureDirectorState();
    return Number(app.state.director.act.keysByZoneId[String(zoneId)] || 0);
  }

  function addKeys(zoneId, amount) {
    ensureDirectorState();
    const key = String(zoneId);
    const next = Math.max(0, getKeys(zoneId) + (Number(amount) || 0));
    app.state.director.act.keysByZoneId[key] = next;
    return next;
  }

  function getKeyPurchases(zoneId) {
    ensureDirectorState();
    return Number(app.state.director.act.keyPurchasesByZoneId[String(zoneId)] || 0);
  }

  function addKeyPurchase(zoneId, amount = 1) {
    ensureDirectorState();
    const key = String(zoneId);
    const next = Math.max(0, getKeyPurchases(zoneId) + (Number(amount) || 0));
    app.state.director.act.keyPurchasesByZoneId[key] = next;
    return next;
  }

  function canBuyKey(zoneId) {
    const purchases = getKeyPurchases(zoneId);
    return purchases < DIRECTOR_RULESET.keys.purchaseLimitPerAct;
  }

  function canPassBossGate(zoneId) {
    ensureDirectorState();
    const d = app.state.director;
    const zid = String(zoneId);

    if (d.act.gateOverrideByZoneId[zid]) return true;
    return getKeys(zoneId) >= DIRECTOR_RULESET.keys.required;
  }

  function consumeGateOverride(zoneId) {
    ensureDirectorState();
    const zid = String(zoneId);
    app.state.director.act.gateOverrideByZoneId[zid] = false;
  }

  function getSkipCost({ game, type, baseCost }) {
    ensureDirectorState();

    let cost = Number(baseCost) || 0;

    const laws = getHeatLaws();
    if (laws.taxSkip) cost += 1;

    // skip coupon: attempt to apply (consumes usage)
    const zoneId = app.getCurrentCell()?.zone ?? 1;
    if (tryUseSkipCoupon(app.state.director.upgrades, zoneId)) {
      cost = Math.max(0, cost - 2);
      app.addHistory(`UPGRADE: SKIP COUPON used (zone ${zoneId})`);
      app.audio.play("click");
    }

    // mild scaling for very long games (keep your original logic relevant)
    const hoursMax = game?.hoursMax ?? 0;
    if (hoursMax >= 30) cost += 1;

    return Math.max(0, cost);
  }

  function getRewardBonus() {
    ensureDirectorState();
    const d = app.state.director;

    let bonus = 0;

    // pending boost from chat token "curse roll"
    bonus += Number(d.pending.rewardBoost || 0);

    // overclock chip adds +1 lapki on DONE (hardcore payoff)
    if (isActive(d.upgrades, "chip_overclock_reroll")) {
      bonus += 1;
    }

    return bonus;
  }

  function consumeRewardBoost() {
    ensureDirectorState();
    const d = app.state.director;
    d.pending.rewardBoost = 0;
  }

  function getMaxShieldsCap() {
    ensureDirectorState();
    return getMaxShields(app.state.director.upgrades);
  }

  function clampShields() {
    const cap = getMaxShieldsCap();
    app.state.shields = Math.max(0, Math.min(app.state.shields, cap));
  }

  async function ensureActInitialized(zoneId, { silent = false } = {}) {
    ensureDirectorState();
    const d = app.state.director;
    const zid = String(zoneId);

    // reset per-act upgrade usage when act begins
    resetPerActUsage(d.upgrades, zoneId);

    // contract already exists?
    if (d.act.contractByZoneId[zid]) return;

    if (silent) {
      // choose first draft silently (not recommended, but safe for restore)
      const draft = createContractDraft({ seasonSeed: app.state.seed, zoneId, heat: getHeat() });
      d.act.contractByZoneId[zid] = draft[0];
      return;
    }

    const draft = createContractDraft({ seasonSeed: app.state.seed, zoneId, heat: getHeat() });
    const zone = app.getZone(zoneId);

    const body = `
      <div style="display:flex; flex-direction:column; gap:10px">
        <div style="font-family:var(--font-head); font-weight:900; letter-spacing:2px; color:rgba(0,243,255,0.85)">
          ACT ${zoneId} CONTRACT DRAFT
        </div>
        <div style="font-size:13px; color:rgba(148,163,184,0.95)">
          ${escapeHtml(zone?.name?.toUpperCase() || "UNKNOWN ZONE")} · HEAT ${getHeat()}
        </div>
        <div style="font-size:14px; line-height:1.45; color:rgba(238,242,246,0.92)">
          Выберите один контракт на акт. FAIL происходит мгновенно при нарушении условия.
        </div>
      </div>
    `;

    const actions = draft.map((c, idx) => ({
      label: `${idx === 0 ? "A" : "B"} · ${c.title}`,
      value: idx,
      className: "btn btn--primary",
      html: `
        <div style="display:flex; flex-direction:column; gap:4px; text-align:left">
          <div style="font-family:var(--font-head); font-weight:900">${escapeHtml(c.title)}</div>
          <div style="font-size:13px; opacity:0.9">${escapeHtml(c.desc)}</div>
          <div style="font-size:12px; opacity:0.8">
            Reward: ${formatDelta(c.reward)} · Fail: ${formatDelta(c.penalty)}
          </div>
        </div>
      `
    }));

    const selectedIndex = await app.modal.choose(`ACT ${zoneId} CONTRACT`, body, actions, {
      locked: true,
      closeOnBackdrop: false,
      closeOnEscape: false
    });

    const chosen = draft[Number(selectedIndex) || 0] || draft[0];
    d.act.contractByZoneId[zid] = chosen;

    // init act streak
    d.act.actStreakByZoneId[zid] = 0;

    app.addHistory(`CONTRACT ACT ${zoneId}: ${chosen.title}`);
    app.audio.play("event");
    app.cinematics.show({
      kicker: `ACT ${zoneId}`,
      title: "CONTRACT LOCKED",
      subtitle: chosen.title,
      tone: "route",
      duration: 2400
    });
  }

  function getActiveContract(zoneId) {
    ensureDirectorState();
    return app.state.director.act.contractByZoneId[String(zoneId)] || null;
  }

  function applyContractHook(zoneId, hook) {
    const contract = getActiveContract(zoneId);
    if (!contract) return null;

    const result = applyContractEvent(contract, hook);
    if (!result?.changed) return null;

    if (result.outcome === "failed") {
      // insurance chip halves penalty once per season
      const upgrades = app.state.director.upgrades;
      const insured = isActive(upgrades, "chip_contract_insurance") && !upgrades.seasonFlags.contractInsuranceUsed;

      if (insured) {
        upgrades.seasonFlags.contractInsuranceUsed = true;
        app.addHistory("UPGRADE: CONTRACT INSURANCE used (50% penalty)");
      }

      return { contract, outcome: "failed", insured };
    }

    if (result.outcome === "complete") {
      return { contract, outcome: "complete" };
    }

    if (result.outcome === "progress") {
      return { contract, outcome: "progress" };
    }

    return null;
  }

  function applyContractRewardsOrPenalty({ outcome, contract, insured }) {
    if (!contract) return;

    if (outcome === "complete") {
      const reward = contract.reward || {};
      if (reward.lapki) app.state.lapki += reward.lapki;
      if (reward.reroll) app.state.rerolls += reward.reroll;
      if (reward.shields) app.state.shields += reward.shields;
      if (reward.key) addKeys(contract.zoneId, reward.key);

      clampShields();

      app.addHistory(`CONTRACT COMPLETE: ${contract.title} (${formatDelta(reward)})`);
      app.audio.play("success");
      app.fx.spawnParticlesAtPawn({ count: 38, theme: "good" });
      app.cinematics.show({
        kicker: "CONTRACT",
        title: "COMPLETE",
        subtitle: `${contract.title} · ${formatDelta(reward)}`,
        tone: "reward",
        duration: 2600
      });
      return;
    }

    if (outcome === "failed") {
      const penaltyRaw = contract.penalty || {};
      const penalty = insured ? scaleDelta(penaltyRaw, 0.5) : penaltyRaw;

      if (penalty.heat) addHeat(penalty.heat, "contract fail");
      if (penalty.lapki) app.state.lapki = Math.max(0, app.state.lapki + penalty.lapki);
      if (penalty.reroll) app.state.rerolls = Math.max(0, app.state.rerolls + penalty.reroll);
      if (penalty.shields) app.state.shields = Math.max(0, app.state.shields + penalty.shields);

      clampShields();

      app.addHistory(`CONTRACT FAIL: ${contract.title} (${formatDelta(penalty)})`);
      app.audio.play("trap");
      app.fx.shakeBoard(2);
      app.fx.spawnParticlesAtPawn({ count: 28, theme: "bad" });
      app.cinematics.show({
        kicker: "CONTRACT",
        title: "FAILED",
        subtitle: `${contract.title} · ${formatDelta(penalty)}`,
        tone: "danger",
        duration: 2800
      });
    }
  }

  function onRoll(rawRoll) {
    addHeat(DIRECTOR_RULESET.heat.deltas.roll, "roll");

    // curse token: -1 roll but +2 reward boost
    const token = consumeRouteToken("curseRoll");
    let roll = Number(rawRoll) || 1;

    if (token) {
      roll = Math.max(1, roll - 1);
      app.state.director.pending.rewardBoost = Math.max(0, Number(app.state.director.pending.rewardBoost || 0) + 2);
      app.addHistory("TOKEN: CURSE ROLL (-1 roll, +2 reward next DONE)");
      app.audio.play("trap");
      app.fx.showMapToastAtPawn?.({ text: "CURSED ROLL -1 / REWARD +2", tone: "danger", duration: 2200 });
    }

    return roll;
  }

  function onDone({ zoneId }) {
    ensureDirectorState();

    addHeat(DIRECTOR_RULESET.heat.deltas.done, "done");

    // streak
    app.state.director.streak = Math.max(0, Number(app.state.director.streak || 0) + 1);

    // extra heat when streak high
    if (app.state.director.streak >= DIRECTOR_RULESET.streak.extraHeatFromStreakAt) {
      addHeat(DIRECTOR_RULESET.streak.extraHeatPerDone, "streak");
    }

    // act streak
    const zid = String(zoneId);
    app.state.director.act.actStreakByZoneId[zid] = Math.max(0, Number(app.state.director.act.actStreakByZoneId[zid] || 0) + 1);

    // keys gain: 1 key per DONE in act (hardcore)
    addKeys(zoneId, 1);

    // contract progress
    const contractHook = applyContractHook(zoneId, { type: "done" });
    if (contractHook?.outcome === "complete") {
      applyContractRewardsOrPenalty(contractHook);
    } else {
      // update act_streak goal if relevant
      const actStreak = Number(app.state.director.act.actStreakByZoneId[zid] || 0);
      const c2 = applyContractHook(zoneId, { type: "act_streak", value: actStreak });
      if (c2?.outcome === "complete") {
        applyContractRewardsOrPenalty(c2);
      }
    }

    // streak milestones
    for (const milestone of DIRECTOR_RULESET.streak.milestones) {
      if (app.state.director.streak === milestone.at) {
        const r = milestone.reward || {};
        if (r.lapki) app.state.lapki += r.lapki;
        if (r.reroll) app.state.rerolls += r.reroll;
        if (r.key) addKeys(zoneId, r.key);
        if (r.shields) app.state.shields += r.shields;

        clampShields();

        app.addHistory(`STREAK ${milestone.at}: ${milestone.label}`);
        app.audio.play("success");
        app.fx.spawnParticlesAtPawn({ count: 24, theme: "good" });
        app.fx.showMapToastAtPawn?.({ text: `STREAK ${milestone.at} · ${milestone.label}`, tone: "reward", duration: 2000 });
        break;
      }
    }

    // consume pending reward boost after DONE is confirmed in completeCurrentGame (we'll call consumeRewardBoost there)
  }

  function onSkip({ zoneId }) {
    ensureDirectorState();

    addHeat(DIRECTOR_RULESET.heat.deltas.skip, "skip");
    app.state.director.streak = 0;

    // act streak reset
    app.state.director.act.actStreakByZoneId[String(zoneId)] = 0;

    // contract clause check
    const hook = applyContractHook(zoneId, { type: "skip" });
    if (hook?.outcome === "failed") {
      applyContractRewardsOrPenalty(hook);
    }
  }

  function onReroll({ zoneId }) {
    ensureDirectorState();

    const laws = getHeatLaws();
    if (laws.instability) {
      const burnChance = 0.25;
      if (Math.random() < burnChance) {
        app.addHistory("REROLL BURNED by INSTABILITY (heat)");
        app.audio.play("trap");
        app.fx.shakeBoard(1);
        app.fx.showMapToastAtPawn?.({ text: "REROLL BURNED", tone: "danger", duration: 2000 });
        return { ok: false, burned: true };
      }
    }

    // contract clause
    const hook = applyContractHook(zoneId, { type: "reroll" });
    if (hook?.outcome === "failed") {
      applyContractRewardsOrPenalty(hook);
    }

    if (isActive(app.state.director.upgrades, "chip_overclock_reroll")) {
      addHeat(6, "overclock reroll");
    }

    return { ok: true, burned: false };
  }

  function onTrap({ zoneId, shieldLost }) {
    ensureDirectorState();
    addHeat(DIRECTOR_RULESET.heat.deltas.trap, "trap");
    app.state.director.streak = 0;
    app.state.director.act.actStreakByZoneId[String(zoneId)] = 0;

    if (shieldLost) {
      const hook = applyContractHook(zoneId, { type: "shield_loss" });
      if (hook?.outcome === "failed") applyContractRewardsOrPenalty(hook);
    }

    // bless token: convert trap -> safe (handled by actions; token here)
  }

  function onSafe({ zoneId }) {
    ensureDirectorState();
    addHeat(DIRECTOR_RULESET.heat.deltas.safe, "safe");

    if (isActive(app.state.director.upgrades, "chip_heat_sink")) {
      addHeat(-10, "heat sink");
      app.addHistory("UPGRADE: HEAT SINK (-10)");
    }
  }

  function onRandom({ zoneId }) {
    ensureDirectorState();
    addHeat(DIRECTOR_RULESET.heat.deltas.random, "random");
  }

  function onBack({ zoneId }) {
    ensureDirectorState();
    addHeat(DIRECTOR_RULESET.heat.deltas.back, "back");
    app.state.director.streak = 0;
    app.state.director.act.actStreakByZoneId[String(zoneId)] = 0;
  }

  function onForward({ zoneId }) {
    ensureDirectorState();
    addHeat(DIRECTOR_RULESET.heat.deltas.forward, "forward");
  }

  function onChatVote({ zoneId }) {
    ensureDirectorState();
    addHeat(DIRECTOR_RULESET.heat.deltas.chatVote, "chat_vote");
  }

  function getChatVoteBallot() {
    ensureDirectorState();
    const heat = getHeat();

    // C: ballot depends on heat
    if (heat < 50) {
      return {
        mode: "resources",
        durationSec: DIRECTOR_RULESET.chatVote.durationSec,
        title: "CHAT VOTE",
        subtitle: "Low heat · ресурсная поддержка",
        actions: [
          { key: "A", label: "+2 LAPKI", value: "lapki2", tone: "reward" },
          { key: "B", label: "+1 SHIELD", value: "shield1", tone: "reward" },
          { key: "C", label: "+1 REROLL", value: "reroll1", tone: "route" },
          { key: "D", label: "-2 LAPKI", value: "punish2", tone: "danger" }
        ]
      };
    }

    if (heat < 80) {
      return {
        mode: "mixed",
        durationSec: DIRECTOR_RULESET.chatVote.durationSec,
        title: "CHAT VOTE",
        subtitle: "Mid heat · mixed outcomes",
        actions: [
          { key: "A", label: "+1 REROLL", value: "reroll1", tone: "route" },
          { key: "B", label: "TOKEN: BLESS TRAP", value: "tokenBlessTrap", tone: "reward" },
          { key: "C", label: "TOKEN: CURSE ROLL", value: "tokenCurseRoll", tone: "danger" },
          { key: "D", label: "-2 LAPKI", value: "punish2", tone: "danger" }
        ]
      };
    }

    return {
      mode: "route",
      durationSec: DIRECTOR_RULESET.chatVote.durationSec,
      title: "CHAT VOTE",
      subtitle: "High heat · route control",
      actions: [
        { key: "A", label: "FORCE NEXT FORK: A", value: "tokenForceForkA", tone: "route" },
        { key: "B", label: "FORCE NEXT FORK: B", value: "tokenForceForkB", tone: "route" },
        { key: "C", label: "TOKEN: BLESS TRAP", value: "tokenBlessTrap", tone: "reward" },
        { key: "D", label: "TOKEN: CURSE ROLL", value: "tokenCurseRoll", tone: "danger" }
      ]
    };
  }

  function applyChatVoteOutcome(choice, { zoneId } = {}) {
    ensureDirectorState();

    const zid = Number(zoneId) || app.getCurrentCell()?.zone || 1;

    if (!choice) {
      app.addHistory("CHAT VOTE: no result");
      app.fx.showMapToastAtPawn?.({ text: "NO RESULT", tone: "default", duration: 1800 });
      return { ok: false };
    }

    if (choice === "lapki2") {
      app.state.lapki += 2;
      app.addHistory("CHAT VOTE: +2 LAPKI");
      app.audio.play("success");
      app.fx.spawnParticlesAtPawn({ count: 26, theme: "good" });
      app.fx.showMapToastAtPawn?.({ text: "+2 LAPKI", tone: "reward", duration: 2000 });
      return { ok: true };
    }

    if (choice === "shield1") {
      app.state.shields += 1;
      clampShields();
      app.addHistory("CHAT VOTE: +1 SHIELD");
      app.audio.play("success");
      app.fx.spawnParticlesAtPawn({ count: 22, theme: "good" });
      app.fx.showMapToastAtPawn?.({ text: "+1 SHIELD", tone: "reward", duration: 2000 });
      return { ok: true };
    }

    if (choice === "reroll1") {
      app.state.rerolls += 1;
      app.addHistory("CHAT VOTE: +1 REROLL");
      app.audio.play("event");
      app.fx.spawnParticlesAtPawn({ count: 20, theme: "mix" });
      app.fx.showMapToastAtPawn?.({ text: "+1 REROLL", tone: "route", duration: 2000 });
      return { ok: true };
    }

    if (choice === "punish2") {
      app.state.lapki = Math.max(0, app.state.lapki - 2);
      app.addHistory("CHAT VOTE: -2 LAPKI");
      app.audio.play("trap");
      app.fx.shakeBoard(2);
      app.fx.spawnParticlesAtPawn({ count: 22, theme: "bad" });
      app.fx.showMapToastAtPawn?.({ text: "-2 LAPKI", tone: "danger", duration: 2200 });
      return { ok: true };
    }

    if (choice === "tokenBlessTrap") {
      pushRouteToken({ type: "blessTrap", zoneId: zid });
      app.addHistory("CHAT VOTE: TOKEN BLESS TRAP");
      app.audio.play("success");
      app.fx.showMapToastAtPawn?.({ text: "TOKEN: BLESS TRAP", tone: "reward", duration: 2200 });
      return { ok: true };
    }

    if (choice === "tokenCurseRoll") {
      pushRouteToken({ type: "curseRoll", zoneId: zid });
      app.addHistory("CHAT VOTE: TOKEN CURSE ROLL");
      app.audio.play("trap");
      app.fx.showMapToastAtPawn?.({ text: "TOKEN: CURSE ROLL", tone: "danger", duration: 2200 });
      return { ok: true };
    }

    if (choice === "tokenForceForkA") {
      pushRouteToken({ type: "forceFork", zoneId: zid, payload: { index: 0 } });
      app.addHistory("CHAT VOTE: FORCE NEXT FORK A");
      app.audio.play("event");
      app.fx.showMapToastAtPawn?.({ text: "FORCE NEXT FORK: A", tone: "route", duration: 2400 });
      return { ok: true };
    }

    if (choice === "tokenForceForkB") {
      pushRouteToken({ type: "forceFork", zoneId: zid, payload: { index: 1 } });
      app.addHistory("CHAT VOTE: FORCE NEXT FORK B");
      app.audio.play("event");
      app.fx.showMapToastAtPawn?.({ text: "FORCE NEXT FORK: B", tone: "route", duration: 2400 });
      return { ok: true };
    }

    return { ok: false };
  }

  function pushRouteToken(token) {
    ensureDirectorState();
    const t = {
      id: `tok-${Date.now().toString(36)}-${Math.random().toString(16).slice(2)}`,
      type: String(token?.type || ""),
      zoneId: Number(token?.zoneId || app.getCurrentCell()?.zone || 1),
      payload: token?.payload ? { ...token.payload } : null
    };

    app.state.director.routeTokens.push(t);
    if (app.state.director.routeTokens.length > 12) {
      app.state.director.routeTokens.shift();
    }

    return t;
  }

  function consumeRouteToken(type) {
    ensureDirectorState();
    const tokens = app.state.director.routeTokens;
    const idx = tokens.findIndex((t) => t?.type === type);
    if (idx < 0) return null;
    const [token] = tokens.splice(idx, 1);
    return token || null;
  }

  function peekRouteToken(type) {
    ensureDirectorState();
    return app.state.director.routeTokens.find((t) => t?.type === type) || null;
  }

  function openLoadoutModal() {
    ensureDirectorState();
    const upgrades = app.state.director.upgrades;

    const owned = upgrades.owned || [];
    const slots = upgrades.slots;
    const active = upgrades.active || [];

    const items = owned
      .map((id) => getUpgradeById(id))
      .filter(Boolean);

    if (!items.length) {
      return app.modal.alert("LOADOUT", `<div style="font-size:15px">Нет купленных чипов.</div>`);
    }

    const body = `
      <div style="display:flex; flex-direction:column; gap:10px">
        <div style="font-family:var(--font-head); font-weight:900; letter-spacing:2px; color:rgba(0,243,255,0.85)">
          UPGRADE LOADOUT
        </div>
        <div style="font-size:13px; color:rgba(148,163,184,0.95)">
          Active: <strong style="color:#fff">${active.length}/${slots}</strong>
        </div>
      </div>
    `;

    const actions = items.map((u) => {
      const enabled = active.includes(u.id);
      return {
        value: u.id,
        className: enabled ? "btn btn--warn" : "btn btn--primary",
        html: `
          <div style="display:flex; flex-direction:column; gap:4px; text-align:left">
            <div style="font-family:var(--font-head); font-weight:900">${escapeHtml(u.name)} ${enabled ? "· ON" : "· OFF"}</div>
            <div style="font-size:13px; opacity:0.9">${escapeHtml(u.desc)}</div>
          </div>
        `,
        beforeClose: async () => {
          // toggle
          if (enabled) {
            setActive(upgrades, u.id, false);
            app.addHistory(`LOADOUT: OFF ${u.name}`);
            return;
          }

          if (!canActivateMore(upgrades)) {
            app.audio.play("trap");
            app.fx.shakeBoard(1);
            await app.modal.alert("LOADOUT", `<div style="font-size:15px">Нет свободных слотов (${active.length}/${slots}).</div>`, { autoCloseMs: 1600 });
            return;
          }

          setActive(upgrades, u.id, true);
          app.addHistory(`LOADOUT: ON ${u.name}`);
        }
      };
    });

    actions.push({ label: "CLOSE", value: "close", className: "btn" });

    return app.modal.choose("LOADOUT", body, actions);
  }

  async function openShopModal({ cellId, zoneId }) {
    ensureDirectorState();
    const d = app.state.director;
    const zid = Number(zoneId) || 1;
    const stock = ensureShopStock(cellId, zid);

    const keyCost = getKeyShopCost({ zoneId: zid, heat: getHeat() });
    const canKey = canBuyKey(zid);

    const stockLines = stock
      .map((id, idx) => {
        const u = getUpgradeById(id);
        if (!u) return null;
        const owned = isOwned(d.upgrades, u.id);
        const active = isActive(d.upgrades, u.id);

        return `
          <div style="display:flex; flex-direction:column; gap:4px; padding:8px 0; border-top:1px solid rgba(255,255,255,0.06)">
            <div style="display:flex; justify-content:space-between; gap:10px; align-items:baseline">
              <div style="font-family:var(--font-head); font-weight:900">${escapeHtml(u.name)}</div>
              <div style="font-family:var(--font-head); color:rgba(0,243,255,0.9)">${u.costLapki} 🐾</div>
            </div>
            <div style="font-size:13px; opacity:0.9">${escapeHtml(u.desc)}</div>
            <div style="font-size:12px; opacity:0.8">
              ${owned ? (active ? "OWNED · ACTIVE" : "OWNED") : "AVAILABLE"} · ${escapeHtml(u.rarity.toUpperCase())}
            </div>
          </div>
        `;
      })
      .filter(Boolean)
      .join("");

    const body = `
      <div style="display:flex; flex-direction:column; gap:10px">
        <div style="display:flex; justify-content:space-between; gap:12px; align-items:flex-end">
          <div style="font-family:var(--font-head); font-weight:900; letter-spacing:2px; color:rgba(0,243,255,0.85)">SHOP STOCK</div>
          <div style="font-family:var(--font-head); color:rgba(255,255,255,0.75)">HEAT ${getHeat()}</div>
        </div>

        <div style="font-size:14px; color:rgba(238,242,246,0.92)">
          Lapki: <strong style="color:var(--neon-cyan)">${app.state.lapki}</strong> · Keys: <strong style="color:var(--neon-yellow)">${getKeys(zid)}/${DIRECTOR_RULESET.keys.required}</strong>
        </div>

        <div style="font-size:13px; color:rgba(148,163,184,0.95)">
          Loadout slots: <strong style="color:#fff">${(d.upgrades.active || []).length}/${d.upgrades.slots}</strong>
        </div>

        <div style="border:1px solid rgba(0,243,255,0.12); border-radius:12px; padding:10px 12px; background:rgba(0,243,255,0.03)">
          ${stockLines || `<div style="font-size:13px; opacity:0.85">NO STOCK</div>`}
        </div>
      </div>
    `;

    const actions = [];

    // buy upgrades
    for (const id of stock) {
      const u = getUpgradeById(id);
      if (!u) continue;

      const owned = isOwned(d.upgrades, u.id);

      actions.push({
        value: `buy:${u.id}`,
        className: "btn btn--primary",
        label: owned ? `OWNED · ${u.name}` : `BUY · ${u.name} (${u.costLapki})`,
        beforeClose: async () => {
          if (owned) {
            app.audio.play("click");
            return;
          }

          if (app.state.lapki < u.costLapki) {
            app.audio.play("trap");
            app.fx.shakeBoard(1);
            await app.modal.alert("SHOP", `<div style="font-size:15px">Недостаточно 🐾 для покупки.</div>`, { autoCloseMs: 1600 });
            return;
          }

          app.state.lapki -= u.costLapki;
          addHeat(DIRECTOR_RULESET.heat.deltas.shopBuy, "shop buy");
          addOwned(d.upgrades, u.id);

          // auto-activate if slot available
          if (canActivateMore(d.upgrades)) {
            setActive(d.upgrades, u.id, true);
          }

          app.addHistory(`SHOP: bought ${u.name}`);
          app.audio.play("success");
          app.fx.spawnParticlesAtPawn({ count: 16, theme: "good" });
        }
      });
    }

    // buy key (1 per act)
    actions.push({
      value: "buy:key",
      className: "btn btn--primary",
      label: canKey ? `BUY KEY (${keyCost})` : "BUY KEY (LOCKED)",
      beforeClose: async () => {
        if (!canKey) {
          app.audio.play("trap");
          return;
        }

        if (app.state.lapki < keyCost) {
          app.audio.play("trap");
          app.fx.shakeBoard(1);
          await app.modal.alert("SHOP", `<div style="font-size:15px">Недостаточно 🐾 для ключа.</div>`, { autoCloseMs: 1600 });
          return;
        }

        app.state.lapki -= keyCost;
        addKeyPurchase(zid, 1);
        addKeys(zid, 1);
        addHeat(DIRECTOR_RULESET.keys.purchase.heatSpike, "buy key");

        app.addHistory(`SHOP: bought KEY (+1)`);
        app.audio.play("event");
        app.fx.spawnParticlesAtPawn({ count: 18, theme: "mix" });
      }
    });

    actions.push({
      value: "loadout",
      className: "btn",
      label: "LOADOUT"
    });

    actions.push({
      value: "exit",
      className: "btn",
      label: "EXIT"
    });

    const choice = await app.modal.choose("SHOP", body, actions);

    if (choice === "loadout") {
      await openLoadoutModal();
    }
  }

  function ensureShopStock(cellId, zoneId) {
    ensureDirectorState();
    const d = app.state.director;
    const key = String(cellId);

    if (Array.isArray(d.act.shopStockByCellId[key]) && d.act.shopStockByCellId[key].length) {
      return d.act.shopStockByCellId[key];
    }

    // deterministic stock per cell
    const rng = createRng(`${app.state.seed}|shopStock|cell:${cellId}|z:${zoneId}`);
    const catalog = getUpgradeCatalog().slice();

    // weighted shuffle by rarity
    const weights = { common: 1, rare: 0.72, legendary: 0.22 };
    catalog.sort((a, b) => (weights[b.rarity] || 1) - (weights[a.rarity] || 1));
    shuffleInPlace(catalog, rng);

    const stock = [];
    for (const u of catalog) {
      if (!u?.id) continue;
      if (stock.includes(u.id)) continue;
      stock.push(u.id);
      if (stock.length >= DIRECTOR_RULESET.shop.stockSize) break;
    }

    d.act.shopStockByCellId[key] = stock;
    return stock;
  }

  return {
    ensureDirectorState,
    getHeat,
    addHeat,
    getHeatLaws,

    getKeys,
    addKeys,
    canBuyKey,
    canPassBossGate,
    consumeGateOverride,

    getSkipCost,
    getRewardBonus,
    consumeRewardBoost,
    getMaxShieldsCap,
    clampShields,

    ensureActInitialized,
    getActiveContract,

    onRoll,
    onDone,
    onSkip,
    onReroll,
    onTrap,
    onSafe,
    onRandom,
    onBack,
    onForward,
    onChatVote,

    getChatVoteBallot,
    applyChatVoteOutcome,

    peekRouteToken,
    consumeRouteToken,

    openShopModal
  };
}

function formatDelta(delta = {}) {
  const parts = [];
  if (delta.lapki) parts.push(`${delta.lapki > 0 ? "+" : ""}${delta.lapki} 🐾`);
  if (delta.reroll) parts.push(`${delta.reroll > 0 ? "+" : ""}${delta.reroll} reroll`);
  if (delta.shields) parts.push(`${delta.shields > 0 ? "+" : ""}${delta.shields} shield`);
  if (delta.key) parts.push(`${delta.key > 0 ? "+" : ""}${delta.key} key`);
  if (delta.heat) parts.push(`${delta.heat > 0 ? "+" : ""}${delta.heat} heat`);
  if (!parts.length) return "—";
  return parts.join(" · ");
}

function scaleDelta(delta = {}, mul = 1) {
  const m = Number(mul) || 1;
  const out = {};
  for (const [k, v] of Object.entries(delta)) {
    const num = Number(v) || 0;
    out[k] = Math.trunc(num * m);
  }
  return out;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
import { getZoneById } from "./board.js";
import { buildAlternativeGamePool } from "./season.js";

export async function rollDiceAction(app) {
  const { state } = app;
  if (state.unresolved || state.isBusy) return;

  const currentCell = app.getCurrentCell();
  if (!currentCell || app.getCellType(currentCell.id) === "finish") return;

  state.isBusy = true;
  app.state.uiFlags.mobileSheetOpen = false;

  // Freeze camera updates during dice roll => no pullback
  app.camera.setMotion(false);
  app.render({ smoothCamera: false, skipCamera: true });

  try {
    const rawRoll = await app.fx.animate3DDice();
    app.audio.play("roll");
    app.fx.shakeBoard(1);

    // Director hook: may curse roll etc
    const roll = app.director?.onRoll ? app.director.onRoll(rawRoll) : rawRoll;

    app.cinematics.show({
      kicker: "ROLL RESULT",
      title: `D${roll}`,
      subtitle: `Маршрут продвигается на ${roll} шаг${roll === 1 ? "" : roll < 5 ? "а" : "ов"}.`,
      tone: "route",
      duration: 1800
    });
    app.addHistory(`ROLL: ${roll}`);

    app.render({ smoothCamera: false, skipCamera: true });

    let currentId = state.currentCellId;
    const path = [];

    for (let i = 0; i < roll; i += 1) {
      const cell = app.cellsById.get(currentId);
      if (!cell?.links?.length) break;

      let nextId = cell.links[0];

      if (cell.links.length > 1) {
        nextId = await resolveForkChoice(app, cell);
      }

      path.push([currentId, nextId]);
      currentId = nextId;
    }

    await moveAlongPath(app, path, { recordEdges: true });
    await handleLanding(app, app.cellsById.get(state.currentCellId), 0);
  } finally {
    state.isBusy = false;
    state.pendingFork = null;
    app.camera.setMotion(false);
    app.render({ smoothCamera: true });
  }
}

export function completeCurrentGame(app) {
  const cell = app.getCurrentCell();
  const type = app.getCellType(cell.id);
  const game = app.getGameForCell(cell.id);

  if (!(type === "game" || type === "boss") || !app.state.unresolved || app.state.isBusy) return;

  let reward = 1;
  if ((game?.hoursMax || 0) > 15) reward += 1;
  if (type === "boss") reward += 2;

  // Director reward bonus (tokens/upgrades)
  if (app.director?.getRewardBonus) {
    reward += app.director.getRewardBonus();
  }

  if (!app.state.clearedCellIds.includes(cell.id)) {
    app.state.clearedCellIds.push(cell.id);
  }

  app.state.lapki += reward;
  app.state.unresolved = false;
  app.state.currentTaskCellId = null;

  // Consume reward boost (one-shot)
  app.director?.consumeRewardBoost?.();

  // Director hooks (heat/streak/keys/contracts)
  app.director?.onDone?.({ zoneId: cell.zone });

  app.addHistory(`Пройдено: ${game?.title || "UNKNOWN"} (+${reward} 🐾)`);
  app.audio.play("success");
  app.fx.spawnParticlesAtPawn({ count: 42, theme: "good" });
  app.fx.shakeBoard(1);
  app.cinematics.show({
    kicker: type === "boss" ? "BOSS CLEARED" : "MISSION COMPLETE",
    title: game?.title || "COMPLETE",
    subtitle: `Награда: +${reward} 🐾`,
    tone: "reward",
    duration: 2400
  });

  // If gate override was used, consume when boss starts/clears (safety)
  if (type === "boss") {
    app.director?.consumeGateOverride?.(cell.zone);
  }

  app.render({ smoothCamera: true });
}

export function skipCurrentGame(app) {
  const cell = app.getCurrentCell();
  const type = app.getCellType(cell.id);
  const game = app.getGameForCell(cell.id);

  if (!(type === "game" || type === "boss") || !app.state.unresolved || app.state.isBusy) return;

  const cost = app.getSkipCost(game, type);
  if (app.state.lapki < cost) {
    app.audio.play("trap");
    app.fx.shakeBoard(2);
    app.cinematics.show({
      kicker: "ACCESS DENIED",
      title: "NOT ENOUGH LAPKI",
      subtitle: `Нужно ${cost} 🐾 для пропуска.`,
      tone: "danger",
      duration: 2200
    });
    return;
  }

  app.state.lapki -= cost;

  if (!app.state.skippedCellIds.includes(cell.id)) {
    app.state.skippedCellIds.push(cell.id);
  }

  app.state.unresolved = false;
  app.state.currentTaskCellId = null;

  // Director hook
  app.director?.onSkip?.({ zoneId: cell.zone });

  app.addHistory(`Скип: ${game?.title || "UNKNOWN"} (-${cost} 🐾)`);
  app.audio.play("event");
  app.fx.spawnParticlesAtPawn({ count: 24, theme: "mix" });
  app.cinematics.show({
    kicker: "SKIP CONFIRMED",
    title: game?.title || "SKIPPED",
    subtitle: `Стоимость: ${cost} 🐾`,
    tone: "route",
    duration: 2200
  });
  app.render({ smoothCamera: true });
}

export function rerollCurrentGame(app) {
  const cell = app.getCurrentCell();
  const type = app.getCellType(cell.id);

  if (!(type === "game" || type === "boss") || !app.state.unresolved || app.state.isBusy) return;
  if (type === "boss") return;
  if (app.state.rerolls <= 0) return;

  // Director hook may burn reroll on high heat
  const hook = app.director?.onReroll?.({ zoneId: cell.zone }) || { ok: true, burned: false };

  // Always spend reroll attempt
  app.state.rerolls -= 1;

  if (!hook.ok) {
    app.addHistory("REROLL: burned by instability");
    app.audio.play("trap");
    app.fx.shakeBoard(1);
    app.cinematics.show({
      kicker: "REROLL",
      title: "BURNED",
      subtitle: "Heat instability уничтожил реролл.",
      tone: "danger",
      duration: 2200
    });
    app.render({ smoothCamera: true });
    return;
  }

  const oldGame = app.getGameForCell(cell.id);
  const zone = getZoneById(app.board, cell.zone);

  const pool = buildAlternativeGamePool({
    games: app.content.games,
    zone,
    type,
    excludeGameId: oldGame?.id
  });

  if (!pool.length) {
    app.audio.play("trap");
    app.fx.shakeBoard(1);
    app.render({ smoothCamera: true });
    return;
  }

  const nextGame = pool[Math.floor(Math.random() * pool.length)];
  app.state.cellGameBindings[cell.id] = nextGame.id;

  app.addHistory(`Реролл: ${oldGame?.title || "UNKNOWN"} → ${nextGame.title}`);
  app.audio.play("event");
  app.fx.spawnParticlesAtPawn({ count: 18, theme: "good" });
  app.cinematics.show({
    kicker: "REROLL",
    title: nextGame.title,
    subtitle: `Цель заменена. Осталось рероллов: ${app.state.rerolls}`,
    tone: "route",
    duration: 2400
  });
  app.render({ smoothCamera: true });
}

export async function handleLanding(app, cell, depth = 0) {
  if (!cell || depth > 6) return;

  const type = app.getCellType(cell.id);

  if (type === "game" || type === "boss") {
    // Boss gate override consumed on boss start (safety)
    if (type === "boss") {
      app.director?.consumeGateOverride?.(cell.zone);
    }

    app.state.unresolved = true;
    app.state.currentTaskCellId = cell.id;

    const game = app.getGameForCell(cell.id);
    app.addHistory(`Выпало: ${game?.title || "UNKNOWN"}`);

    if (type === "boss") {
      app.audio.play("boss");
      app.fx.shakeBoard(2);
      app.cinematics.show({
        kicker: "BOSS ENCOUNTER",
        title: game?.title || "UNKNOWN",
        subtitle: "Реролл отключён. Скип дорогой. Приготовься.",
        tone: "boss",
        duration: 3000
      });
      await app.modal.alert(
        "BOSS ALERT",
        `
          <div style="display:flex; flex-direction:column; gap:10px">
            <div style="color:var(--neon-pink); font-size:22px; font-family:var(--font-head);">
              ${escapeHtml(game?.title || "UNKNOWN")}
            </div>
            <div style="font-size:15px; line-height:1.5">
              Критическая цель зоны. Реролл отключён. Скип дорогой.
            </div>
          </div>
        `,
        { autoCloseMs: 2800 }
      );
    } else {
      app.cinematics.show({
        kicker: "TARGET LOCKED",
        title: game?.title || "UNKNOWN",
        subtitle: "Текущая игровая цель активирована.",
        tone: "default",
        duration: 2200
      });
    }

    app.render({ smoothCamera: true });
    return;
  }

  app.state.unresolved = false;
  app.state.currentTaskCellId = null;

  if (type === "finish") {
    app.audio.play("success");
    app.fx.shakeBoard(2);
    app.fx.spawnParticlesAtPawn({ count: 64, theme: "good" });
    app.cinematics.show({
      kicker: "SEASON COMPLETE",
      title: "VICTORY",
      subtitle: "Маршрут сезона завершён.",
      tone: "reward",
      duration: 3000
    });
    await app.modal.alert(
      "ПОБЕДА",
      `<div style="font-size:18px">Сезон завершён. Карта пройдена.</div>`
    );
    app.render({ smoothCamera: true });
    return;
  }

  if (type === "shop") {
    app.audio.play("shop");
    app.fx.shakeBoard(1);
    app.cinematics.show({
      kicker: "SHOP NODE",
      title: "UPGRADE WINDOW",
      subtitle: "Билд сезона открыт.",
      tone: "default",
      duration: 2200
    });

    if (app.director?.openShopModal) {
      await app.director.openShopModal({ cellId: cell.id, zoneId: cell.zone });
    }

    app.render({ smoothCamera: true });
    return;
  }

  if (type === "safe") {
    // SAFE still gives a small random bonus, but also reduces heat via director
    const cap = app.director?.getMaxShieldsCap?.() ?? 99;

    if (Math.random() > 0.5) {
      app.state.lapki += 1;
      app.addHistory("Safe: +1 Лапка");
      app.cinematics.show({
        kicker: "SAFE NODE",
        title: "+1 LAPKI",
        subtitle: "Маршрут стабилизирован.",
        tone: "reward",
        duration: 2200
      });
    } else {
      app.state.shields = Math.min(cap, app.state.shields + 1);
      app.addHistory("Safe: +1 Щит");
      app.cinematics.show({
        kicker: "SAFE NODE",
        title: "+1 SHIELD",
        subtitle: "Защитный слой усилен.",
        tone: "reward",
        duration: 2200
      });
    }

    app.director?.onSafe?.({ zoneId: cell.zone });

    app.audio.play("event");
    app.fx.spawnParticlesAtPawn({ count: 24, theme: "good" });
    app.render({ smoothCamera: true });
    return;
  }

  if (type === "reroll") {
    app.state.rerolls += 1;
    app.addHistory("Reroll: +1 модуль");
    app.audio.play("event");
    app.fx.spawnParticlesAtPawn({ count: 22, theme: "good" });
    app.cinematics.show({
      kicker: "MODULE FOUND",
      title: "+1 REROLL",
      subtitle: "Смена цели снова доступна.",
      tone: "reward",
      duration: 2200
    });
    app.render({ smoothCamera: true });
    return;
  }

  if (type === "trap") {
    // TOKEN: blessTrap converts trap to safe
    const bless = app.director?.consumeRouteToken?.("blessTrap") || null;
    if (bless) {
      app.addHistory("TOKEN: BLESS TRAP → SAFE");
      app.audio.play("success");
      app.fx.spawnParticlesAtPawn({ count: 26, theme: "good" });
      app.fx.showMapToastAtPawn?.({ text: "BLESSED: TRAP BLOCKED", tone: "reward", duration: 2200 });

      // treat as SAFE landing
      app.director?.onSafe?.({ zoneId: cell.zone });
      app.render({ smoothCamera: true });
      return;
    }

    let subtitle = "";
    const laws = app.director?.getHeatLaws?.() || { damageMode: false };

    const trapDamageLapki = laws.damageMode ? 3 : 2;

    let shieldLost = false;

    if (app.state.shields > 0) {
      app.state.shields -= 1;
      shieldLost = true;
      app.addHistory("Ловушка: удар поглощён щитом.");
      subtitle = "Щит поглотил урон маршрута.";
    } else {
      app.state.lapki = Math.max(0, app.state.lapki - trapDamageLapki);
      app.addHistory(`Ловушка: -${trapDamageLapki} Лапки`);
      subtitle = `Потеряно ${trapDamageLapki} 🐾.`;
    }

    app.director?.onTrap?.({ zoneId: cell.zone, shieldLost });

    app.audio.play("trap");
    app.fx.shakeBoard(2);
    app.fx.spawnParticlesAtPawn({ count: 34, theme: "bad" });
    app.cinematics.show({
      kicker: "TRAP TRIGGERED",
      title: "SYSTEM DAMAGE",
      subtitle,
      tone: "danger",
      duration: 2800
    });

    await app.modal.alert(
      "TRAP",
      `<div style="font-size:17px; color:var(--neon-red)">Система нанесла урон маршруту.</div>`,
      { autoCloseMs: 2400 }
    );

    app.render({ smoothCamera: true });
    return;
  }

  if (type === "random") {
    let subtitle = "";

    const roll = Math.random();
    if (roll < 0.33) {
      app.state.lapki += 1;
      app.addHistory("RND: +1 Лапка");
      subtitle = "+1 🐾";
    } else if (roll < 0.66) {
      app.state.rerolls += 1;
      app.addHistory("RND: +1 Реролл");
      subtitle = "+1 reroll";
    } else {
      const cap = app.director?.getMaxShieldsCap?.() ?? 99;
      app.state.shields = Math.min(cap, app.state.shields + 1);
      app.addHistory("RND: +1 Щит");
      subtitle = "+1 shield";
    }

    app.director?.onRandom?.({ zoneId: cell.zone });

    app.audio.play("event");
    app.fx.spawnParticlesAtPawn({ count: 26, theme: "mix" });
    app.cinematics.show({
      kicker: "RANDOM EVENT",
      title: "UNSTABLE SIGNAL",
      subtitle,
      tone: "route",
      duration: 2200
    });
    app.render({ smoothCamera: true });
    return;
  }

  if (type === "back") {
    app.director?.onBack?.({ zoneId: cell.zone });

    app.addHistory("Сбой: откат на 2 шага");
    app.audio.play("trap");
    app.fx.shakeBoard(2);
    app.cinematics.show({
      kicker: "NAV ERROR",
      title: "ROLLBACK -2",
      subtitle: "Маршрут смещён назад.",
      tone: "danger",
      duration: 2400
    });

    const destination = await moveRelative(app, -2);
    await handleLanding(app, destination, depth + 1);
    return;
  }

  if (type === "forward") {
    app.director?.onForward?.({ zoneId: cell.zone });

    app.addHistory("Рывок: +2");
    app.audio.play("move");
    app.fx.shakeBoard(1);
    app.cinematics.show({
      kicker: "BOOST",
      title: "FORWARD +2",
      subtitle: "Маршрут ускорен.",
      tone: "route",
      duration: 2200
    });

    const destination = await moveRelative(app, 2);
    await handleLanding(app, destination, depth + 1);
    return;
  }

  if (type === "chat_vote") {
    app.director?.onChatVote?.({ zoneId: cell.zone });

    const ballot = app.director?.getChatVoteBallot?.() || null;

    if (!ballot) {
      app.audio.play("event");
      await app.modal.alert(
        "CHAT VOTE",
        `<div style="font-size:17px">Чат принимает решение. Оператор подтверждает исход вручную.</div>`,
        { autoCloseMs: 2600 }
      );
      app.render({ smoothCamera: true });
      return;
    }

    const startedAt = performance.now();
    const durationSec = Number(ballot.durationSec || 25);

    const body = `
      <div style="display:flex; flex-direction:column; gap:10px">
        <div style="display:flex; justify-content:space-between; gap:10px; align-items:flex-end">
          <div style="font-family:var(--font-head); font-weight:900; letter-spacing:2px; color:var(--neon-yellow)">
            ${escapeHtml(ballot.title || "CHAT VOTE")}
          </div>
          <div style="font-family:var(--font-head); font-weight:900; color:rgba(255,255,255,0.75)">
            T-<span data-countdown>${durationSec}</span>s
          </div>
        </div>

        <div style="line-height:1.5; font-size:14px; color:rgba(238,242,246,0.92)">
          ${escapeHtml(ballot.subtitle || "Чат голосует. Оператор фиксирует итог.")}
        </div>

        <div style="display:flex; flex-direction:column; gap:6px; font-size:13px; color:rgba(148,163,184,0.95)">
          ${ballot.actions.map((a) => `<div><strong style="color:var(--neon-cyan)">${escapeHtml(a.key)}</strong> · ${escapeHtml(a.label)}</div>`).join("")}
        </div>
      </div>
    `;

    const promise = app.modal.open({
      title: "CHAT VOTE",
      body,
      closeOnBackdrop: false,
      closeOnEscape: false,
      locked: true,
      actions: ballot.actions.map((a) => ({
        label: `${a.key} · ${a.label}`,
        value: a.value,
        className: a.tone === "danger" ? "btn btn--warn" : "btn btn--primary"
      }))
    });

    const countdownEl = app.ui.modalBody?.querySelector?.("[data-countdown]") || null;
    const timer = setInterval(() => {
      const elapsed = (performance.now() - startedAt) / 1000;
      const left = Math.max(0, Math.ceil(durationSec - elapsed));
      if (countdownEl) countdownEl.textContent = String(left);
    }, 120);

    let choice = null;
    try {
      choice = await promise;
    } finally {
      clearInterval(timer);
    }

    app.director?.applyChatVoteOutcome?.(choice, { zoneId: cell.zone });

    app.render({ smoothCamera: true });
    return;
  }

  if (type === "boss_gate") {
    // Enforce key requirement
    const zoneId = cell.zone;

    if (app.director?.canPassBossGate?.(zoneId)) {
      app.audio.play("boss");
      app.cinematics.show({
        kicker: "BOSS GATE",
        title: "ACCESS GRANTED",
        subtitle: "Ключи собраны. Порог открыт.",
        tone: "route",
        duration: 2400
      });
      await app.modal.alert(
        "BOSS GATE",
        `<div style="font-size:17px">Доступ открыт. Можно двигаться к боссу.</div>`,
        { autoCloseMs: 1800 }
      );
      app.render({ smoothCamera: true });
      return;
    }

    // Not enough keys -> offer PAY override or rollback
    app.audio.play("boss");
    app.cinematics.show({
      kicker: "BOSS GATE",
      title: "LOCKED",
      subtitle: "Недостаточно ключей. Решение оператора.",
      tone: "danger",
      duration: 2600
    });

    const keys = app.director?.getKeys?.(zoneId) ?? 0;
    const body = `
      <div style="display:flex; flex-direction:column; gap:10px">
        <div style="font-family:var(--font-head); font-weight:900; letter-spacing:2px; color:var(--neon-pink)">
          GATE LOCKED
        </div>
        <div style="font-size:14px; line-height:1.45; color:rgba(238,242,246,0.92)">
          Нужно <strong style="color:var(--neon-yellow)">3</strong> ключа для доступа к боссу.
        </div>
        <div style="font-size:13px; color:rgba(148,163,184,0.95)">
          Keys in ACT: <strong style="color:#fff">${keys}/3</strong>
        </div>
      </div>
    `;

    const choice = await app.modal.choose(
      "BOSS GATE",
      body,
      [
        { label: "PAY OVERRIDE (6 🐾 + heat)", value: "pay", className: "btn btn--primary" },
        { label: "ROLLBACK (-2 steps)", value: "rollback", className: "btn btn--warn" }
      ],
      { locked: true, closeOnBackdrop: false, closeOnEscape: false }
    );

    if (choice === "pay") {
      const lapkiCost = 6;

      if (app.state.lapki < lapkiCost) {
        app.audio.play("trap");
        app.fx.shakeBoard(2);
        await app.modal.alert("BOSS GATE", `<div style="font-size:15px">Недостаточно 🐾 для override. Forced rollback.</div>`, { autoCloseMs: 1600 });
      } else {
        app.state.lapki -= lapkiCost;

        // flag override
        app.state.director.act.gateOverrideByZoneId[String(zoneId)] = true;
        app.director?.addHeat?.(18, "gate override");

        app.addHistory(`BOSS GATE: override paid (-${lapkiCost} 🐾)`);
        app.audio.play("event");
        app.fx.spawnParticlesAtPawn({ count: 22, theme: "mix" });
        app.cinematics.show({
          kicker: "BOSS GATE",
          title: "OVERRIDE ACTIVE",
          subtitle: "Доступ открыт временно.",
          tone: "route",
          duration: 2400
        });

        app.render({ smoothCamera: true });
        return;
      }
    }

    // rollback
    app.addHistory("BOSS GATE: rollback -2 to farm keys");
    const destination = await moveRelative(app, -2);
    await handleLanding(app, destination, depth + 1);
    return;
  }
}

async function resolveForkChoice(app, cell) {
  const options = cell.links
    .map((targetId) => app.cellsById.get(targetId))
    .filter(Boolean);

  // Token: FORCE NEXT FORK (heat-dependent via chat_vote)
  const forceToken = app.director?.consumeRouteToken?.("forceFork") || null;
  if (forceToken && options.length) {
    const idx = Math.max(0, Math.min(options.length - 1, Number(forceToken.payload?.index ?? 0)));
    const selectedTargetId = options[idx].id;

    app.addHistory(`TOKEN: FORCE FORK -> #${selectedTargetId}`);
    app.audio.play("event");
    app.cinematics.show({
      kicker: "TOKEN",
      title: `FORK FORCED`,
      subtitle: `Выбран путь -> #${selectedTargetId}`,
      tone: "route",
      duration: 2200
    });

    return selectedTargetId;
  }

  app.state.pendingFork = {
    fromCellId: cell.id,
    options: options.map((target) => target.id)
  };

  app.cinematics.show({
    kicker: "ROUTE FORK",
    title: `NODE #${cell.id}`,
    subtitle: "Чат обсуждает маршрут. Оператор выбирает next node.",
    tone: "route",
    duration: 3000
  });

  app.render({ smoothCamera: true });

  const body = `
    <div style="display:flex; flex-direction:column; gap:10px">
      <div style="font-size:18px; color:var(--neon-yellow); font-family:var(--font-head);">
        FORK CONTROL
      </div>
      <div style="line-height:1.5">
        Чат обсуждает путь. Оператор выбирает один из подсвеченных next-узлов.
      </div>
      <div style="font-size:13px; opacity:0.8">
        NODE #${cell.id} · ${escapeHtml(cell.localKey.toUpperCase())}
      </div>
    </div>
  `;

  const actions = options.map((target, index) => ({
    label: `${index === 0 ? "TOP / MAIN" : "ALT / BRANCH"} · #${target.id}`,
    value: target.id,
    className: "btn btn--primary"
  }));

  const selectedTargetId = await app.modal.choose(
    "ROUTE FORK",
    body,
    actions,
    {
      locked: true,
      closeOnBackdrop: false,
      closeOnEscape: false
    }
  );

  app.state.pendingFork = null;

  const chosenCell = app.cellsById.get(selectedTargetId);
  app.addHistory(`Развилка #${cell.id}: выбран путь -> #${selectedTargetId} (${chosenCell?.localKey || "?"})`);
  app.audio.play("click");
  app.cinematics.show({
    kicker: "ROUTE LOCKED",
    title: `NEXT NODE #${selectedTargetId}`,
    subtitle: chosenCell?.localKey ? `Выбран маршрут ${chosenCell.localKey.toUpperCase()}.` : "Выбран новый путь.",
    tone: "route",
    duration: 2200
  });

  return selectedTargetId;
}

async function moveRelative(app, steps) {
  if (steps === 0) {
    return app.getCurrentCell();
  }

  const path = [];

  if (steps < 0) {
    const history = app.state.routeHistory;
    const uniquePath = [];

    let cursorIndex = history.length - 1;
    let remaining = Math.abs(steps);

    while (cursorIndex > 0 && remaining > 0) {
      const from = history[cursorIndex];
      const to = history[cursorIndex - 1];
      uniquePath.push([from, to]);
      cursorIndex -= 1;
      remaining -= 1;
    }

    path.push(...uniquePath);
  } else {
    let currentId = app.state.currentCellId;

    for (let i = 0; i < steps; i += 1) {
      const cell = app.cellsById.get(currentId);
      if (!cell?.links?.length) break;

      const nextId = cell.links[0];
      path.push([currentId, nextId]);
      currentId = nextId;
    }
  }

  await moveAlongPath(app, path, { recordEdges: false });
  return app.getCurrentCell();
}

async function moveAlongPath(app, path, { recordEdges }) {
  if (!path.length) return;

  app.camera.setMotion(true);

  for (const [from, to] of path) {
    const fromCell = app.cellsById.get(from);
    const toCell = app.cellsById.get(to);

    if (!toCell) continue;

    app.state.currentCellId = to;
    app.state.selectedCellId = to;
    app.state.routeHistory.push(to);

    if (recordEdges) {
      app.state.traversedEdges.push([from, to]);
    }

    if (fromCell && toCell && fromCell.zone !== toCell.zone) {
      if (!app.state.director.enteredZoneIds.includes(toCell.zone)) {
        app.state.director.enteredZoneIds.push(toCell.zone);

        // Director: init act (contract draft, reset per-act usage)
        await app.director?.ensureActInitialized?.(toCell.zone).catch(() => {});

        app.audio.play("boss");
        app.cinematics.show({
          kicker: `ACT ${toCell.zone}`,
          title: app.getZone(toCell.zone)?.name?.toUpperCase() || "UNKNOWN ZONE",
          subtitle: "Новый сектор маршрута активирован.",
          tone: "route",
          duration: 3000
        });
        await app.modal.alert(
          `ZONE ${toCell.zone}`,
          `
            <div style="display:flex; flex-direction:column; gap:8px">
              <div style="font-size:22px; font-family:var(--font-head); color:${escapeHtml(app.getZone(toCell.zone)?.theme || "#00f3ff")}">
                ${escapeHtml(app.getZone(toCell.zone)?.name?.toUpperCase() || "UNKNOWN ZONE")}
              </div>
              <div style="font-size:15px">
                Новый акт маршрута активирован.
              </div>
            </div>
          `,
          { autoCloseMs: 2800 }
        );
      }
    }

    app.audio.play("move");
    app.render({ smoothCamera: true });
    await app.fx.wait(280);
  }
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
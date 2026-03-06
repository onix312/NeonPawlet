// File: src/render/sidebar.js
export function renderSidebar(app) {
  renderSelectedInfo(app);
  renderTask(app);
  renderHistory(app);
  renderMiniRadar(app);
  renderMobileSheet(app);
}

function renderSelectedInfo(app) {
  const { ui } = app;
  const cell = app.getSelectedCell();
  const type = app.getCellType(cell.id);
  const details = app.getCellDetails(cell);

  ui.selectedStatus.textContent = details.statusLabel;
  ui.selectedCellNumber.textContent = `#${String(cell.id).padStart(3, "0")}`;
  ui.selectedTitle.textContent = details.title;
  ui.selectedGenre.innerHTML = `<i class="ri-price-tag-3-line"></i> ${escapeHtml(details.genre)}`;
  ui.selectedHours.innerHTML = `<i class="ri-time-line"></i> ${escapeHtml(details.hours)}`;
  ui.selectedDescription.textContent = details.description;
  ui.selectedTags.innerHTML = (details.tags || [])
    .map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`)
    .join("");
  ui.selectedEffect.textContent = details.effect;

  if (type === "game" || type === "boss") {
    const game = app.getGameForCell(cell.id);
    app.showCoverForGame(game);
  } else {
    app.showCoverFallback(details.title);
  }
}

function renderTask(app) {
  const { ui, state } = app;
  const currentCell = app.getCurrentCell();
  const zone = app.getZone(currentCell.zone);

  const director = app.director || null;
  const heat = director?.getHeat?.() ?? (app.state.director?.heat ?? 0);
  const laws = director?.getHeatLaws?.() ?? { blackout: false };
  const streak = app.state.director?.streak ?? 0;

  const keys = director?.getKeys?.(currentCell.zone) ?? Number(app.state.director?.act?.keysByZoneId?.[String(currentCell.zone)] || 0);
  const keysReq = 3;

  const contract = director?.getActiveContract?.(currentCell.zone) || app.state.director?.act?.contractByZoneId?.[String(currentCell.zone)] || null;

  const { totalTargets, clearedTargets, zoneTargets, clearedInZone } = computeProgress(app, currentCell.zone);

  const previewHtml = renderRoutePreview(app, currentCell.id, 5, { blackout: !!laws.blackout });

  if (state.pendingFork) {
    const fromCell = app.cellsById.get(state.pendingFork.fromCellId);

    ui.currentTask.innerHTML = `
      ${renderDirectorHud({ heat, streak, keys, keysReq, contract })}
      <div class="task-headline task-headline--fork">
        <span class="task-headline__kicker">FORK CONTROL</span>
        <span class="task-headline__sub">Оператор выбирает next node (панель есть и на карте).</span>
      </div>
      ${renderProgressBlocks({ clearedInZone, zoneTargets, clearedTargets, totalTargets })}
      <div class="task-preview">
        <div class="task-preview__title">FORK · NODE #${escapeHtml(fromCell?.id ?? "?")}</div>
        <div class="task-preview__empty">Открой модалку выбора развилки.</div>
      </div>
    `;
    return;
  }

  const taskCell = state.currentTaskCellId ? app.cellsById.get(state.currentTaskCellId) : null;
  if (taskCell && state.unresolved) {
    const game = app.getGameForCell(taskCell.id);
    const type = app.getCellType(taskCell.id);
    const cost = app.getSkipCost(game, type);

    ui.currentTask.innerHTML = `
      ${renderDirectorHud({ heat, streak, keys, keysReq, contract })}

      <div class="task-headline ${type === "boss" ? "task-headline--boss" : "task-headline--game"}">
        <span class="task-headline__kicker">${type === "boss" ? "BOSS OBJECTIVE" : "CURRENT OBJECTIVE"}</span>
        <span class="task-headline__title">${escapeHtml(game?.title || "UNKNOWN")}</span>
        <span class="task-headline__sub">Reward: ${escapeHtml(app.getRewardLabel(taskCell.id))} · Skip: ${cost} 🐾</span>
      </div>

      <div class="task-preview">
        <div class="task-preview__title">ROUTE PREVIEW ${laws.blackout ? "· BLACKOUT" : ""}</div>
        ${previewHtml}
      </div>

      ${renderProgressBlocks({ clearedInZone, zoneTargets, clearedTargets, totalTargets })}
    `;
    return;
  }

  ui.currentTask.innerHTML = `
    ${renderDirectorHud({ heat, streak, keys, keysReq, contract })}

    <div class="task-headline task-headline--idle">
      <span class="task-headline__kicker">ACT ${currentCell.zone}</span>
      <span class="task-headline__title">${escapeHtml(zone?.name?.toUpperCase() || "UNKNOWN ZONE")}</span>
      <span class="task-headline__sub">Пауза между ходами. Roll ready.</span>
    </div>

    <div class="task-preview">
      <div class="task-preview__title">ROUTE PREVIEW ${laws.blackout ? "· BLACKOUT" : ""}</div>
      ${previewHtml}
    </div>

    ${renderProgressBlocks({ clearedInZone, zoneTargets, clearedTargets, totalTargets })}
  `;
}

function renderDirectorHud({ heat, streak, keys, keysReq, contract }) {
  const h = clamp(Number(heat) || 0, 0, 100);
  const heatPct = Math.round(h);

  let contractLine = `<span style="opacity:0.85">NO CONTRACT</span>`;
  if (contract) {
    const status = String(contract.status || "active").toUpperCase();
    const goalTarget = Number(contract.goal?.target || 0);
    const prog = Number(contract.progress || 0);

    const color = status === "FAILED"
      ? "var(--neon-red)"
      : status === "COMPLETE"
        ? "var(--neon-green)"
        : "var(--neon-yellow)";

    contractLine = `
      <span style="color:${color}; font-weight:900">${escapeHtml(status)}</span>
      <span style="opacity:0.85">·</span>
      <span style="font-weight:900">${escapeHtml(contract.title || "CONTRACT")}</span>
      <span style="opacity:0.85">·</span>
      <span>${prog}/${goalTarget || "?"}</span>
    `;
  }

  return `
    <div class="task-progress">
      <div class="task-progress__row">
        <span>HEAT</span>
        <span>${heatPct}/100</span>
      </div>
      <div class="bar"><div class="bar__fill" style="width:${heatPct}%"></div></div>

      <div class="task-progress__row task-progress__row--muted" style="margin-top:10px">
        <span>STREAK</span>
        <span>${Number(streak) || 0}</span>
      </div>

      <div class="task-progress__row task-progress__row--muted">
        <span>KEYS (ACT)</span>
        <span>${Number(keys) || 0}/${Number(keysReq) || 3}</span>
      </div>

      <div class="task-progress__row task-progress__row--muted" style="justify-content:flex-start; gap:8px">
        <span>CONTRACT</span>
        <span>${contractLine}</span>
      </div>
    </div>
  `;
}

function renderProgressBlocks({ clearedInZone, zoneTargets, clearedTargets, totalTargets }) {
  return `
    <div class="task-progress">
      <div class="task-progress__row">
        <span>ACT PROGRESS</span>
        <span>${clearedInZone}/${zoneTargets}</span>
      </div>
      ${renderBar(clearedInZone, zoneTargets)}
      <div class="task-progress__row task-progress__row--muted">
        <span>SEASON PROGRESS</span>
        <span>${clearedTargets}/${totalTargets}</span>
      </div>
      ${renderBar(clearedTargets, totalTargets)}
    </div>
  `;
}

function computeProgress(app, zoneId) {
  const targetCellIds = app.board.cells
    .filter((cell) => {
      const type = app.getCellType(cell.id);
      return type === "game" || type === "boss";
    })
    .map((cell) => cell.id);

  const totalTargets = targetCellIds.length;
  const clearedTargets = targetCellIds.filter((id) => app.state.clearedCellIds.includes(id)).length;

  const zoneTargetIds = app.board.cells
    .filter((cell) => cell.zone === zoneId)
    .filter((cell) => {
      const type = app.getCellType(cell.id);
      return type === "game" || type === "boss";
    })
    .map((cell) => cell.id);

  const zoneTargets = zoneTargetIds.length;
  const clearedInZone = zoneTargetIds.filter((id) => app.state.clearedCellIds.includes(id)).length;

  return {
    totalTargets,
    clearedTargets,
    zoneTargets,
    clearedInZone
  };
}

function renderRoutePreview(app, startCellId, maxSteps = 5, { blackout = false } = {}) {
  const start = app.cellsById.get(startCellId);
  if (!start) return `<div class="task-preview__empty">NO SIGNAL</div>`;

  const items = [];
  let cursor = start;

  for (let step = 1; step <= maxSteps; step += 1) {
    if (!cursor?.links?.length) break;

    if (cursor.links.length > 1) {
      const options = cursor.links
        .map((id) => app.cellsById.get(id))
        .filter(Boolean)
        .slice(0, 2)
        .map((cell, idx) => {
          const label = idx === 0 ? "A" : "B";
          const details = app.getCellDetails(cell);
          const type = app.getCellType(cell.id);
          const txt = blackout ? compactPreviewLabel(details, type) : details.title;

          return `
            <div class="task-preview__item task-preview__item--fork">
              <span class="task-preview__badge">${label}</span>
              <span class="task-preview__text">
                <strong>#${String(cell.id).padStart(3, "0")}</strong> · ${escapeHtml(txt)}
              </span>
            </div>
          `;
        })
        .join("");

      items.push(`
        <div class="task-preview__fork">
          <div class="task-preview__fork-title">FORK @ #${String(cursor.id).padStart(3, "0")}</div>
          ${options || `<div class="task-preview__empty">NO OPTIONS</div>`}
        </div>
      `);
      break;
    }

    const nextId = cursor.links[0];
    const nextCell = app.cellsById.get(nextId);
    if (!nextCell) break;

    const details = app.getCellDetails(nextCell);
    const type = app.getCellType(nextCell.id);

    const label = blackout
      ? compactPreviewLabel(details, type)
      : (step <= 2 ? details.title : compactPreviewLabel(details, type));

    items.push(`
      <div class="task-preview__item">
        <span class="task-preview__badge">${step}</span>
        <span class="task-preview__text">
          <strong>#${String(nextCell.id).padStart(3, "0")}</strong> · ${escapeHtml(label)}
        </span>
      </div>
    `);

    cursor = nextCell;
  }

  if (!items.length) return `<div class="task-preview__empty">NO NEXT NODES</div>`;
  return items.join("");
}

function compactPreviewLabel(details, type) {
  const status = String(details?.statusLabel || "").trim() || String(type || "").toUpperCase();
  const genre = String(details?.genre || "").trim();

  if (type === "game" || type === "boss") {
    return genre ? `${status} · ${genre}` : status;
  }

  return status;
}

function renderBar(value, max) {
  const safeMax = Math.max(1, Number(max) || 1);
  const safeVal = clamp(Number(value) || 0, 0, safeMax);
  const pct = Math.round((safeVal / safeMax) * 100);
  return `
    <div class="bar">
      <div class="bar__fill" style="width:${pct}%"></div>
    </div>
  `;
}

function renderHistory(app) {
  app.ui.history.innerHTML = [...app.state.history]
    .reverse()
    .slice(0, 50)
    .map((item) => `
      <div class="history-item">
        <time>${escapeHtml(item.time)}</time>
        <span>${escapeHtml(item.text)}</span>
      </div>
    `)
    .join("");
}

function renderMiniRadar(app) {
  const canvas = app.ui.miniRadarCanvas;
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const rect = canvas.getBoundingClientRect();
  const cssWidth = Math.max(1, Math.round(rect.width || canvas.clientWidth || 126));
  const cssHeight = Math.max(1, Math.round(rect.height || canvas.clientHeight || 82));

  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const targetW = Math.floor(cssWidth * dpr);
  const targetH = Math.floor(cssHeight * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  ctx.fillStyle = "rgba(4,8,14,0.92)";
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  const pad = 6;
  const scale = Math.min(
    (cssWidth - pad * 2) / app.board.width,
    (cssHeight - pad * 2) / app.board.height
  );

  const ox = (cssWidth - app.board.width * scale) / 2;
  const oy = (cssHeight - app.board.height * scale) / 2;

  const currentZoneId = app.getCurrentCell().zone;

  for (const zone of app.board.zones) {
    const bounds = app.zoneBounds.get(zone.id);
    if (!bounds) continue;

    ctx.strokeStyle = zone.id === currentZoneId
      ? hexToRgba(zone.theme, 0.95)
      : hexToRgba(zone.theme, 0.52);
    ctx.lineWidth = zone.id === currentZoneId ? 1.6 : 1;

    ctx.strokeRect(
      ox + bounds.x * scale,
      oy + bounds.y * scale,
      bounds.width * scale,
      bounds.height * scale
    );
  }

  const traversed = new Set(app.state.traversedEdges.map(([from, to]) => `${from}->${to}`));

  for (const cell of app.board.cells) {
    for (const targetId of cell.links) {
      const target = app.cellsById.get(targetId);
      if (!target) continue;

      const key = `${cell.id}->${target.id}`;
      const isVisited = traversed.has(key);

      ctx.strokeStyle = isVisited ? "rgba(0,243,255,0.8)" : "rgba(148,163,184,0.2)";
      ctx.lineWidth = isVisited ? 1.4 : 1;

      ctx.beginPath();
      ctx.moveTo(ox + cell.x * scale, oy + cell.y * scale);
      ctx.lineTo(ox + target.x * scale, oy + target.y * scale);
      ctx.stroke();
    }
  }

  const selectedCell = app.getSelectedCell();
  const currentCell = app.getCurrentCell();

  ctx.fillStyle = "rgba(252,238,10,0.95)";
  ctx.beginPath();
  ctx.arc(ox + selectedCell.x * scale, oy + selectedCell.y * scale, 2.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(0,243,255,1)";
  ctx.beginPath();
  ctx.arc(ox + currentCell.x * scale, oy + currentCell.y * scale, 3.2, 0, Math.PI * 2);
  ctx.fill();
}

function renderMobileSheet(app) {
  const { ui, state } = app;

  const selectedCell = app.getSelectedCell();
  const details = app.getCellDetails(selectedCell);

  ui.mobileSheetStatus.textContent = details.statusLabel;
  ui.mobileSheetCell.textContent = `#${String(selectedCell.id).padStart(3, "0")}`;
  ui.mobileSheetTitle.textContent = details.title;
  ui.mobileSheetMeta.textContent = `${details.genre} · ${details.hours}`;
  ui.mobileSheetDesc.textContent = details.description;
  ui.mobileSheetEffect.textContent = details.effect;

  if (state.pendingFork) {
    ui.mobileSheetTask.textContent = `FORK CONTROL · options: ${state.pendingFork.options.join(", ")}`;
  } else if (state.currentTaskCellId && state.unresolved) {
    const taskCell = app.cellsById.get(state.currentTaskCellId);
    const game = app.getGameForCell(taskCell.id);
    ui.mobileSheetTask.textContent = `CURRENT OBJECTIVE · ${game?.title || "UNKNOWN"}`;
  } else {
    const currentZone = app.getZone(app.getCurrentCell().zone);
    const heat = app.director?.getHeat?.() ?? (app.state.director?.heat ?? 0);
    const keys = app.director?.getKeys?.(app.getCurrentCell().zone) ?? 0;
    ui.mobileSheetTask.textContent = `ZONE · ${currentZone?.name || "UNKNOWN"} · heat ${heat} · keys ${keys}/3`;
  }

  const open = !!state.uiFlags.mobileSheetOpen;
  ui.mobileSheet.classList.toggle("hidden", !open);
  ui.mobileSheetBackdrop.classList.toggle("hidden", !open);
  ui.mobileSheet.classList.toggle("is-open", open);
  ui.mobileSheet.setAttribute("aria-hidden", open ? "false" : "true");
}

function hexToRgba(hex, alpha) {
  const normalized = String(hex || "").replace("#", "").trim();
  if (normalized.length !== 6) {
    return `rgba(0,243,255,${alpha})`;
  }

  const intValue = Number.parseInt(normalized, 16);
  const r = (intValue >> 16) & 255;
  const g = (intValue >> 8) & 255;
  const b = intValue & 255;

  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
// File: src/render/board.js
import { ICONS } from "../config.js";
import { buildEdgePath, getEdgeKind } from "../logic/board.js";

export function renderBoard(app, options = {}) {
  const { ui, board, state } = app;
  const currentCell = app.getCurrentCell();
  const selectedCell = app.getSelectedCell();

  const traversed = new Set(state.traversedEdges.map(([from, to]) => `${from}->${to}`));
  const lastEdgeKey = state.traversedEdges.length
    ? `${state.traversedEdges[state.traversedEdges.length - 1][0]}->${state.traversedEdges[state.traversedEdges.length - 1][1]}`
    : null;

  const nextCells = new Set(currentCell.links || []);
  const isFollow = app.camera.getEffectiveFollow();

  const svgParts = [];

  // defs (gradients + markers only)
  const defs = [];

  for (const zone of board.zones) {
    defs.push(`
      <linearGradient id="zoneGrad-${zone.id}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${escapeAttr(zone.theme)}" stop-opacity="0.14"></stop>
        <stop offset="55%" stop-color="${escapeAttr(zone.theme)}" stop-opacity="0.06"></stop>
        <stop offset="100%" stop-color="#000000" stop-opacity="0.10"></stop>
      </linearGradient>
    `);
  }

  defs.push(buildArrowMarkerDef("arrowCyan", "rgba(0,243,255,0.95)"));
  defs.push(buildArrowMarkerDef("arrowPink", "rgba(255,0,85,0.98)"));
  defs.push(buildArrowMarkerDef("arrowYellow", "rgba(252,238,10,0.98)"));

  svgParts.push(`<defs>${defs.join("")}</defs>`);

  // ZONE ISLANDS
  for (const zone of board.zones) {
    const rawBounds = app.zoneBounds.get(zone.id);
    if (!rawBounds) continue;

    const isCurrentZone = zone.id === currentCell.zone;
    const bounds = expandBounds(rawBounds, isCurrentZone ? 28 : 22);

    const cut = zone.id % 2 === 0 ? 28 : 22;
    const path = buildHudPanelPath(bounds.x, bounds.y, bounds.width, bounds.height, cut);

    svgParts.push(`
      <g class="zone zone--${zone.id} ${isCurrentZone ? "is-current" : ""}">
        <path
          class="zone-bg"
          d="${path}"
          fill="url(#zoneGrad-${zone.id})"
          opacity="${isCurrentZone ? 0.18 : isFollow ? 0.06 : 0.10}"
        ></path>

        <path
          class="zone-frame zone-frame--${zone.id}"
          d="${path}"
          stroke="${escapeAttr(zone.theme)}"
          opacity="${isCurrentZone ? 0.92 : isFollow ? 0.14 : 0.34}"
          vector-effect="non-scaling-stroke"
        ></path>
    `);

    if (isCurrentZone) {
      const labelX = bounds.x + 26;
      const labelY = bounds.y + 34;

      svgParts.push(`
        <text class="zone-kicker" x="${labelX}" y="${labelY}">
          ACT ${zone.id}
        </text>
        <text
          class="zone-title"
          x="${labelX}"
          y="${labelY + 22}"
          fill="${escapeAttr(zone.theme)}"
        >
          ${escapeHtml(zone.name.toUpperCase())}
        </text>
      `);
    }

    svgParts.push(`</g>`);
  }

  // FORK PANEL ON MAP
  if (app.state.pendingFork?.fromCellId) {
    const fromCell = app.cellsById.get(app.state.pendingFork.fromCellId);
    const optIds = Array.isArray(app.state.pendingFork.options) ? app.state.pendingFork.options : [];
    const optCells = optIds.map((id) => app.cellsById.get(id)).filter(Boolean);

    if (fromCell && optCells.length) {
      svgParts.push(buildForkHud(fromCell, optCells));
    }
  }

  // EDGES
  for (const cell of board.cells) {
    for (const targetId of cell.links) {
      const target = app.cellsById.get(targetId);
      if (!target) continue;

      const key = `${cell.id}->${target.id}`;
      const edgeKind = getEdgeKind(cell, target);

      const isVisited = traversed.has(key);
      const isLast = lastEdgeKey === key;
      const isNext = cell.id === currentCell.id && nextCells.has(target.id);

      const d = buildEdgePath(cell, target);

      let stroke = "rgba(148,163,184,0.22)";
      let width = edgeKind === "branch" ? 3 : edgeKind === "transition" ? 5 : 4;
      let opacity = edgeKind === "branch" ? 0.28 : 0.55;
      let dash = edgeKind === "branch" ? "10 10" : "";

      if (edgeKind === "transition") {
        stroke = "rgba(255,0,85,0.60)";
        opacity = 0.9;
      }

      if (isVisited) {
        stroke = "rgba(0,243,255,0.95)";
        opacity = 0.95;
        dash = "";
        width = Math.max(width, 4);
      }

      if (isLast) {
        stroke = "rgba(255,0,85,0.98)";
        opacity = 1;
        dash = "";
        width = Math.max(width, 5);
      }

      if (isNext) {
        stroke = "rgba(252,238,10,0.98)";
        opacity = 1;
        dash = "12 12";
        width = Math.max(width, 5);
      }

      const classes = ["edge", `edge--${edgeKind}`];
      if (isVisited) classes.push("is-visited");
      if (isLast) classes.push("is-last");
      if (isNext) classes.push("is-next");

      const needsDouble = isVisited || isLast || isNext;

      if (needsDouble) {
        const underWidth = width + 6;

        svgParts.push(`
          <path
            class="${classes.join(" ")} edge-under"
            d="${d}"
            stroke="rgba(0,0,0,0.55)"
            stroke-width="${underWidth}"
            opacity="0.66"
            vector-effect="non-scaling-stroke"
          ></path>
        `);

        const marker = isLast
          ? "url(#arrowPink)"
          : isNext
            ? "url(#arrowYellow)"
            : "url(#arrowCyan)";

        svgParts.push(`
          <path
            class="${classes.join(" ")} edge-over"
            d="${d}"
            stroke="${stroke}"
            stroke-width="${width}"
            opacity="${opacity}"
            ${dash ? `stroke-dasharray="${dash}"` : ""}
            marker-end="${marker}"
            vector-effect="non-scaling-stroke"
          ></path>
        `);
      } else {
        svgParts.push(`
          <path
            class="${classes.join(" ")}"
            d="${d}"
            stroke="${stroke}"
            stroke-width="${width}"
            opacity="${opacity}"
            ${dash ? `stroke-dasharray="${dash}"` : ""}
            vector-effect="non-scaling-stroke"
          ></path>
        `);
      }
    }
  }

  ui.boardSvg.innerHTML = svgParts.join("");
  ui.boardNodes.innerHTML = "";

  // NODES
  const fragment = document.createDocumentFragment();

  for (const cell of board.cells) {
    const type = app.getCellType(cell.id);
    const zone = app.getZone(cell.zone);

    const node = document.createElement("button");
    node.type = "button";

    const isCurrent = cell.id === currentCell.id;
    const isSelected = cell.id === selectedCell.id;

    node.className = [
      "node",
      `node--${type}`,
      isCurrent ? "node--current" : "",
      isSelected ? "node--selected" : ""
    ].filter(Boolean).join(" ");

    node.dataset.shape = zone?.display?.nodeShape || "hex";
    node.style.left = `${cell.x}px`;
    node.style.top = `${cell.y}px`;
    node.style.padding = "0";
    node.style.setProperty("--zone-color", zone?.theme || "#00f3ff");

    if (app.state.clearedCellIds.includes(cell.id)) node.classList.add("is-cleared");
    if (app.state.skippedCellIds.includes(cell.id)) node.classList.add("is-skipped");
    if (nextCells.has(cell.id)) node.classList.add("is-next");
    if (app.state.pendingFork?.options?.includes(cell.id)) node.classList.add("is-fork");

    const isImportant = isCurrent
      || isSelected
      || nextCells.has(cell.id)
      || app.state.pendingFork?.options?.includes(cell.id)
      || app.state.pendingFork?.fromCellId === cell.id;

    if (!isImportant) node.classList.add("is-inactive");

    if (isFollow) {
      const dist = Math.hypot(cell.x - currentCell.x, cell.y - currentCell.y);
      if (dist > 560 && !isImportant) node.classList.add("is-far");
      else if (dist > 360 && !isImportant) node.classList.add("is-muted");
    }

    node.innerHTML = `
      <span class="node__id">${cell.id}</span>
      <span class="node__badge" aria-hidden="true"><i class="${ICONS[type] || ICONS.game}"></i></span>
    `;

    node.addEventListener("click", () => {
      app.state.selectedCellId = cell.id;
      app.audio.play("click");

      const isMobile = window.matchMedia("(max-width: 980px)").matches;
      if (isMobile && cell.id === app.state.currentCellId) {
        app.state.uiFlags.mobileSheetOpen = true;
      }

      app.render({ smoothCamera: true });
    });

    fragment.appendChild(node);
  }

  ui.boardNodes.appendChild(fragment);

  ui.pawn.style.left = `${currentCell.x}px`;
  ui.pawn.style.top = `${currentCell.y}px`;

  if (!options.skipCamera) {
    app.camera.update({ smooth: options.smoothCamera !== false });
  }
}

function buildArrowMarkerDef(id, color) {
  return `
    <marker id="${id}" viewBox="0 0 10 10" refX="8.6" refY="5"
      markerUnits="strokeWidth" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M 0 0 L 10 5 L 0 10 L 2.2 5 Z" fill="${color}"></path>
    </marker>
  `;
}

function buildForkHud(fromCell, optionCells) {
  const panelW = 220;
  const panelH = 84;

  const px = Math.round(fromCell.x + 34);
  const py = Math.round(fromCell.y - 64);

  const x0 = px;
  const y0 = py;
  const x1 = px + panelW;
  const y1 = py + panelH;
  const cut = 14;

  const panelPath = [
    `M ${x0 + cut} ${y0}`,
    `L ${x1 - cut} ${y0}`,
    `L ${x1} ${y0 + cut}`,
    `L ${x1} ${y1 - cut}`,
    `L ${x1 - cut} ${y1}`,
    `L ${x0 + cut} ${y1}`,
    `L ${x0} ${y1 - cut}`,
    `L ${x0} ${y0 + cut}`,
    "Z"
  ].join(" ");

  const parts = [];

  optionCells.slice(0, 2).forEach((opt, idx) => {
    const label = idx === 0 ? "A" : "B";
    const color = idx === 0 ? "rgba(252,238,10,0.95)" : "rgba(255,255,255,0.82)";

    parts.push(`
      <path
        d="M ${Math.round(fromCell.x)} ${Math.round(fromCell.y)} L ${Math.round(opt.x)} ${Math.round(opt.y)}"
        stroke="${color}"
        stroke-width="2"
        opacity="0.35"
        vector-effect="non-scaling-stroke"
        stroke-dasharray="8 10"
      ></path>
    `);

    const tx = x0 + 16;
    const ty = y0 + 44 + idx * 18;
    parts.push(`
      <text x="${tx}" y="${ty}" fill="${color}" font-size="13" font-family="Orbitron, sans-serif" font-weight="900">
        ${label} → #${opt.id}
      </text>
    `);
  });

  return `
    <g class="fork-hud">
      ${parts.join("")}

      <path d="${panelPath}"
        fill="rgba(0,0,0,0.72)"
        stroke="rgba(252,238,10,0.85)"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
      ></path>

      <text x="${x0 + 16}" y="${y0 + 24}"
        fill="rgba(252,238,10,0.95)"
        font-size="12"
        font-family="Orbitron, sans-serif"
        font-weight="900"
        letter-spacing="2"
      >FORK</text>

      <text x="${x0 + 86}" y="${y0 + 24}"
        fill="rgba(255,255,255,0.72)"
        font-size="11"
        font-family="Orbitron, sans-serif"
        font-weight="700"
      >NODE #${fromCell.id}</text>
    </g>
  `;
}

function buildHudPanelPath(x, y, width, height, cut = 24) {
  const c = clamp(cut, 10, Math.min(width, height) * 0.22);
  const x0 = x;
  const y0 = y;
  const x1 = x + width;
  const y1 = y + height;

  return [
    `M ${x0 + c} ${y0}`,
    `L ${x1 - c} ${y0}`,
    `L ${x1} ${y0 + c}`,
    `L ${x1} ${y1 - c}`,
    `L ${x1 - c} ${y1}`,
    `L ${x0 + c} ${y1}`,
    `L ${x0} ${y1 - c}`,
    `L ${x0} ${y0 + c}`,
    "Z"
  ].join(" ");
}

function expandBounds(bounds, pad) {
  const p = Number(pad) || 0;
  return {
    x: bounds.x - p,
    y: bounds.y - p,
    width: bounds.width + p * 2,
    height: bounds.height + p * 2
  };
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

function escapeAttr(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
// File: src/logic/board.js
export function buildBoard(mapConfig) {
  const zonesInput = Array.isArray(mapConfig?.zones) ? mapConfig.zones : [];

  // Stable layout seed (deterministic jitter + routing, no flicker between refreshes).
  const layoutSeed = String(
    mapConfig?.layoutSeed
      ?? `${String(mapConfig?.mapName || "Neon Pawtlet")}|v${Number(mapConfig?.version ?? 1)}`
  );

  const gridLayout = createTwoColumnZoneLayout({
    zones: zonesInput,
    boardWidthHint: Number(mapConfig?.board?.width ?? 1280)
  });

  const cells = [];
  const zones = [];
  let globalId = 1;

  for (let i = 0; i < zonesInput.length; i += 1) {
    const zoneConfig = zonesInput[i];
    const origin =
      gridLayout.originsByZoneId.get(Number(zoneConfig.id))
      || zoneConfig.origin
      || { x: 0, y: 0 };

    const zone = buildZone(
      {
        ...zoneConfig,
        origin,
        layoutSeed
      },
      globalId
    );

    globalId += zone.cells.length;

    cells.push(...zone.cells);
    zones.push(zone.meta);
  }

  const cellsById = new Map(cells.map((cell) => [cell.id, cell]));

  // Connect zones in the declared order (robust even if zone.id is not sequential)
  for (let i = 0; i < zones.length - 1; i += 1) {
    const current = zones[i];
    const next = zones[i + 1];
    const exitCell = cellsById.get(current.exitId);

    if (exitCell && next?.entryId) {
      if (!exitCell.links.includes(next.entryId)) {
        exitCell.links.push(next.entryId);
      }
    }
  }

  return {
    width: gridLayout.board.width,
    height: gridLayout.board.height,
    cells,
    zones
  };
}

export function buildZone(zoneConfig, startId) {
  const rng = createRng(`${String(zoneConfig?.layoutSeed || "NP")}|ZONE:${Number(zoneConfig?.id ?? 1)}`);

  const cells = [];
  const keyMap = {};
  const main = [];
  const branchA = [];
  const branchB = [];

  for (let i = 0; i < GEOMETRY.mainCount; i += 1) main.push(startId + i);
  for (let i = 0; i < GEOMETRY.branchCount; i += 1) branchA.push(startId + GEOMETRY.mainCount + i);
  for (let i = 0; i < GEOMETRY.branchCount; i += 1) branchB.push(startId + GEOMETRY.mainCount + GEOMETRY.branchCount + i);

  // --- MAIN TRACK: grid placement, snake order (m1..m28 preserved) ---
  const flipX = rng() > 0.5;
  const flipY = rng() > 0.5;

  const gridPath = createSnakeGridPath(GEOMETRY.mainCols, GEOMETRY.mainRows); // length == 28

  for (let i = 0; i < main.length; i += 1) {
    const point = gridPath[i];
    const rawCol = flipX ? (GEOMETRY.mainCols - 1 - point.col) : point.col;
    const rawRow = flipY ? (GEOMETRY.mainRows - 1 - point.row) : point.row;

    const baseX = zoneConfig.origin.x + GEOMETRY.originOffsetX + rawCol * GEOMETRY.colStep;
    const baseY = zoneConfig.origin.y + GEOMETRY.originOffsetY + rawRow * GEOMETRY.rowStep;

    const x = Math.round(baseX + (rng() * 2 - 1) * GEOMETRY.jitterX);
    const y = Math.round(baseY + (rng() * 2 - 1) * GEOMETRY.jitterY);

    const key = `m${i + 1}`;
    keyMap[key] = main[i];

    cells.push({
      id: main[i],
      zone: zoneConfig.id,
      localKey: key,
      x,
      y,
      links: []
    });
  }

  // --- BRANCHES: detours between anchors with perpendicular offset ---
  const cellByLocal = new Map(cells.map((cell) => [cell.localKey, cell]));
  const m8 = cellByLocal.get("m8");
  const m12 = cellByLocal.get("m12");
  const m18 = cellByLocal.get("m18");
  const m22 = cellByLocal.get("m22");

  const buildDetour = (fromCell, toCell, branchIds, prefix) => {
    if (!fromCell || !toCell) {
      const fallbackBase = cellByLocal.get("m1") || cells[0];
      for (let i = 0; i < branchIds.length; i += 1) {
        const key = `${prefix}${i + 1}`;
        keyMap[key] = branchIds[i];
        cells.push({
          id: branchIds[i],
          zone: zoneConfig.id,
          localKey: key,
          x: Math.round(fallbackBase.x + (i + 1) * (GEOMETRY.colStep * 0.75)),
          y: Math.round(fallbackBase.y + GEOMETRY.branchOffset),
          links: []
        });
      }
      return;
    }

    const dx = toCell.x - fromCell.x;
    const dy = toCell.y - fromCell.y;
    const len = Math.max(1, Math.hypot(dx, dy));

    let px = -dy / len;
    let py = dx / len;

    const sign = rng() > 0.5 ? 1 : -1;
    px *= sign;
    py *= sign;

    for (let i = 0; i < branchIds.length; i += 1) {
      const t = (i + 1) / (branchIds.length + 1);

      const onLineX = lerp(fromCell.x, toCell.x, t);
      const onLineY = lerp(fromCell.y, toCell.y, t);

      const stagger = (i % 2 === 0 ? 1 : -1) * GEOMETRY.branchStagger;
      const offset = GEOMETRY.branchOffset + stagger;

      const x = Math.round(onLineX + px * offset + (rng() * 2 - 1) * GEOMETRY.branchJitter);
      const y = Math.round(onLineY + py * offset + (rng() * 2 - 1) * GEOMETRY.branchJitter);

      const key = `${prefix}${i + 1}`;
      keyMap[key] = branchIds[i];

      cells.push({
        id: branchIds[i],
        zone: zoneConfig.id,
        localKey: key,
        x,
        y,
        links: []
      });
    }
  };

  buildDetour(m8, m12, branchA, "a");
  buildDetour(m18, m22, branchB, "b");

  // --- COLLISION AVOIDANCE ---
  resolveNodeCollisions(cells, {
    minDist: GEOMETRY.minNodeDist,
    iterations: GEOMETRY.relaxIterations,
    springToBase: 0.16,
    finalRepelIterations: 4
  });

  // --- LINKS: keep original topology 1:1 ---
  const cellById = new Map(cells.map((cell) => [cell.id, cell]));
  const link = (from, to) => {
    const cell = cellById.get(from);
    if (cell) cell.links.push(to);
  };

  for (let i = 0; i < GEOMETRY.mainCount - 1; i += 1) {
    link(main[i], main[i + 1]);
  }

  const m = (idx) => main[idx - 1];
  const a = (idx) => branchA[idx - 1];
  const b = (idx) => branchB[idx - 1];

  if (cellById.get(m(8))) cellById.get(m(8)).links = [m(9), a(1)];
  link(a(1), a(2));
  link(a(2), a(3));
  link(a(3), a(4));
  link(a(4), m(12));

  if (cellById.get(m(18))) cellById.get(m(18)).links = [m(19), b(1)];
  link(b(1), b(2));
  link(b(2), b(3));
  link(b(3), b(4));
  link(b(4), m(22));

  return {
    cells,
    meta: {
      id: zoneConfig.id,
      name: zoneConfig.name,
      theme: zoneConfig.theme,
      preferred: zoneConfig.preferred,
      display: zoneConfig.display,
      entryId: main[0],
      exitId: main[GEOMETRY.mainCount - 1],
      keyMap
    }
  };
}

export function createCellsById(board) {
  return new Map(board.cells.map((cell) => [cell.id, cell]));
}

export function createZoneBoundsMap(board, pad = 52) {
  const boundsMap = new Map();
  const zoneToCells = new Map(board.zones.map((zone) => [zone.id, []]));

  for (const cell of board.cells) {
    zoneToCells.get(cell.zone)?.push(cell);
  }

  for (const zone of board.zones) {
    const cells = zoneToCells.get(zone.id) || [];
    if (!cells.length) {
      boundsMap.set(zone.id, { x: 0, y: 0, width: board.width, height: board.height });
      continue;
    }

    const xs = cells.map((cell) => cell.x);
    const ys = cells.map((cell) => cell.y);

    const minX = Math.floor(Math.min(...xs) - pad);
    const maxX = Math.ceil(Math.max(...xs) + pad);
    const minY = Math.floor(Math.min(...ys) - pad);
    const maxY = Math.ceil(Math.max(...ys) + pad);

    boundsMap.set(zone.id, {
      x: minX,
      y: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY)
    });
  }

  return boundsMap;
}

/**
 * RGG-like "roads" routing:
 * - orthogonal (Manhattan)
 * - lane offsets for main/branch/transition
 * - small "stubs" to look like road plugs into node
 */
export function buildEdgePath(fromCell, toCell) {
  const x0 = Math.round(fromCell.x);
  const y0 = Math.round(fromCell.y);
  const x1 = Math.round(toCell.x);
  const y1 = Math.round(toCell.y);

  const dx = x1 - x0;
  const dy = y1 - y0;

  if (dx === 0 || dy === 0) {
    return `M ${x0} ${y0} L ${x1} ${y1}`;
  }

  const kind = getEdgeKind(fromCell, toCell);

  const baseLane =
    kind === "transition" ? ROUTING.laneTransition
      : kind === "branch" ? ROUTING.laneBranch
        : ROUTING.laneMain;

  const sign = stableSign(fromCell.id, toCell.id, kind);
  const lane = baseLane * sign;
  const variance = stableSmallOffset(fromCell.id, toCell.id, kind, ROUTING.laneVariance);

  const horizontalFirst = Math.abs(dx) >= Math.abs(dy);

  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;

  const stubH = clamp(ROUTING.stub, 10, Math.max(10, Math.floor(Math.abs(dx) / 2) - 2));
  const stubV = clamp(ROUTING.stub, 10, Math.max(10, Math.floor(Math.abs(dy) / 2) - 2));

  if (horizontalFirst) {
    const startX = x0 + sx * stubH;
    const endX = x1 - sx * stubH;

    const yLane0 = y0 + lane + variance;
    const yLane1 = y1 + lane + variance;

    const midX = Math.round((startX + endX) / 2);

    return [
      `M ${x0} ${y0}`,
      `L ${startX} ${y0}`,
      `L ${startX} ${yLane0}`,
      `L ${midX} ${yLane0}`,
      `L ${midX} ${yLane1}`,
      `L ${endX} ${yLane1}`,
      `L ${endX} ${y1}`,
      `L ${x1} ${y1}`
    ].join(" ");
  }

  const startY = y0 + sy * stubV;
  const endY = y1 - sy * stubV;

  const xLane0 = x0 + lane + variance;
  const xLane1 = x1 + lane + variance;

  const midY = Math.round((startY + endY) / 2);

  return [
    `M ${x0} ${y0}`,
    `L ${x0} ${startY}`,
    `L ${xLane0} ${startY}`,
    `L ${xLane0} ${midY}`,
    `L ${xLane1} ${midY}`,
    `L ${xLane1} ${endY}`,
    `L ${x1} ${endY}`,
    `L ${x1} ${y1}`
  ].join(" ");
}

export function getEdgeKind(fromCell, toCell) {
  if (!fromCell || !toCell) return "main";
  if (fromCell.zone !== toCell.zone) return "transition";
  if (isBranchKey(fromCell.localKey) || isBranchKey(toCell.localKey)) return "branch";
  return "main";
}

export function getStructuralCellType(board, cell) {
  const isFirstZone = cell.zone === 1;
  const isLastZone = cell.zone === board.zones.length;

  if (isFirstZone && cell.localKey === "m1") return "start";
  if (!isLastZone && cell.localKey === "m27") return "boss_gate";
  if (!isLastZone && cell.localKey === "m28") return "boss";
  if (isLastZone && cell.localKey === "m26") return "boss_gate";
  if (isLastZone && cell.localKey === "m27") return "boss";
  if (isLastZone && cell.localKey === "m28") return "finish";

  return "game";
}

export function isMainKey(localKey = "") {
  return localKey.startsWith("m");
}

export function isBranchKey(localKey = "") {
  return localKey.startsWith("a") || localKey.startsWith("b");
}

export function getZoneById(board, zoneId) {
  return board.zones.find((zone) => zone.id === zoneId) || null;
}

function createTwoColumnZoneLayout({ zones, boardWidthHint }) {
  const zoneCount = zones.length;
  const cols = 2;
  const rows = Math.ceil(zoneCount / cols);

  const marginX = 120;
  const marginY = 108;
  const gapX = 210;
  const gapY = 210;

  const zoneBlock = estimateZoneBlockSize();

  const requiredWidth = marginX * 2 + cols * zoneBlock.width + (cols - 1) * gapX;
  const requiredHeight = marginY * 2 + rows * zoneBlock.height + (rows - 1) * gapY;

  const width = Math.max(
    1280,
    Number.isFinite(boardWidthHint) ? boardWidthHint : 0,
    requiredWidth
  );

  const height = Math.max(980, requiredHeight);

  const originsByZoneId = new Map();

  for (let i = 0; i < zoneCount; i += 1) {
    const zone = zones[i];
    const zoneId = Number(zone?.id);

    const row = Math.floor(i / cols);
    const col = i % cols;

    const baseX = Math.round(marginX + col * (zoneBlock.width + gapX));
    const baseY = Math.round(marginY + row * (zoneBlock.height + gapY));

    originsByZoneId.set(zoneId, { x: baseX, y: baseY });
  }

  return {
    board: { width, height },
    originsByZoneId
  };
}

function estimateZoneBlockSize() {
  const mainWidth = GEOMETRY.originOffsetX * 2 + (GEOMETRY.mainCols - 1) * GEOMETRY.colStep;
  const mainHeight = GEOMETRY.originOffsetY * 2 + (GEOMETRY.mainRows - 1) * GEOMETRY.rowStep;

  const extraX = 300; // room for lanes + detours
  const extraY = 340;

  return {
    width: Math.round(mainWidth + extraX),
    height: Math.round(mainHeight + extraY)
  };
}

function createSnakeGridPath(cols, rows) {
  const points = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const col = r % 2 === 0 ? c : (cols - 1 - c);
      points.push({ col, row: r });
    }
  }
  return points;
}

function resolveNodeCollisions(
  cells,
  {
    minDist = 70,
    iterations = 6,
    springToBase = 0.18,
    finalRepelIterations = 3
  } = {}
) {
  if (!Array.isArray(cells) || cells.length < 2) return;

  const base = new Map(cells.map((cell) => [cell.id, { x: cell.x, y: cell.y }]));
  const minDistSq = Math.max(1, minDist) ** 2;

  const repelPass = () => {
    for (let i = 0; i < cells.length; i += 1) {
      const a = cells[i];
      for (let j = i + 1; j < cells.length; j += 1) {
        const b = cells[j];

        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;

        if (d2 === 0) {
          dx = 1;
          dy = 0;
          d2 = 1;
        }

        if (d2 >= minDistSq) continue;

        const d = Math.sqrt(d2);
        const push = (minDist - d) / d * 0.5;

        a.x = Math.round(a.x - dx * push);
        a.y = Math.round(a.y - dy * push);
        b.x = Math.round(b.x + dx * push);
        b.y = Math.round(b.y + dy * push);
      }
    }
  };

  for (let iter = 0; iter < iterations; iter += 1) {
    repelPass();

    for (const cell of cells) {
      const anchor = base.get(cell.id);
      if (!anchor) continue;
      cell.x = Math.round(lerp(cell.x, anchor.x, springToBase));
      cell.y = Math.round(lerp(cell.y, anchor.y, springToBase));
    }
  }

  for (let i = 0; i < finalRepelIterations; i += 1) {
    repelPass();
  }
}

function stableSign(fromId, toId, kind) {
  const k = kind === "transition" ? 3 : kind === "branch" ? 2 : 1;
  const v = (Number(fromId) * 997 + Number(toId) * 263 + k * 911) >>> 0;
  return (v % 2 === 0) ? 1 : -1;
}

function stableSmallOffset(fromId, toId, kind, magnitude) {
  const k = kind === "transition" ? 3 : kind === "branch" ? 2 : 1;
  const v = (Number(fromId) * 1319 + Number(toId) * 733 + k * 1999) >>> 0;
  const t = (v % 1000) / 999; // 0..1
  return Math.round((t * 2 - 1) * magnitude);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function createRng(seed) {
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

const ROUTING = {
  stub: 22,
  laneMain: 0,
  laneBranch: 18,
  laneTransition: 22,
  laneVariance: 4
};

const GEOMETRY = {
  mainCols: 7,
  mainRows: 4,
  mainCount: 28,
  branchCount: 4,

  colStep: 98,
  rowStep: 96,

  originOffsetX: 86,
  originOffsetY: 88,

  jitterX: 10,
  jitterY: 10,

  branchOffset: 104,
  branchStagger: 14,
  branchJitter: 10,

  minNodeDist: 72,
  relaxIterations: 7
};
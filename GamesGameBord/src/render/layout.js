import { ZONE_VISUALS } from "../config.js";
import { getTrackKind } from "../logic/board.js";
import { lerp } from "../utils.js";

export function buildDisplayLayout(board) {
  const width = 1100;
  const zoneHeight = 350;
  const topPadding = 54;
  const bottomPadding = 80;
  const centerX = width / 2;
  const cells = new Map();
  const zones = [];

  for (let index = 0; index < board.zones.length; index += 1) {
    const zone = board.zones[index];
    const visual = ZONE_VISUALS[index % ZONE_VISUALS.length];
    const zoneTop = topPadding + index * zoneHeight;
    const zoneMainY = zoneTop + 106;

    const zoneCells = board.cells.filter((cell) => cell.zone === zone.id);
    const mainCells = zoneCells.filter((cell) => cell.localKey.startsWith("m"));
    const branchACells = zoneCells.filter((cell) => cell.localKey.startsWith("a"));
    const branchBCells = zoneCells.filter((cell) => cell.localKey.startsWith("b"));

    for (let i = 0; i < mainCells.length; i += 1) {
      const cell = mainCells[i];
      const row = Math.floor(i / 7);
      const rawCol = i % 7;
      const col = row % 2 === 0 ? rawCol : 6 - rawCol;

      const x = centerX + (col - 3) * 96 + (row % 2 ? 18 : -18);
      const y = zoneMainY + row * 70 + (col % 2 === 0 ? -6 : 6);

      cells.set(cell.id, {
        id: cell.id,
        x,
        y,
        zone: cell.zone,
        localKey: cell.localKey,
        trackKind: getTrackKind(cell.localKey)
      });
    }

    const m8 = cells.get(zone.keyMap.m8);
    const m12 = cells.get(zone.keyMap.m12);
    const m18 = cells.get(zone.keyMap.m18);
    const m22 = cells.get(zone.keyMap.m22);

    branchACells
      .sort((a, b) => a.id - b.id)
      .forEach((cell, branchIndex) => {
        const t = (branchIndex + 1) / 5;
        const x = lerp(m8.x, m12.x, t) + 46 + branchIndex * 14;
        const y = Math.min(m8.y, m12.y) - 88 - (branchIndex % 2 === 0 ? 8 : -8);

        cells.set(cell.id, {
          id: cell.id,
          x,
          y,
          zone: cell.zone,
          localKey: cell.localKey,
          trackKind: getTrackKind(cell.localKey)
        });
      });

    branchBCells
      .sort((a, b) => a.id - b.id)
      .forEach((cell, branchIndex) => {
        const t = (branchIndex + 1) / 5;
        const x = lerp(m18.x, m22.x, t) - 48 - branchIndex * 14;
        const y = Math.max(m18.y, m22.y) + 92 + (branchIndex % 2 === 0 ? 8 : -8);

        cells.set(cell.id, {
          id: cell.id,
          x,
          y,
          zone: cell.zone,
          localKey: cell.localKey,
          trackKind: getTrackKind(cell.localKey)
        });
      });

    const zoneDisplayCells = zoneCells.map((cell) => cells.get(cell.id)).filter(Boolean);
    const minX = Math.min(...zoneDisplayCells.map((cell) => cell.x)) - 118;
    const maxX = Math.max(...zoneDisplayCells.map((cell) => cell.x)) + 118;
    const minY = Math.min(...zoneDisplayCells.map((cell) => cell.y)) - 88;
    const maxY = Math.max(...zoneDisplayCells.map((cell) => cell.y)) + 96;

    zones.push({
      id: zone.id,
      name: zone.name,
      theme: zone.theme,
      preferred: zone.preferred,
      entryId: zone.entryId,
      exitId: zone.exitId,
      act: visual.act,
      lineProfile: visual.lineProfile,
      nodeProfile: visual.nodeProfile,
      tone: visual.tone,
      bounds: {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY
      }
    });
  }

  return {
    width,
    height: topPadding + zoneHeight * board.zones.length + bottomPadding,
    cells,
    zones
  };
}
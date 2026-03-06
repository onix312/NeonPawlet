export async function loadJson(path, { optional = false } = {}) {
  try {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) {
      if (optional) return null;
      throw new Error(`Не удалось загрузить ${path}`);
    }
    return await response.json();
  } catch (error) {
    if (optional) return null;
    throw error;
  }
}

export function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function padNumber(value, size = 3) {
  return String(value).padStart(size, "0");
}

export function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function createRng(seed) {
  let h = 0xdeadbeef;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 2654435761);
  }

  return function rng() {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function pickRandom(array, rng = Math.random) {
  if (!array?.length) return null;
  const value = typeof rng === "function" ? rng() : Math.random();
  return array[Math.floor(value * array.length)];
}

export function weightedChoice(pool, rng = Math.random) {
  if (!pool?.length) return null;
  const total = pool.reduce((sum, item) => sum + item.score, 0);
  let roll = (typeof rng === "function" ? rng() : Math.random()) * total;

  for (const item of pool) {
    roll -= item.score;
    if (roll <= 0) return item.game;
  }

  return pool[pool.length - 1].game;
}

export function shuffleInPlace(array, rng = Math.random) {
  const random = typeof rng === "function" ? rng : Math.random;
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
}

export function hashString(input) {
  const string = String(input ?? "");
  let hash = 5381;
  for (let i = 0; i < string.length; i += 1) {
    hash = ((hash << 5) + hash) + string.charCodeAt(i);
    hash |= 0;
  }
  return `h${Math.abs(hash)}`;
}

export function createHistoryItem(text) {
  const date = new Date();
  return {
    text,
    time: `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
  };
}

export async function fetchJsonWithTimeout(url, ms = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: "no-store"
    });

    if (!response.ok) return null;
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export function tryLoadImage(url, timeoutMs = 1400) {
  return new Promise((resolve) => {
    const image = new Image();
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(false);
    }, timeoutMs);

    image.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(true);
    };

    image.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(false);
    };

    image.src = url;
  });
}

export function getElementCenterRelativeTo(element, relativeToElement) {
  const rect = element.getBoundingClientRect();
  const parentRect = relativeToElement.getBoundingClientRect();

  return {
    x: rect.left + rect.width / 2 - parentRect.left,
    y: rect.top + rect.height / 2 - parentRect.top
  };
}

export function downloadJson(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function readJsonFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result)));
      } catch (error) {
        reject(error);
      }
    };

    reader.onerror = () => reject(reader.error || new Error("Не удалось прочитать файл"));
    reader.readAsText(file);
  });
}
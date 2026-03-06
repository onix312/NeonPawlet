import { getLocalCoverUrl } from "../data/content.js";

export function createCoverService({ cacheKey }) {
  let cache = loadCache(cacheKey);

  async function resolveGameCover(game) {
    if (!game) return null;

    const cached = cache[game.id];
    if (cached) {
      return cached;
    }

    const candidates = [];

    if (game.coverOverride) {
      candidates.push(resolveCandidate(game.coverOverride));
    }

    if (game.steamAppId) {
      candidates.push(`https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${game.steamAppId}/header.jpg`);
    }

    if (isAbsoluteUrl(game.cover)) {
      candidates.push(game.cover);
    }

    const wikiResolved = await resolveCoverViaWikidata(game.title).catch(() => null);
    if (wikiResolved) {
      candidates.push(wikiResolved);
    }

    const localCover = getLocalCoverUrl(game);
    if (localCover) {
      candidates.push(localCover);
    }

    for (const candidate of candidates) {
      if (!candidate) continue;

      const ok = await tryLoadImage(candidate, 1500);
      if (ok) {
        cache[game.id] = candidate;
        saveCache(cacheKey, cache);
        return candidate;
      }
    }

    return null;
  }

  function clearCache() {
    cache = {};
    saveCache(cacheKey, cache);
  }

  return {
    resolveGameCover,
    clearCache
  };
}

async function resolveCoverViaWikidata(title) {
  const query = String(title || "").trim();
  if (!query) return null;

  const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=en&format=json&limit=1&origin=*`;
  const searchData = await fetchJsonWithTimeout(searchUrl, 2200);
  const entityId = searchData?.search?.[0]?.id;

  if (!entityId) return null;

  const entityUrl = `https://www.wikidata.org/wiki/Special:EntityData/${entityId}.json?origin=*`;
  const entityData = await fetchJsonWithTimeout(entityUrl, 2200);
  const entity = entityData?.entities?.[entityId];

  if (!entity) return null;

  const claims = entity.claims || {};
  const steamAppId = claims.P1733?.[0]?.mainsnak?.datavalue?.value;
  if (steamAppId) {
    const steamUrl = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/header.jpg`;
    const ok = await tryLoadImage(steamUrl, 1200);
    if (ok) return steamUrl;
  }

  const commonsImage = claims.P18?.[0]?.mainsnak?.datavalue?.value;
  if (commonsImage) {
    const commonsUrl = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(commonsImage)}?width=900`;
    const ok = await tryLoadImage(commonsUrl, 1200);
    if (ok) return commonsUrl;
  }

  return null;
}

async function fetchJsonWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function tryLoadImage(url, timeoutMs = 1200) {
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;

    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      resolve(false);
    }, timeoutMs);

    img.onload = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(true);
    };

    img.onerror = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(false);
    };

    img.src = url;
  });
}

function loadCache(cacheKey) {
  try {
    const raw = localStorage.getItem(cacheKey);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveCache(cacheKey, cache) {
  try {
    localStorage.setItem(cacheKey, JSON.stringify(cache));
  } catch {}
}

function resolveCandidate(value) {
  if (!value) return "";
  if (isAbsoluteUrl(value)) return value;
  if (value.startsWith("./")) return value;
  return `./src/data/${value.replace(/^\/+/, "")}`;
}

function isAbsoluteUrl(value) {
  return /^https?:\/\//i.test(String(value || ""));
}
/**
 * Small, typed-feeling wrapper around Faro's own JSON API.
 * Every function rejects with an ApiError carrying a human message.
 */

export class ApiError extends Error {
  constructor(message, status = 0, code = 'ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function requestJson(url, { signal } = {}) {
  let response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' }, signal });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new ApiError('Faro could not reach its own server. Make sure the app is still running.', 0, 'NETWORK');
  }

  const text = await response.text();
  let body = null;
  if (text) {
    try { body = JSON.parse(text); } catch { body = null; }
  }

  if (!response.ok) {
    const message = (body && body.message) || `The request failed (${response.status}).`;
    throw new ApiError(message, response.status, (body && body.code) || 'ERROR');
  }
  return body;
}

export function fetchCover({ signal } = {}) {
  return requestJson('/api/cover', { signal });
}

export function fetchCollections({ signal } = {}) {
  return requestJson('/api/collections', { signal });
}

export function fetchDetail(id, { signal } = {}) {
  return requestJson(`/api/wallpapers/${encodeURIComponent(id)}`, { signal });
}

export function fetchWallpapers(params, { signal } = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    query.set(key, String(value));
  }
  return requestJson(`/api/wallpapers?${query.toString()}`, { signal });
}

/** Streams the original file through Faro and returns it as a Blob. */
export async function downloadWallpaper(id) {
  let response;
  try {
    response = await fetch(`/api/wallpapers/${encodeURIComponent(id)}/file`);
  } catch {
    throw new ApiError('Download failed — the server did not answer.', 0, 'NETWORK');
  }
  if (!response.ok) {
    let message = 'Download failed. Try again in a moment.';
    try {
      const body = await response.json();
      if (body && body.message) message = body.message;
    } catch { /* not JSON — keep the generic message */ }
    throw new ApiError(message, response.status, 'DOWNLOAD');
  }
  const disposition = response.headers.get('Content-Disposition') || '';
  const blob = await response.blob();
  return { blob, filename: filenameFrom(disposition, id) };
}

function filenameFrom(disposition, id) {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (star) {
    try { return decodeURIComponent(star[1].trim().replace(/^"|"$/g, '')); } catch { /* fall through */ }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  if (plain) return plain[1].trim();
  return `faro-${id}.jpg`;
}

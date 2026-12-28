/**
 * Shared vocabulary for the Kurono front end: icons, labels, formatters
 * and the tiny localStorage-backed "Saved" shelf.
 */

export const ICONS = {
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
  download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>',
  external: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
};

export const CATEGORY_LABELS = {
  all: 'All categories',
  general: 'General',
  anime: 'Anime',
  people: 'People',
};

export const RATIO_LABELS = {
  any: 'Any shape',
  landscape: 'Landscape',
  ultrawide: 'Ultrawide',
  portrait: 'Portrait',
  square: 'Square',
};

export const RES_LABELS = { hd: 'Full HD', '4k': '4K', '5k': '5K', '8k': '8K' };

export const RANGE_LABELS = {
  '1d': 'Top of the day',
  '3d': 'Top of the last 3 days',
  '1w': 'Top of the week',
  '1M': 'Top of the month',
  '3M': 'Top of the last 3 months',
  '6M': 'Top of the last 6 months',
  '1y': 'Top of the year',
};

/** Wallhaven's 29-colour palette filter, with plain names for tooltips. */
export const COLORS = [
  { hex: '660000', name: 'Dark red' },
  { hex: '990000', name: 'Deep red' },
  { hex: 'cc0000', name: 'Red' },
  { hex: 'cc3333', name: 'Soft red' },
  { hex: 'ea4c88', name: 'Rose' },
  { hex: '993399', name: 'Purple' },
  { hex: '663399', name: 'Violet' },
  { hex: '333399', name: 'Indigo' },
  { hex: '0066cc', name: 'Blue' },
  { hex: '0099cc', name: 'Sky blue' },
  { hex: '66cccc', name: 'Aqua' },
  { hex: '77cc33', name: 'Lime' },
  { hex: '669900', name: 'Green' },
  { hex: '336600', name: 'Forest' },
  { hex: '666600', name: 'Olive' },
  { hex: '999900', name: 'Mustard' },
  { hex: 'cccc33', name: 'Yellow' },
  { hex: 'ffff00', name: 'Bright yellow' },
  { hex: 'ffcc33', name: 'Gold' },
  { hex: 'ff9900', name: 'Orange' },
  { hex: 'ff6600', name: 'Tangerine' },
  { hex: 'cc6633', name: 'Copper' },
  { hex: '996633', name: 'Brown' },
  { hex: '663300', name: 'Umber' },
  { hex: '000000', name: 'Black' },
  { hex: '999999', name: 'Grey' },
  { hex: 'cccccc', name: 'Light grey' },
  { hex: 'ffffff', name: 'White' },
  { hex: '424153', name: 'Slate' },
];

const numberFormat = new Intl.NumberFormat('en-US');
const compactFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const longDateFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const lockDateFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

export const fmt = {
  int(value) {
    return numberFormat.format(Number.isFinite(Number(value)) ? Number(value) : 0);
  },
  compact(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '0';
    return n < 1000 ? String(n) : compactFormat.format(n);
  },
  bytes(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '—';
    if (n < 1024) return `${n} B`;
    if (n < 1048576) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
  },
  resolution(piece) {
    return piece && piece.resolution ? String(piece.resolution).replace(/x/i, ' × ') : '—';
  },
  fileKind(fileType) {
    if (!fileType) return '';
    const sub = String(fileType).split('/')[1] || '';
    return sub.replace('jpeg', 'jpg').toUpperCase();
  },
  dateLong(date = new Date()) {
    return longDateFormat.format(date);
  },
  dateLock(date = new Date()) {
    return lockDateFormat.format(date);
  },
  dateShort(iso) {
    if (!iso) return '';
    const date = new Date(String(iso).replace(' ', 'T'));
    return Number.isNaN(date.getTime()) ? '' : shortDateFormat.format(date);
  },
  capitalize(text) {
    const s = String(text || '').trim();
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
  },
};

/* ─────────────────────────── Saved shelf (localStorage) ─────────────────────────── */

const SAVED_KEY = 'faro.saved.v1';

function isPieceLike(piece) {
  return Boolean(piece) && typeof piece.id === 'string' && typeof piece.thumbUrl === 'string';
}

function slim(piece) {
  return {
    id: piece.id,
    title: piece.title || null,
    resolution: piece.resolution || null,
    width: piece.width || 0,
    height: piece.height || 0,
    ratio: piece.ratio || null,
    category: piece.category || 'general',
    colors: Array.isArray(piece.colors) ? piece.colors.slice(0, 8) : [],
    views: piece.views || 0,
    favorites: piece.favorites || 0,
    fileSize: piece.fileSize || 0,
    fileType: piece.fileType || null,
    createdAt: piece.createdAt || null,
    thumbUrl: piece.thumbUrl,
    previewUrl: piece.previewUrl || piece.thumbUrl,
    pageUrl: piece.pageUrl || null,
    source: piece.source || 'wallhaven',
    savedAt: new Date().toISOString(),
  };
}

function readSaved() {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter(isPieceLike) : [];
  } catch {
    return [];
  }
}

function writeSaved(list) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export const savedStore = {
  key: SAVED_KEY,
  all() {
    return readSaved();
  },
  has(id) {
    return readSaved().some((piece) => piece.id === id);
  },
  toggle(piece) {
    const list = readSaved();
    const index = list.findIndex((item) => item.id === piece.id);
    let saved;
    if (index >= 0) {
      list.splice(index, 1);
      saved = false;
    } else {
      list.unshift(slim(piece));
      saved = true;
    }
    if (!writeSaved(list)) return null;
    return { saved, list };
  },
};

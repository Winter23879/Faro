/**
 * Faro — front end.
 * Plain ES modules, no framework: the URL is the source of truth for search
 * state, the grid is rendered from /api/wallpapers, and Saved lives in
 * localStorage so it works without accounts.
 */

import {
  fetchCover,
  fetchCollections,
  fetchWallpapers,
  fetchDetail,
  downloadWallpaper,
  ApiError,
} from './api.js';

import {
  ICONS,
  CATEGORY_LABELS,
  RATIO_LABELS,
  RES_LABELS,
  RANGE_LABELS,
  COLORS,
  fmt,
  savedStore,
} from './ui.js?v=2';

/* ─────────────────────────── Small helpers ─────────────────────────── */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

/** Tiny DOM builder. `icon` is only ever fed the constant SVG strings in ui.js. */
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined) continue;
    if (value === false) {
      if (key.startsWith('aria-')) node.setAttribute(key, 'false');
      continue;
    }
    if (value === true) {
      node.setAttribute(key, key.startsWith('aria-') ? 'true' : '');
      continue;
    }
    if (key === 'onClick') node.addEventListener('click',value);
    else if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'icon') node.innerHTML = value;
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child && child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function iconSpan(svg) {
  const span = document.createElement('span');
  span.className = 'ico';
  span.innerHTML = svg;
  return span;
}

const CATEGORIES = ['all', 'general', 'anime', 'people'];
const RATIOS = ['any', 'landscape', 'ultrawide', 'portrait', 'square'];
const RESOLUTIONS = ['hd', '4k', '5k', '8k'];
const RANGES = ['1d', '3d', '1w', '1M', '3M', '6M', '1y'];
const SORTS = ['toplist', 'relevance', 'date_added', 'favorites', 'views', 'random'];

const SORT_LABELS = {
  toplist: 'Top rated',
  relevance: 'Most relevant',
  date_added: 'Newest',
  favourites: 'Most favourited',
  favorites: 'Most favourited',
  views: 'Most viewed',
  random: 'Random',
};

const COLOR_MAP = new Map(COLORS.map((c) => [c.hex, c.name]));
const SOURCES = {wallhaven:'Wallhaven', nasa:'NASA', bing:'Bing Wallpaper', commons:'Wikimedia Commons'};
const TOPICS = {
  commons: 'mountains landscapes waterfalls lakes forests beaches sunsets sunrises clouds bridges volcanoes islands skylines castles'.split(' '),
  nasa: ['nebula','galaxy','moon','earth','mars','saturn','aurora','jupiter','milky way','hubble','astronaut'],
};

/** Case-insensitive whitelist lookup that returns the canonical spelling. */
function pick(list, value, fallback) {
  const wanted = String(value ?? '').trim().toLowerCase();
  return list.find((item) => item.toLowerCase() === wanted) || fallback;
}

function normQ(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, 100);
}

function defaultSortFor(q) {
  return q ? 'relevance' : 'favorites';
}

function normalizeSort(q, sort) {
  const clean = pick(SORTS, sort, defaultSortFor(q));
  return clean === 'relevance' && !q ? 'toplist' : clean;
}

function safeHttpUrl(value, fallback = null) {
  if (!value) return fallback;
  try {
    const url = new URL(String(value), location.origin);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : fallback;
  } catch {
    return fallback;
  }
}

/* ─────────────────────────── State ─────────────────────────── */

function emptyQuery() {
  return { source:'wallhaven', q: '', category: 'all', ratio: 'any', res: 'hd', color: '', sort: 'favorites', range: '1M', seed: '' };
}

const state = {
  ...emptyQuery(),
  page: 1,
  lastPage: 1,
  total: 0,
  items: [],
  loading: false,
  loadingMore: false,
  error: null,
  fallback: false,
  collection: '',
  view: 'browse',
};

function queryFromState() {
  return {
    source: state.source,
    q: state.q,
    category: state.category,
    ratio: state.ratio,
    res: state.res,
    color: state.color,
    sort: state.sort,
    range: state.range,
    seed: state.seed,
  };
}

function parseUrl() {
  const p = new URLSearchParams(location.search);
  const q = normQ(p.get('q') || '');
  const category = pick(CATEGORIES, p.get('category'), 'all');
  const ratio = pick(RATIOS, p.get('ratio'), 'any');
  const res = pick(RESOLUTIONS, p.get('res'), 'hd');
  const rawColor = (p.get('color') || '').replace('#', '').toLowerCase();
  const color = COLOR_MAP.has(rawColor) ? rawColor : '';
  const sort = normalizeSort(q, pick(SORTS, p.get('sort'), defaultSortFor(q)));
  const range = pick(RANGES, p.get('range'), '1M');
  const rawSeed = (p.get('seed') || '').toLowerCase();
  const seed = /^[a-z0-9]{6}$/.test(rawSeed) ? rawSeed : '';
  const collection = (p.get('collection') || '').replace(/[^a-z0-9-]/gi, '').slice(0, 40);
  const view = p.get('view') === 'saved' ? 'saved' : 'browse';
  const rawW = (p.get('w') || '').trim();
  const w = /^[\w.~-]{1,130}$/.test(rawW) ? rawW : '';
  const source = pick(Object.keys(SOURCES),p.get('source'),'wallhaven');
  return { source, q, category, ratio, res, color, sort, range, seed, collection, view, w };
}

function buildUrl() {
  const p = new URLSearchParams();
  if (state.source !== 'wallhaven') p.set('source', state.source);
  if (state.q) p.set('q', state.q);
  if (state.category !== 'all') p.set('category', state.category);
  if (state.ratio !== 'any') p.set('ratio', state.ratio);
  if (state.res !== 'hd') p.set('res', state.res);
  if (state.color) p.set('color', state.color);
  if (state.sort !== defaultSortFor(state.q)) p.set('sort', state.sort);
  if (state.sort === 'toplist' && state.range !== '1M') p.set('range', state.range);
  if (state.sort === 'random' && state.seed) p.set('seed', state.seed);
  if (state.collection) p.set('collection', state.collection);
  if (state.view === 'saved') p.set('view', 'saved');
  if (dialog.open && detail.id) p.set('w', detail.id);
  const qs = p.toString();
  return location.pathname + (qs ? `?${qs}` : '');
}

function syncUrl(mode = 'push') {
  const url = buildUrl();
  if (mode === 'push') {
    const entry = { faro: true };
    if (dialog.open && detail.id) entry.faroDetail = true;
    history.pushState(entry, '', url);
  } else {
    history.replaceState({ ...(history.state || {}), faro: true }, '', url);
  }
}

/* ─────────────────────────── DOM references ─────────────────────────── */

const docEl = document.documentElement;
const noticeEl = $('#notice');
const searchForm = $('#search-form');
const searchInput = $('#search-input');
const searchClear = $('#search-clear');
const navCollections = $('#nav-collections');
const navSaved = $('#nav-saved');
const savedCountEl = $('#saved-count');
const toastEl = $('#toast');

const coverSection = $('#cover');
const coverTitle = $('#cover-title');
const coverDate = $('#cover-date');
const coverLede = $('#cover-lede');
const coverTags = $('#cover-tags');
const coverActions = $('#cover-actions');
const coverImg = $('#cover-img');
const coverPlate = $('#cover-open');
const coverCapLeft = $('#cover-cap-left');
const coverCapLink = $('#cover-cap-link');
const coverDownloadBtn = $('#cover-download');
const coverPreviewBtn = $('#cover-preview');
const coverMoreBtn = $('#cover-more');

const collectionsSection = $('#collections');
const collectionsGrid = $('#collections-grid');

const browseSection = $('#browse');
const browseEyebrow = $('#browse-eyebrow');
const browseTitle = $('#browse-title');
const browseBlurb = $('#browse-blurb');
const browseCount = $('#browse-count');
const filtersToggle = $('#filters-toggle');
const filtersCount = $('#filters-count');
const activeChipsEl = $('#active-chips');
const fitsBtn = $('#fits-btn');
const sortSelect = $('#sort-select');
const filtersPanel = $('#filters');
const rangeGroup = $('#range-group');
const colorNameEl = $('#color-name');
const swatchesEl = $('#swatches');
const filtersReset = $('#filters-reset');
const filtersDone = $('#filters-done');
const grid = $('#grid');
const gridEmpty = $('#grid-empty');
const emptyReset = $('#empty-reset');
const gridError = $('#grid-error');
const errorRetry = $('#error-retry');
const loadMoreBtn = $('#load-more');
const gridLoader = $('#grid-loader');
const gridEnd = $('#grid-end');
const gridSentinel = $('#grid-sentinel');

const savedSection = $('#saved');
const savedNote = $('#saved-note');
const savedGrid = $('#saved-grid');
const savedEmpty = $('#saved-empty');
const savedBack = $('#saved-back');

const dialog = $('#detail');
const detailStage = $('#detail-stage');
const detailCountEl = $('#detail-count');
const detailCloseBtn = $('#detail-close');
const detailPrevBtn = $('#detail-prev');
const detailNextBtn = $('#detail-next');
const deviceEl = $('#device');
const detailImg = $('#detail-img');
const phoneDateEl = $('#phone-date');
const detailEyebrow = $('#detail-eyebrow');
const detailTitle = $('#detail-title');
const detailBy = $('#detail-by');
const detailSpecs = $('#detail-specs');
const detailTagsWrap = $('#detail-tags-wrap');
const detailTags = $('#detail-tags');
const detailDownloadBtn = $('#detail-download');
const detailSaveBtn = $('#detail-save');
const detailSaveLabel = $('#detail-save-label');
const detailMoreBtn = $('#detail-more');
const detailSource = $('#detail-source');

/* ─────────────────────────── Shared runtime caches ─────────────────────────── */

const summaryCache = new Map();
function remember(piece) {
  if (piece && typeof piece.id === 'string' && piece.id) summaryCache.set(piece.id, piece);
}

const fallbackFlag = { cover: false, collections: false, page: false };
function updateNotice() {
  noticeEl.hidden = !(fallbackFlag.cover || fallbackFlag.collections || fallbackFlag.page);
}

function sourceLabel(piece) {
  return SOURCES[piece?.source] || 'Reserve shelf';
}

/** Wallhaven pieces arrive untitled; Faro labels them by archive ID instead of inventing one. */
function displayTitle(piece) {
  if (!piece) return 'Wallpaper';
  return piece.title || `Frame ${String(piece.id).toUpperCase()}`;
}

function gcd(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) [x, y] = [y, x % y];
  return x || 1;
}

function aspectText(piece) {
  const w = Number(piece.width) || 0;
  const h = Number(piece.height) || 0;
  if (!w || !h) return '';
  const g = gcd(w, h);
  const rw = w / g;
  const rh = h / g;
  return rw <= 64 && rh <= 64 ? `${rw}:${rh}` : `${(w / h).toFixed(2)}:1`;
}

function shapeText(piece) {
  const w = Number(piece.width) || 0;
  const h = Number(piece.height) || 0;
  if (!w || !h) return '—';
  const a = Math.max(w, h) / Math.min(w, h);
  let shape;
  if (a <= 1.15) shape = 'Square';
  else if (h > w) shape = 'Portrait';
  else shape = a >= 2.1 ? 'Ultrawide' : 'Landscape';
  const asp = aspectText(piece);
  return asp ? `${shape} · ${asp}` : shape;
}

function fileText(piece) {
  const bytes = fmt.bytes(piece.fileSize);
  const kind = fmt.fileKind(piece.fileType);
  if (bytes !== '—' && kind) return `${bytes} · ${kind}`;
  return kind || bytes;
}

let toastTimer = 0;
function showToast(message, ms = 2800) {
  toastEl.textContent = message;
  toastEl.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-on'), ms);
}

function prefersReducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function scrollToBrowse() {
  requestAnimationFrame(() => {
    if (browseSection.hidden) return;
    browseSection.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  });
}

/* ─────────────────────────── Today's cover ─────────────────────────── */

let coverData = null;
let coverToken = 0;

const COVER_LINES = [
  ['A quiet frame for a', 'loud day.'],
  ['One good thing to', 'look at.'],
  ['The desktop,', 'softened.'],
  ['A view worth', 'leaving open.'],
  ['Today’s small', 'escape.'],
  ['Something calm to', 'come back to.'],
  ['Look up from the', 'spreadsheet.'],
  ['Room to breathe,', 'in 4K.'],
];

function coverLineIndex() {
  const now = new Date();
  const start = Date.UTC(now.getUTCFullYear(), 0, 1);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.floor((today - start) / 86400000);
}

function paintCoverTitle() {
  const [first, second] = COVER_LINES[coverLineIndex() % COVER_LINES.length];
  coverTitle.replaceChildren(document.createTextNode(`${first} `), h('em', {}, second));
}

function loadCover() {
  paintCoverTitle();
  coverDate.textContent = fmt.dateLong();
  fetchCover()
    .then((data) => {
      if (!data || !data.piece) throw new ApiError('The cover came back empty.');
      coverData = data;
      fallbackFlag.cover = Boolean(data.fallback);
      updateNotice();
      paintCover(data);
    })
    .catch((err) => {
      fallbackFlag.cover = false;
      updateNotice();
      coverSection.classList.add('cover--error');
      coverActions.hidden = true;
      coverTags.replaceChildren();
      coverTitle.textContent = 'The cover is resting.';
      coverLede.textContent = 'Today’s pick could not be loaded. Refresh in a moment — Faro will try again.';
      coverCapLeft.textContent = '';
      coverCapLink.hidden = true;
      console.warn('Cover unavailable:', err);
    });
}

function paintCover(data) {
  const piece = data.piece;
  remember(piece);
  const isLocal = piece.source === 'local' || Boolean(data.fallback);
  const tags = (data.tags || []).filter(Boolean).slice(0, 6);
  const title = displayTitle(piece);

  coverSection.classList.remove('cover--error');
  coverLede.textContent = isLocal
    ? 'The live shelf is quiet, so today’s cover comes from the local reserve.'
    : 'One frame a day, picked from this month’s most-loved 4K wallpapers.';

  coverTags.replaceChildren(...tags.map((name) => h('button', {
    type: 'button', class: 'tag-chip', 'data-tag': name, title: `Search “${name}”`,
  }, name)));

  coverActions.hidden = false;
  coverMoreBtn.hidden = tags.length === 0;

  const img = coverImg;
  const token = ++coverToken;
  const plate = coverPlate;
  plate.classList.remove('is-error');
  plate.classList.add('is-loading');
  img.classList.remove('is-loaded');
  img.alt = `${title} — today’s cover`;
  plate.setAttribute('aria-label', `Preview today’s cover: ${title}`);

  img.onload = () => {
    if (token !== coverToken) return;
    img.classList.add('is-loaded');
    plate.classList.remove('is-loading');
  };
  img.onerror = () => {
    if (token !== coverToken) return;
    plate.classList.remove('is-loading');
    plate.classList.add('is-error');
  };
  img.src = piece.thumbUrl || piece.previewUrl;

  const fullUrl = piece.previewUrl || piece.thumbUrl;
  if (fullUrl && fullUrl !== img.src) {
    const full = new Image();
    full.decoding = 'async';
    full.onload = () => {
      if (token !== coverToken) return;
      img.src = fullUrl;
    };
    full.src = fullUrl;
  }

  coverCapLeft.textContent = `${sourceLabel(piece)} · ${fmt.resolution(piece)}`;
  const pageUrl = safeHttpUrl(piece.pageUrl, null);
  if (pageUrl) {
    coverCapLink.href = pageUrl;
    coverCapLink.textContent = 'View original ↗';
    coverCapLink.hidden = false;
  } else {
    coverCapLink.removeAttribute('href');
    coverCapLink.hidden = true;
  }
}

/* ─────────────────────────── Collections ─────────────────────────── */

let collections = [];

async function loadCollections() {
  try {
    const list = await fetchCollections();
    collections = Array.isArray(list) ? list : [];
    fallbackFlag.collections = collections.some((c) => c.fallback);
    updateNotice();
    if (state.collection && !collections.some((c) => c.key === state.collection)) {
      state.collection = '';
      if (dialog.open === false) syncUrl('replace');
    }
    renderCollections();
    paintControls();
  } catch (err) {
    collectionsGrid.setAttribute('aria-busy', 'false');
    collectionsGrid.replaceChildren(
      h('p', { class: 'grid__empty-text', style: 'grid-column: 1 / -1; margin: 0;' },
        'The six collections could not be loaded right now. The archive below still works.'),
    );
    console.warn('Collections unavailable:', err);
  }
}

function renderCollections() {
  collectionsGrid.setAttribute('aria-busy', 'false');
  const cards = collections.map((coll) => {
    const img = h('img', { alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' });
    const frame = h('span', { class: 'coll__frame' }, img);
    wireImage(img, frame, 'is-broken');
    img.src = coll.cover ? coll.cover.thumbUrl : '';
    const active = state.collection === coll.key;
    const button = h('button', {
      type: 'button',
      class: 'coll',
      'data-key': coll.key,
      'aria-pressed': active ? 'true' : 'false',
      title: `Open the ${coll.title} collection`,
    },
      frame,
      h('span', { class: 'coll__body' },
        h('span', { class: 'coll__row' },
          h('span', { class: 'coll__name' }, coll.title),
          h('span', { class: 'coll__count' }, `${fmt.int(coll.count)} frame${coll.count === 1 ? '' : 's'}`)),
        h('span', { class: 'coll__blurb' }, coll.blurb)));
    return button;
  });
  collectionsGrid.replaceChildren(...cards);
}

function applyCollection(key) {
  const coll = collections.find((c) => c.key === key);
  if (!coll) return;
  const preset = coll.preset || {};
  const q = normQ(preset.q || '');
  const colorRaw = String(preset.color || '').replace('#', '').toLowerCase();
  const next = {
    source:'wallhaven',
    q,
    category: pick(CATEGORIES, preset.category, 'all'),
    ratio: pick(RATIOS, preset.ratio, 'any'),
    res: pick(RESOLUTIONS, preset.res, '4k'),
    color: COLOR_MAP.has(colorRaw) ? colorRaw : '',
    sort: normalizeSort(q, pick(SORTS, preset.sort, defaultSortFor(q))),
    range: pick(RANGES, preset.range, '1M'),
    seed: '',
  };
  clearScreenMatch();
  closeFilters();
  goToQuery(next, { collection: key, history: 'push', scroll: true });
}

/* ─────────────────────────── Filters, controls & chips ─────────────────────────── */

let screenMatch = false;
let screenMatchPrev = null;

function clearScreenMatch() {
  screenMatch = false;
  screenMatchPrev = null;
}

function initSwatches() {
  const nodes = [h('button', {
    type: 'button', class: 'swatch swatch--any', 'data-filter': 'color', 'data-value': '',
    'aria-pressed': 'true', 'aria-label': 'Any colour', title: 'Any colour',
  }, 'Any')];
  for (const colour of COLORS) {
    const btn = h('button', {
      type: 'button', class: 'swatch', 'data-filter': 'color', 'data-value': colour.hex,
      'aria-pressed': 'false', 'aria-label': colour.name, title: colour.name,
    });
    btn.style.setProperty('--sw', `#${colour.hex}`);
    nodes.push(btn);
  }
  swatchesEl.replaceChildren(...nodes);
}

function paintSortOptions() {
  const hasQ = Boolean(state.q);
  if (sortSelect.dataset.hasQ !== String(hasQ)) {
    const entries = [['toplist', SORT_LABELS.toplist]];
    if (hasQ) entries.push(['relevance', SORT_LABELS.relevance]);
    entries.push(
      ['date_added', SORT_LABELS.date_added],
      ['favorites', SORT_LABELS.favorites],
      ['views', SORT_LABELS.views],
      ['random', SORT_LABELS.random],
    );
    sortSelect.replaceChildren(...entries.map(([value, label]) => h('option', { value }, label)));
    sortSelect.dataset.hasQ = String(hasQ);
  }
  if (sortSelect.value !== state.sort) sortSelect.value = state.sort;
}

function paintBrowseHeading() {
  if (state.source !== 'wallhaven') {
    browseEyebrow.textContent = 'Image library';
    browseTitle.textContent = sourceLabel(state);
    browseBlurb.textContent = {
      bing:'Recent daily wallpapers from Bing, in Full HD.',
      commons:'Featured photographs from Wikimedia Commons. Open a photo for credits and licence details.',
      nasa:'Explore the NASA Image and Video Library. Pick a topic or search NASA above.',
    }[state.source];
    return;
  }
  const coll = state.collection ? collections.find((c) => c.key === state.collection) : null;
  if (coll) {
    browseEyebrow.textContent = 'Collection';
    browseTitle.textContent = coll.title;
    browseBlurb.textContent = coll.blurb;
  } else if (state.q) {
    browseEyebrow.textContent = 'Search';
    browseTitle.textContent = `“${state.q}”`;
    browseBlurb.textContent = `Closest matches from ${state.fallback ? 'the local reserve shelf' : 'Wallhaven'}, ${RES_LABELS[state.res]} or better.`;
  } else {
    browseEyebrow.textContent = 'The archive';
    browseTitle.textContent = 'Browse the archive';
    browseBlurb.textContent = `Wallhaven wallpapers · ${RES_LABELS[state.res]} and up`;
  }
}

function paintChips() {
  const chips = [];
  if (state.category !== 'all') chips.push({ label: `Category: ${CATEGORY_LABELS[state.category]}`, patch: { category: 'all' } });
  if (state.ratio !== 'any') chips.push({ label: `Shape: ${RATIO_LABELS[state.ratio]}`, patch: { ratio: 'any' }, clearsScreen: true });
  if (state.res !== 'hd') chips.push({ label: `${RES_LABELS[state.res]} and up`, patch: { res: 'hd' }, clearsScreen: true });
  if (state.color) chips.push({ label: `Colour: ${COLOR_MAP.get(state.color)}`, patch: { color: '' } });
  if (state.sort === 'toplist' && state.range !== '1M') chips.push({ label: RANGE_LABELS[state.range], patch: { range: '1M' } });
  const defSort = defaultSortFor(state.q);
  if (state.sort !== defSort) chips.push({ label: `Sort: ${SORT_LABELS[state.sort]}`, patch: { sort: defSort, range: '1M', seed: '' } });
  if (state.collection) {
    const coll = collections.find((c) => c.key === state.collection);
    chips.push({ label: coll ? coll.title : 'Collection', clearCollection: true });
  }

  const nodes = chips.map((chip) => h('button', {
    type: 'button',
    class: 'fchip',
    'aria-label': `Remove filter: ${chip.label}`,
    title: `Remove ${chip.label}`,
    onClick: () => {
      if (chip.clearCollection) {
        goToQuery(queryFromState(), { collection: '', history: 'push', force: true });
        return;
      }
      if (chip.clearsScreen) clearScreenMatch();
      goToQuery({ ...queryFromState(), ...chip.patch }, { history: 'push' });
    },
  }, h('span', {}, chip.label), h('span', { class: 'fchip__x', 'aria-hidden': 'true', icon: ICONS.close })));

  if (chips.length) {
    nodes.push(h('button', {
      type: 'button', class: 'fchip fchip--clear', title: 'Clear every filter',
      onClick: () => resetAllFilters('push'),
    }, 'Clear all'));
  }
  activeChipsEl.replaceChildren(...nodes);

  const count = chips.filter((chip) => !chip.clearCollection).length;
  filtersCount.hidden = count === 0;
  filtersCount.textContent = String(count);
}

function paintControls() {
  const source = state.source;
  $('#toolbar').hidden = source !== 'wallhaven';
  if (source !== 'wallhaven') closeFilters();
  for (const button of $$('[data-source]')) button.setAttribute('aria-pressed', button.dataset.source === source);
  const topics = TOPICS[source] || [];
  $('#topics').hidden = !topics.length;
  $('#topics').replaceChildren(...topics.map(topic => h('button',{
    class:'tag-chip', 'aria-pressed':(state.q || topics[0]) === topic, onClick:() => selectLibrary(source,topic),
  },fmt.capitalize(topic))));
  searchInput.placeholder = source === 'nasa' ? 'Search NASA' : 'Search Wallhaven';
  if (document.activeElement !== searchInput) searchInput.value = source === 'commons' ? '' : state.q;
  searchClear.hidden = searchInput.value.length === 0;

  for (const btn of $$('.seg__btn[data-filter]', filtersPanel)) {
    const filter = btn.dataset.filter;
    const value = btn.dataset.value;
    const current = filter === 'range' ? (state.sort === 'toplist' ? state.range : '1M') : state[filter];
    btn.setAttribute('aria-pressed', String(value) === String(current) ? 'true' : 'false');
  }
  rangeGroup.hidden = state.sort !== 'toplist';

  for (const btn of $$('.swatch', swatchesEl)) {
    const value = btn.dataset.value || '';
    btn.setAttribute('aria-pressed', value === state.color ? 'true' : 'false');
  }
  colorNameEl.textContent = state.color ? `· ${COLOR_MAP.get(state.color)}` : '';

  paintSortOptions();
  fitsBtn.setAttribute('aria-pressed', screenMatch ? 'true' : 'false');
  paintChips();
  paintBrowseHeading();
}

function openFilters() {
  filtersPanel.hidden = false;
  filtersToggle.setAttribute('aria-expanded', 'true');
}

function closeFilters() {
  filtersPanel.hidden = true;
  filtersToggle.setAttribute('aria-expanded', 'false');
}

function resetAllFilters(historyMode = 'push') {
  clearScreenMatch();
  const fresh = emptyQuery();
  fresh.q = state.q;
  fresh.sort = defaultSortFor(state.q);
  goToQuery(fresh, { collection: '', history: historyMode, force: true });
}

function fullReset(historyMode = 'push') {
  clearScreenMatch();
  goToQuery(emptyQuery(), { collection: '', history: historyMode, force: true });
}

function screenProfile() {
  const dpr = window.devicePixelRatio || 1;
  const screenW = Math.round((window.screen && window.screen.width ? window.screen.width : 1920) * dpr);
  const screenH = Math.round((window.screen && window.screen.height ? window.screen.height : 1080) * dpr);
  const sw = screenW > 0 ? screenW : 1920;
  const sh = screenH > 0 ? screenH : 1080;
  const landscape = sw >= sh;
  const longEdge = Math.max(sw, sh);
  const shortEdge = Math.min(sw, sh);
  const aspect = longEdge / shortEdge;

  let res = longEdge > 1920 ? '4k' : 'hd';
  if (longEdge >= 7680) res = '8k';
  else if (longEdge >= 5120) res = '5k';

  let ratio;
  if (aspect <= 1.15) ratio = 'square';
  else if (landscape) ratio = aspect >= 2.1 ? 'ultrawide' : 'landscape';
  else ratio = 'portrait';

  return { ratio, res, width: sw, height: sh };
}

function onFitsClick() {
  if (screenMatch) {
    const previous = screenMatchPrev || { ratio: 'any', res: 'hd' };
    clearScreenMatch();
    goToQuery({ ...queryFromState(), ratio: previous.ratio, res: previous.res }, { history: 'push' });
    return;
  }
  const profile = screenProfile();
  const previous = { ratio: state.ratio, res: state.res };
  screenMatch = true;
  screenMatchPrev = previous;
  const label = `Matched to this screen: ${RATIO_LABELS[profile.ratio]} · ${RES_LABELS[profile.res]} and up.`;
  if (state.ratio === profile.ratio && state.res === profile.res) {
    paintControls();
    showToast(label);
    return;
  }
  goToQuery({ ...queryFromState(), ratio: profile.ratio, res: profile.res }, { history: 'push' });
  showToast(label);
}

/* ─────────────────────────── Query transitions ─────────────────────────── */

function selectLibrary(source, q = '') {
  clearTimeout(searchTimer);
  clearScreenMatch();
  closeFilters();
  goToQuery({...emptyQuery(), source, q, sort:defaultSortFor(q)}, {collection:'',scroll:true});
}

function goToQuery(patch = {}, opts = {}) {
  const next = { ...queryFromState(), ...patch };
  const q = normQ(next.q);
  const category = pick(CATEGORIES, next.category, 'all');
  const ratio = pick(RATIOS, next.ratio, 'any');
  const res = pick(RESOLUTIONS, next.res, 'hd');
  const colorRaw = String(next.color ?? '').replace('#', '').toLowerCase();
  const color = COLOR_MAP.has(colorRaw) ? colorRaw : '';
  const sort = normalizeSort(q, pick(SORTS, next.sort, defaultSortFor(q)));
  const range = sort === 'toplist' ? pick(RANGES, next.range, '1M') : '1M';
  let seed = String(next.seed ?? '').toLowerCase();
  if (sort !== 'random' || !/^[a-z0-9]{6}$/.test(seed)) seed = '';

  const source = next.source;
  const changedCore = source !== state.source || q !== state.q || category !== state.category || ratio !== state.ratio || res !== state.res
    || color !== state.color || sort !== state.sort || range !== state.range || seed !== state.seed;
  const prevCollection = state.collection;
  let collection = opts.collection !== undefined ? (opts.collection || '') : (changedCore ? '' : prevCollection);
  if (collection && collections.length && !collections.some((c) => c.key === collection)) collection = '';
  const wasSaved = state.view === 'saved';

  Object.assign(state, { source, q, category, ratio, res, color, sort, range, seed, collection, view: 'browse' });
  applyViewVisibility();
  paintControls();
  if (wasSaved) refreshSavedUI();

  const changed = changedCore || collection !== prevCollection || wasSaved;
  if (!changed && !opts.force) {
    if (opts.scroll) scrollToBrowse();
    return;
  }

  state.page = 1;
  state.items = [];
  state.lastPage = 1;
  state.total = 0;
  state.error = null;
  state.fallback = false;
  fallbackFlag.page = false;
  updateNotice();
  renderedIds = new Set();
  syncUrl(opts.history || 'push');
  if (opts.scroll) scrollToBrowse();
  loadPage({ reset: true });
}

/* ─────────────────────────── Views: browse / saved ─────────────────────────── */

let savedReturnY = 0;

function applyViewVisibility() {
  const inSaved = state.view === 'saved';
  coverSection.hidden = inSaved;
  collectionsSection.hidden = inSaved;
  browseSection.hidden = inSaved;
  savedSection.hidden = !inSaved;
}

function showView(view, { history: historyMode = 'push', scroll = true } = {}) {
  const target = view === 'saved' ? 'saved' : 'browse';
  if (state.view === target) {
    if (target === 'saved' && scroll) window.scrollTo({ top: 0, behavior: 'auto' });
    return;
  }
  if (target === 'saved') savedReturnY = window.scrollY;
  state.view = target;
  applyViewVisibility();
  if (target === 'saved') renderSaved();
  else if (!state.items.length && !state.loading) loadPage({ reset: true });
  refreshSavedUI();
  syncUrl(historyMode);
  if (scroll) {
    if (target === 'saved') window.scrollTo({ top: 0, behavior: 'auto' });
    else window.scrollTo({ top: Math.max(0, savedReturnY), behavior: 'auto' });
  }
}

function refreshSavedUI() {
  const list = savedStore.all();
  savedCountEl.textContent = String(list.length);
  savedCountEl.classList.toggle('has-items', list.length > 0);
  navSaved.setAttribute('aria-pressed', state.view === 'saved' ? 'true' : 'false');
  savedNote.textContent = list.length ? `${fmt.int(list.length)} saved in this browser` : '';
  if (state.view === 'saved') renderSaved();
}

function renderSaved() {
  const list = savedStore.all();
  list.forEach(remember);
  savedEmpty.hidden = list.length > 0;
  savedGrid.hidden = list.length === 0;
  savedGrid.replaceChildren(...list.map((piece) => buildCard(piece)));
}

function syncAllSaveButtons() {
  const ids = new Set(savedStore.all().map((piece) => piece.id));
  for (const btn of $$('.card__act--save[data-id]')) {
    const saved = ids.has(btn.dataset.id);
    btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
    btn.setAttribute('aria-label', saved ? 'Remove from Saved' : 'Save wallpaper');
    btn.title = saved ? 'Saved — click to remove' : 'Save';
  }
}

function toggleSave(piece) {
  if (!piece || !piece.id) return false;
  remember(piece);
  const result = savedStore.toggle(piece);
  if (!result) {
    showToast('Couldn’t update Saved — this browser is blocking local storage.');
    return false;
  }
  refreshSavedUI();
  if (state.view !== 'saved') syncAllSaveButtons();
  if (detail.id === piece.id) paintDetailSave(piece.id);
  showToast(result.saved ? 'Saved.' : 'Removed from Saved.');
  return result.saved;
}

/* ─────────────────────────── Detail dialog ─────────────────────────── */

const detail = {
  id: null,
  piece: null,
  data: null,
  list: [],
  index: 0,
  tags: [],
  firstTag: '',
  controller: null,
  seq: 0,
  imageToken: 0,
  mode: 'plain',
};

function setMode(mode, { animate = true } = {}) {
  const next = ['plain', 'desktop', 'phone'].includes(mode) ? mode : 'plain';
  detail.mode = next;
  detailStage.dataset.mode = next;
  for (const btn of $$('.modes__btn', detailStage)) {
    const on = btn.dataset.mode === next;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  phoneDateEl.textContent = fmt.dateLock(new Date());
  if (animate) {
    deviceEl.classList.remove('is-switching');
    void deviceEl.offsetWidth;
    deviceEl.classList.add('is-switching');
  }
}

function paintDetailImage(piece, title, tags) {
  const token = ++detail.imageToken;
  if (!piece) {
    detailImg.removeAttribute('src');
    detailImg.alt = '';
    detailStage.classList.add('is-loading');
    return;
  }
  const tagNames = (tags || []).map((t) => t.name).filter(Boolean).slice(0, 4);
  detailImg.alt = `${title}${piece.resolution ? ` — ${fmt.resolution(piece)}` : ''} wallpaper${tagNames.length ? ` · ${tagNames.join(', ')}` : ''}`;

  const thumb = piece.thumbUrl || piece.previewUrl;
  // Commons originals can be large panoramas. Reserve those for downloads.
  const fullUrl = piece.source === 'commons' ? thumb.replace('/500px-', '/1280px-') : piece.previewUrl || thumb;
  detailStage.classList.add('is-loading');
  detailImg.onload = () => {
    if (token === detail.imageToken) detailStage.classList.remove('is-loading');
  };
  detailImg.onerror = () => {
    if (token === detail.imageToken) detailStage.classList.remove('is-loading');
  };
  detailImg.src = thumb;
  if (thumb && fullUrl && fullUrl !== thumb) {
    const full = new Image();
    full.decoding = 'async';
    full.onload = () => {
      if (token === detail.imageToken && detail.id) detailImg.src = fullUrl;
    };
    full.src = fullUrl;
  }
}

function appendDot(parent) {
  parent.append(h('span', { class: 'dot', 'aria-hidden': 'true' }, '·'));
}

function paintDetailBy(piece, { pending, error }) {
  detailBy.replaceChildren();
  if (error && detail.data === null && piece) detailBy.title = error.message || '';
  else detailBy.removeAttribute('title');
  if (!piece) {
    detailBy.textContent = pending ? 'Fetching the details…' : '';
    return;
  }
  const source = piece.source;
  if (source !== 'wallhaven' && source !== 'local') {
    detailBy.textContent = detail.data?.uploader || sourceLabel(piece);
    return;
  }
  if (source === 'local') {
    detailBy.append('From the local reserve shelf');
  } else if (detail.data && detail.data.uploader) {
    detailBy.append('Uploaded by ', h('strong', {}, detail.data.uploader));
  } else {
    detailBy.append('Uploaded to Wallhaven');
  }
  appendDot(detailBy);
  detailBy.append(CATEGORY_LABELS[piece.category] || fmt.capitalize(piece.category || 'general'));
  const added = fmt.dateShort(piece.createdAt);
  if (added) {
    appendDot(detailBy);
    detailBy.append(added);
  }
  if (error && detail.data === null) {
    appendDot(detailBy);
    detailBy.append(h('span', { style: 'color: var(--ink-3)' }, 'details unavailable right now'));
  }
}

function paintDetailSpecs(piece) {
  if (!piece) {
    detailSpecs.replaceChildren();
    return;
  }
  const rows = [
    ['Resolution', fmt.resolution(piece)],
    ['Shape', shapeText(piece)],
    ['File', fileText(piece)],
  ];
  if (piece.source === 'wallhaven') rows.push(['Views',fmt.int(piece.views)],['Favourited',fmt.int(piece.favorites)]);
  const added = fmt.dateShort(piece.createdAt);
  if (added) rows.push(['Added', added]);
  detailSpecs.replaceChildren(...rows.map(([label, value]) => h('div', { class: 'spec' },
    h('dt', {}, label), h('dd', { title: value }, value))));
}

function paintDetailTags(tags, { pending, error }) {
  if (pending && tags.length === 0) {
    detailTagsWrap.hidden = true;
    return;
  }
  detailTagsWrap.hidden = false;
  if (tags.length === 0) {
    detailTags.replaceChildren(h('p', { class: 'detail__tags-note' },
      error ? 'Tags aren’t available right now.' : 'No tags on this one.'));
    return;
  }
  detailTags.replaceChildren(...tags.map((tag) => h('button', {
    type: 'button',
    class: 'tag-chip',
    'data-tag': tag.name,
    title: tag.category && tag.category !== 'Reserve shelf' ? `${fmt.capitalize(tag.category)} tag — search similar` : `Search “${tag.name}”`,
  }, `#${tag.name}`)));
}

function paintDetailSource(piece, { pending }) {
  detailSource.replaceChildren();
  if (!piece) return;
  if (piece.source === 'local') {
    detailSource.append(h('span', { class: 'detail__source-note' }, 'From the local reserve shelf — no external page.'));
    return;
  }
  const pageUrl = safeHttpUrl(piece.pageUrl, `https://wallhaven.cc/w/${encodeURIComponent(piece.id)}`);
  detailSource.append(h('a', { href: pageUrl, target: '_blank', rel: 'noopener noreferrer' },
    iconSpan(ICONS.external), `View on ${sourceLabel(piece)}`));
  const sourceUrl = !pending && detail.data ? safeHttpUrl(detail.data.sourceUrl, null) : null;
  if (sourceUrl) {
    detailSource.append(h('a', { href: sourceUrl, target: '_blank', rel: 'noopener noreferrer' },
      iconSpan(ICONS.external), 'Original source'));
  }
}

function paintDetailSave(id) {
  const saved = Boolean(id) && savedStore.has(id);
  detailSaveBtn.setAttribute('aria-pressed', saved ? 'true' : 'false');
  detailSaveLabel.textContent = saved ? 'Saved' : 'Save';
}

function paintDetailCount() {
  const total = detail.list.length;
  if (total > 1) {
    const current = Math.min(Math.max(detail.index, 0), total - 1);
    detailCountEl.textContent = `${String(current + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
  } else {
    detailCountEl.textContent = '';
  }
  detailPrevBtn.disabled = total < 2;
  detailNextBtn.disabled = total < 2;
}

function paintDetail(piece, data, opts = {}) {
  const pending = Boolean(opts.pending);
  const error = opts.error || null;
  const tags = data && Array.isArray(data.tags) ? data.tags.filter((tag) => tag && tag.name) : [];
  detail.tags = tags;
  detail.firstTag = tags.length ? tags[0].name : '';

  const title = piece ? displayTitle(piece) : (pending ? 'Loading…' : 'Wallpaper');
  detailEyebrow.textContent = piece ? sourceLabel(piece) : 'Wallpaper';
  detailTitle.textContent = title;

  paintDetailImage(piece, title, tags);
  paintDetailBy(piece, { pending, error });
  paintDetailSpecs(piece);
  paintDetailTags(tags, { pending, error });
  if (!tags.length && piece?.source !== 'wallhaven') detailTagsWrap.hidden = true;
  paintDetailSource(piece, { pending });

  detailMoreBtn.hidden = !detail.firstTag;
  detailDownloadBtn.disabled = !piece;
  detailSaveBtn.disabled = !piece;
  paintDetailSave(piece ? detail.id : null);
  paintDetailCount();
}

function openDetail(id, opts = {}) {
  if (!id) return;
  const piece = opts.piece || summaryCache.get(id) || null;
  if (!opts.keepList) {
    const list = Array.isArray(opts.list) && opts.list.length ? opts.list.slice() : [id];
    const index = list.indexOf(id);
    detail.list = index >= 0 ? list : [id];
    detail.index = index >= 0 ? index : 0;
  }
  detail.id = id;
  detail.piece = piece;
  detail.data = null;
  detail.tags = [];
  detail.firstTag = '';

  const seq = ++detail.seq;
  if (detail.controller) detail.controller.abort();
  detail.controller = new AbortController();

  const firstOpen = !dialog.open;
  if (firstOpen) {
    dialog.append(toastEl);
    dialog.showModal();
    docEl.classList.add('has-modal');
    setMode('plain', { animate: false });
  }
  if (!opts.fromHistory) syncUrl('push');

  paintDetail(piece, null, { pending: true });

  fetchDetail(id, { signal: detail.controller.signal })
    .then((data) => {
      if (seq !== detail.seq) return;
      detail.data = data || null;
      if (data && data.piece) {
        detail.piece = data.piece;
        remember(data.piece);
      }
      paintDetail(detail.piece || piece, detail.data, { pending: false });
    })
    .catch((err) => {
      if (err && err.name === 'AbortError') return;
      if (seq !== detail.seq) return;
      detail.data = null;
      if (err instanceof ApiError && err.code === 'NOT_FOUND' && !piece) {
        showToast('That wallpaper isn’t in the archive.');
        closeDetail();
        return;
      }
      paintDetail(piece, null, { pending: false, error: err });
    });
}

function teardownDetail() {
  document.body.append(toastEl);
  if (dialog.open) dialog.close();
  docEl.classList.remove('has-modal');
  detail.seq++;
  if (detail.controller) {
    detail.controller.abort();
    detail.controller = null;
  }
  detail.id = null;
  detail.piece = null;
  detail.data = null;
  detail.tags = [];
  detail.firstTag = '';
  detail.imageToken++;
}

function closeDetail(opts = {}) {
  if (!dialog.open && !detail.id) return;
  const fromHistory = Boolean(opts.fromHistory);
  const hadPushedEntry = Boolean(history.state && history.state.faroDetail);
  teardownDetail();
  if (fromHistory || opts.keepUrl) return;
  if (hadPushedEntry) history.back();
  else syncUrl('replace');
}

function replaceDetailUrl() {
  if (!dialog.open) return;
  history.replaceState({ ...(history.state || {}), faro: true }, '', buildUrl());
}

function stepDetail(delta) {
  if (detail.list.length < 2) return;
  const total = detail.list.length;
  const index = (detail.index + delta + total) % total;
  if (index === detail.index) return;
  const id = detail.list[index];
  if (!id || id === detail.id) return;
  detail.index = index;
  openDetail(id, { fromHistory: true, piece: summaryCache.get(id) || null, keepList: true });
  replaceDetailUrl();
}

function browseFromDetail(tagName) {
  const q = normQ(tagName || '');
  teardownDetail();
  clearScreenMatch();
  const patch = q ? { source:'wallhaven', q, category: 'all', ratio: 'any', color: '', sort: 'relevance', range: '1M', seed: '' } : {};
  goToQuery({ ...queryFromState(), ...patch }, { history: 'replace', scroll: true, force: true });
}

function searchTag(tagName) {
  const q = normQ(tagName || '');
  if (!q) return;
  clearScreenMatch();
  goToQuery({ ...queryFromState(), source:'wallhaven', q, category: 'all', ratio: 'any', color: '', sort: 'relevance', range: '1M', seed: '' },
    { history: 'push', scroll: true });
}

/* ─────────────────────────── Cards & images ─────────────────────────── */

let renderedIds = new Set();

function wireImage(img, holder, brokenClass = 'is-broken', loadedClass = 'is-loaded') {
  const done = () => {
    img.classList.add(loadedClass);
    holder.classList.remove(brokenClass);
  };
  const fail = () => {
    img.classList.remove(loadedClass);
    holder.classList.add(brokenClass);
  };
  img.addEventListener('load', done, { once: true });
  img.addEventListener('error', fail, { once: true });
  if (img.complete && img.getAttribute('src')) {
    if (img.naturalWidth > 0) done();
    else fail();
  }
}

function buildCard(piece) {
  const saved = savedStore.has(piece.id);
  const w = Number(piece.width) || 16;
  const ht = Number(piece.height) || 9;

  const img = h('img', { src: piece.thumbUrl, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' });
  const openBtn = h('button', {
    type: 'button', class: 'card__open', 'data-action': 'open',
    'aria-label': `Preview ${fmt.resolution(piece)} wallpaper${piece.title ? `: ${piece.title}` : ''}`,
    title: 'Preview',
  }, img);
  const frame = h('div', { class: 'card__frame', style: `aspect-ratio: ${w} / ${ht}` }, openBtn);
  wireImage(img, frame);

  const saveBtn = h('button', {
    type: 'button', class: 'card__act card__act--save', 'data-action': 'save', 'data-id': piece.id,
    'aria-pressed': saved ? 'true' : 'false',
    'aria-label': saved ? 'Remove from Saved' : 'Save wallpaper',
    title: saved ? 'Saved — click to remove' : 'Save',
    icon: ICONS.heart,
  });
  const downloadBtn = h('button', {
    type: 'button', class: 'card__act card__act--dl', 'data-action': 'download',
    'aria-label': 'Download wallpaper', title: 'Download', icon: ICONS.download,
  });
  frame.append(saveBtn, downloadBtn);

  const meta = h('div', { class: 'card__meta' },
    h('span', { class: 'card__res' }, fmt.resolution(piece)),
    h('span', { class: 'card__cat' }, piece.source === 'wallhaven' ? piece.category : sourceLabel(piece)));

  return h('article', { class: 'card', 'data-id': piece.id },
    frame,
    meta,
    piece.title ? h('h3', { class: 'card__title' }, piece.title) : null);
}

function onCardAreaClick(event) {
  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;
  const card = actionEl.closest('.card');
  if (!card) return;
  const id = card.dataset.id;
  const piece = summaryCache.get(id);
  const action = actionEl.dataset.action;

  if (action === 'open') {
    const savedArea = Boolean(card.closest('#saved-grid'));
    const list = savedArea ? savedStore.all().map((item) => item.id) : state.items.map((item) => item.id);
    openDetail(id, { list, piece });
  } else if (action === 'save') {
    if (piece) toggleSave(piece);
  } else if (action === 'download') {
    runDownload(id, actionEl, null, 'Download');
  }
}

/* ─────────────────────────── Downloads ─────────────────────────── */

async function runDownload(id, btn, labelEl, idleLabel = 'Download') {
  if (!id || (btn && btn.disabled)) return;
  if (btn) {
    btn.disabled = true;
    btn.classList.add('is-busy');
  }
  if (labelEl) labelEl.textContent = 'Preparing…';
  try {
    const { blob, filename } = await downloadWallpaper(id);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    showToast(`Downloaded ${filename}`);
  } catch (err) {
    const message = err instanceof ApiError ? err.message : 'Download failed. Try again in a moment.';
    showToast(message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('is-busy');
    }
    if (labelEl) labelEl.textContent = idleLabel;
  }
}

/* ─────────────────────────── Browse: fetching & rendering ─────────────────────────── */

let pageSeq = 0;
let pageAbort = null;

const SKELETON_SHAPES = [[16, 10], [4, 5], [3, 2], [16, 9], [1, 1], [2, 3], [5, 4], [3, 4], [16, 10]];

function renderSkeletons(count = 9) {
  const cards = [];
  for (let i = 0; i < count; i += 1) {
    const [w, ht] = SKELETON_SHAPES[i % SKELETON_SHAPES.length];
    cards.push(h('div', { class: 'card card--skeleton', 'aria-hidden': 'true' },
      h('span', { class: 'skeleton card__sk', style: `aspect-ratio: ${w} / ${ht}; display: block; width: 100%; border-radius: 3px;` }),
      h('div', { class: 'card__meta' },
        h('span', { class: 'skeleton sk-line', style: 'width: 36%;' }),
        h('span', { class: 'skeleton sk-line', style: 'width: 22%;' }))));
  }
  grid.replaceChildren(...cards);
}

function toRequestParams(pageNo) {
  if (state.source !== 'wallhaven') return {source:state.source, q:state.q, page:pageNo};
  const params = {
    page: pageNo,
    category: state.category,
    ratio: state.ratio,
    res: state.res,
    sort: state.sort,
  };
  if (state.q) params.q = state.q;
  if (state.color) params.color = state.color;
  if (state.sort === 'toplist') params.range = state.range;
  if (state.sort === 'random' && state.seed) params.seed = state.seed;
  return params;
}

function setGridBusy(busy) {
  grid.setAttribute('aria-busy', busy ? 'true' : 'false');
}

function hideGridStates() {
  gridEmpty.hidden = true;
  gridError.hidden = true;
}

function updateGridFoot() {
  const hasItems = state.items.length > 0;
  const more = hasItems && state.page < state.lastPage && !state.loading;
  loadMoreBtn.textContent = state.error ? 'Retry next page' : 'Load more';
  loadMoreBtn.hidden = !(more && !state.loadingMore);
  gridLoader.hidden = !state.loadingMore;
  const ended = hasItems && !state.loading && !state.loadingMore && state.page >= state.lastPage && !state.error;
  gridEnd.hidden = !ended;
  if (ended) {
    gridEnd.textContent = state.total > state.items.length
      ? `Showing ${fmt.int(state.items.length)} of ${fmt.int(state.total)} — that’s the end of the list.`
      : 'That’s everything for this search.';
  }
}

function paintBrowseMeta() {
  $('#jump').hidden = state.lastPage < 2 || !state.items.length;
  $('#jump-page').max = state.lastPage;
  if (document.activeElement !== $('#jump-page')) $('#jump-page').value = state.page;
  if (!state.items.length) {
    browseCount.textContent = state.fallback ? 'Reserve shelf' : '';
    return;
  }
  if (state.fallback) {
    browseCount.textContent = `Reserve shelf · ${fmt.int(state.items.length)} shown`;
    return;
  }
  const total = fmt.int(state.total || state.items.length);
  browseCount.textContent = state.lastPage > 1
    ? `${total} wallpapers · page ${fmt.int(state.page)} of ${fmt.int(state.lastPage)}`
    : `${total} wallpapers`;
}

function renderGrid({ reset = false } = {}) {
  if (reset) {
    grid.replaceChildren();
    renderedIds = new Set();
  }
  const fragment = document.createDocumentFragment();
  for (const piece of state.items) {
    if (!piece || !piece.id || renderedIds.has(piece.id)) continue;
    renderedIds.add(piece.id);
    remember(piece);
    fragment.append(buildCard(piece));
  }
  grid.append(fragment);
  gridEmpty.hidden = state.items.length > 0;
  gridError.hidden = true;
}

function renderGridFailure() {
  renderedIds = new Set();
  grid.replaceChildren();
  gridEmpty.hidden = true;
  gridError.hidden = false;
}

async function loadPage({ reset = false, start = 1 } = {}) {
  if (reset) {
    if (pageAbort) pageAbort.abort();
    pageAbort = new AbortController();
  } else {
    if (state.loading || state.loadingMore) return;
    if (state.page >= state.lastPage) return;
    if (!pageAbort) pageAbort = new AbortController();
  }

  const seq = ++pageSeq;
  const pageNo = reset ? start : state.page + 1;
  const signal = pageAbort.signal;

  if (reset) {
    $('#jump').hidden = true;
    state.loading = true;
    state.loadingMore = false;
    state.error = null;
    hideGridStates();
    gridEnd.hidden = true;
    loadMoreBtn.hidden = true;
    gridLoader.hidden = true;
    browseCount.textContent = '';
    renderSkeletons(9);
  } else {
    state.loadingMore = true;
  }
  setGridBusy(true);
  updateGridFoot();

  try {
    const data = await fetchWallpapers(toRequestParams(pageNo), { signal });
    if (seq !== pageSeq) return;

    const incoming = data && Array.isArray(data.items) ? data.items : [];
    if (!reset && data.fallback) throw new ApiError('Wallhaven is unavailable. Retry this page shortly.');
    if (reset) {
      state.items = incoming;
      state.page = data.page || 1;
      state.lastPage = data.lastPage || 1;
      state.total = data.total || incoming.length;
    } else {
      const seen = new Set(state.items.map((piece) => piece.id));
      const fresh = incoming.filter((piece) => piece && piece.id && !seen.has(piece.id));
      state.items = state.items.concat(fresh);
      state.page = data.page || pageNo;
      state.lastPage = data.lastPage || state.lastPage;
      state.total = data.total || state.total;
    }
    state.fallback = Boolean(data.fallback);
    state.error = null;
    fallbackFlag.page = state.fallback;
    updateNotice();

    if (state.sort === 'random' && data.seed && data.seed !== state.seed) {
      state.seed = data.seed;
      syncUrl('replace');
    }

    renderGrid({ reset });
    paintBrowseMeta();
    paintBrowseHeading();
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    if (seq !== pageSeq) return;
    const message = err instanceof ApiError ? err.message : 'Something went wrong while loading wallpapers.';
    state.error = message;
    if (reset) {
      state.items = [];
      state.total = 0;
      renderGridFailure();
      paintBrowseMeta();
    } else {
      showToast(message);
    }
  } finally {
    if (seq === pageSeq) {
      state.loading = false;
      state.loadingMore = false;
      setGridBusy(false);
      updateGridFoot();
    }
  }
}

function initGridObserver() {
  if (!('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      if (state.view !== 'browse' || state.loading || state.loadingMore || state.error) return;
      if (state.page < state.lastPage && state.items.length > 0 && state.page % 4) loadPage({ reset: false });
    }
  }, { rootMargin: '900px 0px' });
  observer.observe(gridSentinel);
}

/* ─────────────────────────── Search ─────────────────────────── */

let searchTimer = 0;

function commitSearch(raw, historyMode = 'replace') {
  const q = normQ(raw);
  if (state.source !== 'wallhaven' && state.source !== 'nasa') {
    goToQuery({...emptyQuery(),q,sort:defaultSortFor(q)},{history:historyMode,scroll:true});
    return;
  }
  if (q === state.q && state.view === 'browse' && !state.collection) return;
  let sort = state.sort;
  if (q !== state.q) {
    if (sort === defaultSortFor(state.q)) sort = defaultSortFor(q);
  }
  clearScreenMatch();
  goToQuery({ ...queryFromState(), q, sort }, { history: historyMode, scroll: true });
}

/* ─────────────────────────── Event wiring ─────────────────────────── */

function bindEvents() {
  $('#jump').addEventListener('submit', event => {
    event.preventDefault();
    const start = $('#jump-page').valueAsNumber;
    if (start >= 1 && start <= state.lastPage) {
      loadPage({reset:true,start});
      scrollToBrowse();
    }
  });
  $('#libraries').addEventListener('click', event => {
    const button = event.target.closest('[data-source]');
    if (button) selectLibrary(button.dataset.source);
  });
  $('#nav-browse').addEventListener('click', () => {
    if (state.view === 'saved') showView('browse',{scroll:false});
    scrollToBrowse();
  });
  // Search
  searchInput.addEventListener('input', () => {
    searchClear.hidden = searchInput.value.length === 0;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => commitSearch(searchInput.value, 'replace'), 340);
  });
  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(searchTimer);
    commitSearch(searchInput.value, 'replace');
    searchInput.blur();
    scrollToBrowse();
  });
  searchClear.addEventListener('click', () => {
    clearTimeout(searchTimer);
    searchInput.value = '';
    searchClear.hidden = true;
    if (state.view === 'saved' || state.q) commitSearch('', 'replace');
    searchInput.focus();
  });

  // Header
  $('#brand').addEventListener('click', (event) => {
    event.preventDefault();
    if (dialog.open) return;
    closeFilters();
    clearScreenMatch();
    const isDefault = state.view === 'browse' && !state.q && !state.collection && state.category === 'all'
      && state.source === 'wallhaven' && state.ratio === 'any' && state.res === 'hd' && !state.color && state.sort === 'favorites'
      && state.range === '1M' && !state.seed;
    if (isDefault) {
      paintControls();
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    } else {
      fullReset('push');
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
  });
  navCollections.addEventListener('click', () => {
    if (state.view === 'saved') showView('browse', { scroll: false, history: 'push' });
    closeFilters();
    collectionsSection.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  });
  navSaved.addEventListener('click', () => {
    if (state.view === 'saved') {
      showView('browse');
    } else {
      closeFilters();
      showView('saved');
    }
  });
  savedBack.addEventListener('click', () => showView('browse'));

  // Cover
  const openCover = () => {
    if (!coverData || !coverData.piece) return;
    openDetail(coverData.piece.id, { list: [coverData.piece.id], piece: coverData.piece });
  };
  coverPlate.addEventListener('click', openCover);
  coverPreviewBtn.addEventListener('click', openCover);
  coverMoreBtn.addEventListener('click', () => {
    const tag = coverData && Array.isArray(coverData.tags) ? coverData.tags[0] : '';
    if (tag) searchTag(tag);
  });
  coverDownloadBtn.addEventListener('click', () => {
    if (coverData && coverData.piece) {
      runDownload(coverData.piece.id, coverDownloadBtn, $('.btn__label', coverDownloadBtn), 'Download');
    }
  });
  coverTags.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-tag]');
    if (btn) searchTag(btn.dataset.tag);
  });

  // Collections
  collectionsGrid.addEventListener('click', (event) => {
    const btn = event.target.closest('.coll[data-key]');
    if (btn) applyCollection(btn.dataset.key);
  });

  // Filter toolbar
  filtersToggle.addEventListener('click', () => {
    if (filtersPanel.hidden) openFilters();
    else closeFilters();
  });
  filtersDone.addEventListener('click', () => {
    closeFilters();
    scrollToBrowse();
  });
  filtersReset.addEventListener('click', () => resetAllFilters('push'));
  filtersPanel.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-filter]');
    if (!btn) return;
    const filter = btn.dataset.filter;
    const value = btn.dataset.value ?? '';
    if (filter === 'category') {
      if (state.category === value) return;
      goToQuery({ ...queryFromState(), category: value }, { history: 'push' });
    } else if (filter === 'ratio') {
      if (state.ratio === value) return;
      clearScreenMatch();
      goToQuery({ ...queryFromState(), ratio: value }, { history: 'push' });
    } else if (filter === 'res') {
      if (state.res === value) return;
      clearScreenMatch();
      goToQuery({ ...queryFromState(), res: value }, { history: 'push' });
    } else if (filter === 'color') {
      const nextColor = state.color === value ? '' : value;
      goToQuery({ ...queryFromState(), color: nextColor }, { history: 'push' });
    } else if (filter === 'range') {
      if (state.range === value) return;
      goToQuery({ ...queryFromState(), range: value }, { history: 'push' });
    }
  });
  sortSelect.addEventListener('change', () => {
    const sort = pick(SORTS, sortSelect.value, defaultSortFor(state.q));
    goToQuery({ ...queryFromState(), sort, seed: '' }, { history: 'push' });
  });
  fitsBtn.addEventListener('click', onFitsClick);

  // Grids
  grid.addEventListener('click', onCardAreaClick);
  savedGrid.addEventListener('click', onCardAreaClick);
  loadMoreBtn.addEventListener('click', () => loadPage({ reset: false }));
  errorRetry.addEventListener('click', () => loadPage({ reset: true }));
  emptyReset.addEventListener('click', () => {
    closeFilters();
    fullReset('push');
  });

  // Detail dialog
  detailCloseBtn.addEventListener('click', () => closeDetail());
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDetail();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeDetail();
  });
  dialog.addEventListener('close', () => docEl.classList.remove('has-modal'));
  detailPrevBtn.addEventListener('click', () => stepDetail(-1));
  detailNextBtn.addEventListener('click', () => stepDetail(1));
  $('.modes', detailStage).addEventListener('click', (event) => {
    const btn = event.target.closest('.modes__btn');
    if (btn && btn.dataset.mode) setMode(btn.dataset.mode);
  });
  detailDownloadBtn.addEventListener('click', () => {
    if (detail.id && detail.piece) {
      runDownload(detail.id, detailDownloadBtn, $('.btn__label', detailDownloadBtn), 'Download');
    }
  });
  detailSaveBtn.addEventListener('click', () => {
    const piece = detail.piece || summaryCache.get(detail.id);
    if (piece) toggleSave(piece);
  });
  detailMoreBtn.addEventListener('click', () => {
    if (detail.firstTag) browseFromDetail(detail.firstTag);
  });
  detailTags.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-tag]');
    if (btn) browseFromDetail(btn.dataset.tag);
  });

  // Global keys
  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    if (dialog.open) {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepDetail(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepDetail(1);
      }
      return;
    }
    if (event.key === '/' && !typing && !event.altKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
      return;
    }
    if (event.key === 'Escape' && !filtersPanel.hidden) closeFilters();
  });

  // History
  window.addEventListener('popstate', () => {
    const next = parseUrl();
    const queryChanged = next.source !== state.source || next.q !== state.q || next.category !== state.category || next.ratio !== state.ratio
      || next.res !== state.res || next.color !== state.color || next.sort !== state.sort
      || (state.sort === 'toplist' && next.range !== state.range)
      || (state.sort === 'random' && next.seed !== state.seed)
      || next.collection !== state.collection;

    Object.assign(state, {
      source:next.source, q: next.q, category: next.category, ratio: next.ratio, res: next.res, color: next.color,
      sort: next.sort, range: next.range, seed: next.seed, collection: next.collection, view: next.view,
    });
    clearScreenMatch();
    applyViewVisibility();
    paintControls();
    refreshSavedUI();

    if (next.w) {
      if (!dialog.open || detail.id !== next.w) {
        openDetail(next.w, { fromHistory: true, piece: summaryCache.get(next.w) || null });
      }
    } else if (dialog.open) {
      closeDetail({ fromHistory: true });
    }

    if (queryChanged) {
      state.page = 1;
      state.items = [];
      state.lastPage = 1;
      state.total = 0;
      state.error = null;
      state.fallback = false;
      fallbackFlag.page = false;
      updateNotice();
      renderedIds = new Set();
      loadPage({ reset: true });
    }
  });

  // Saved shelf changed in another tab
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== savedStore.key) return;
    refreshSavedUI();
    syncAllSaveButtons();
    if (detail.id) paintDetailSave(detail.id);
  });

  window.addEventListener('online', () => {
    if (state.error && !state.loading && state.view === 'browse') loadPage({ reset: true });
  });
}

/* ─────────────────────────── Boot ─────────────────────────── */

function init() {
  initSwatches();
  const initial = parseUrl();
  Object.assign(state, {
    source:initial.source, q: initial.q, category: initial.category, ratio: initial.ratio, res: initial.res, color: initial.color,
    sort: initial.sort, range: initial.range, seed: initial.seed, collection: initial.collection, view: initial.view,
  });

  applyViewVisibility();
  paintCoverTitle();
  coverDate.textContent = fmt.dateLong();
  bindEvents();
  initGridObserver();
  paintControls();
  refreshSavedUI();
  if (state.view === 'saved') renderSaved();

  const collectionsReady = loadCollections();
  loadCover();
  if (state.view === 'browse') loadPage({ reset: true });

  if (initial.w) openDetail(initial.w, { fromHistory: true });
  else syncUrl('replace');
  if (initial.view === 'browse' && !initial.w && (location.search || location.hash === '#browse')) {
    scrollToBrowse();
    collectionsReady.then(() => {
      if (!dialog.open && state.source === initial.source && state.q === initial.q &&
          Math.abs(browseSection.getBoundingClientRect().top) < innerHeight) scrollToBrowse();
    });
  }
}

init();





const CFG = window.INKPATH_CONFIG || {};
const FIREBASE_ENABLED = Boolean(CFG.firebase && CFG.firebase.apiKey && CFG.firebase.projectId);
function getAppPin() {
  try {
    const saved = localStorage.getItem('inkpath_pin_v1');
    if (saved && /^\d{4}$/.test(saved)) return saved;
  } catch (_) {}
  return String(CFG.defaultPin || '1234');
}

const STYLE_META = {
  pencil: {
    label: 'Pencil Notebook', short: 'Pencil', emoji: '✏️', pinColor: '#d9c8a9',
    art: './assets/pencil.jpg', bg: '#fbf7ee', border: '#443f37', ink: '#2b2722',
    muted: '#696054', stampBg: '#ece4d3', stampInk: '#3f3930',
    fontTitle: 'bold 54px Caveat, cursive', fontBody: '38px Caveat, cursive', lineHeight: 46
  },
  watercolor: {
    label: 'Ink & Watercolor', short: 'Watercolor', emoji: '🎨', pinColor: '#98baa6',
    art: './assets/watercolor.jpg', bg: '#fdfaf5', border: '#5c7c6c', ink: '#2b322c',
    muted: '#5f6b61', stampBg: '#e4efe8', stampInk: '#365244',
    fontTitle: 'italic 600 46px Newsreader, Georgia, serif', fontBody: '30px Newsreader, Georgia, serif', lineHeight: 46
  },
  charcoal: {
    label: 'Charcoal', short: 'Charcoal', emoji: '🖤', pinColor: '#4c4944',
    art: './assets/charcoal.jpg', bg: '#e5e1d8', border: '#1f1d1a', ink: '#181614',
    muted: '#4d4841', stampBg: '#22201d', stampInk: '#f3efe7',
    fontTitle: '600 46px Newsreader, Georgia, serif', fontBody: '30px Newsreader, Georgia, serif', lineHeight: 46
  },
  comic: {
    label: 'Comic Panel', short: 'Comic', emoji: '💥', pinColor: '#ffe169',
    art: './assets/comic.jpg', bg: '#ffffff', border: '#111111', ink: '#111111',
    muted: '#444444', stampBg: '#ffe169', stampInk: '#111111',
    fontTitle: '700 46px "Comic Neue", Inter, sans-serif', fontBody: '30px "Comic Neue", Inter, sans-serif', lineHeight: 44
  }
};

const TODAY_ISO = new Date().toISOString().slice(0, 10);

const STARTER_ENTRIES = [];

let entries = loadLocalEntries();
let activeTab = 'timeline';
let selectedDate = null;
let selectedStyleFilter = 'all';
let notebookIndex = 0;
let activeEntryId = null;
let editingEntryId = null;
let existingArtOnEdit = null;
let existingAudioOnEdit = null;
let exportFormat = 'story';
let exportScope = 'daily';
let composerStyle = 'pencil';
let composerTextMode = 'verbatim';
let composerMedia = []; // { type, src, file }
let composerAudioUrl = null;
let composerAudioBlob = null;
let composerCustomCoords = null;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let leafletMap = null;
let leafletMarkers = [];
let pickerMap = null;
let pickerMarker = null;
let pinBuffer = '';

// Optional Firebase Handles
let fbAuth = null, fbDb = null, fbStorage = null, fbUser = null, fbMods = null;

function getHiddenStarterIds() {
  try {
    const raw = localStorage.getItem('inkpath_hidden_starters_v1');
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (_) { return new Set(); }
}

function hideStarterId(id) {
  const hidden = getHiddenStarterIds();
  hidden.add(id);
  try { localStorage.setItem('inkpath_hidden_starters_v1', JSON.stringify([...hidden])); } catch (_) {}
}

function loadLocalEntries() {
  const hidden = getHiddenStarterIds();
  try {
    const raw = localStorage.getItem('inkpath_entries_prod_v1');
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(e => e && e.id && !e.id.startsWith('starter-'));
      }
    }
  } catch (_) {}
  return STARTER_ENTRIES.filter(e => !hidden.has(e.id));
}

function saveLocalEntries() {
  try {
    const safe = entries.map(e => ({
      ...e,
      media: (e.media || []).filter(m => m.src && !m.src.startsWith('blob:'))
    }));
    localStorage.setItem('inkpath_entries_prod_v1', JSON.stringify(safe));
  } catch (_) {}
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

function escapeHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function googleMapsUrl(loc) {
  if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') {
    return 'https://www.google.com/maps';
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc.lat + ',' + loc.lng)}`;
}

function formatDisplayDate(iso) {
  const parts = String(iso || '').split('-').map(Number);
  if (parts.length !== 3) return iso;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function getFilteredEntries() {
  return entries
    .filter(e => (!selectedDate || e.date === selectedDate))
    .filter(e => (selectedStyleFilter === 'all' || e.style === selectedStyleFilter))
    .sort((a, b) => b.date.localeCompare(a.date));
}

function renderMediaStrip(entry, compact) {
  if (!entry.media || !entry.media.length) return '';
  const cls = `media-frame media-frame-${entry.style}`;
  return `
    <div class="grid ${entry.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-3 mt-3">
      ${entry.media.map(m => `
        <figure class="${cls}">
          ${m.type === 'video'
            ? (m.src && m.src.startsWith('idb://')
                ? `<video data-idb-src="${m.src}" controls playsinline preload="metadata" class="w-full ${compact ? 'max-h-36' : 'max-h-64'} object-cover rounded-[2px] bg-black"></video>`
                : `<video src="${m.src}" controls playsinline preload="metadata" class="w-full ${compact ? 'max-h-36' : 'max-h-64'} object-cover rounded-[2px] bg-black"></video>`)
            : `<img src="${m.src}" alt="Attached memory" class="w-full ${compact ? 'max-h-36' : 'max-h-64'} object-cover rounded-[2px]" />`
          }
          <figcaption class="text-[11px] font-semibold text-[#3f3930] mt-1.5 text-center font-sans tracking-wide truncate px-1">${escapeHtml(m.caption || (m.type === 'video' ? 'Video clip' : ''))}</figcaption>
        </figure>
      `).join('')}
    </div>`;
}

const DEFAULT_ARTS = new Set(Object.values(STYLE_META).map(s => s.art));

// Local IndexedDB storage for video clips (free tier avoids Firestore's 1MB cap)
const IDB_NAME = 'inkpath_media_v1';
const IDB_STORE = 'videos';
const idbVideoUrlCache = new Map();

function openMediaDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('No IndexedDB'));
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPutVideo(key, blob) {
  const db = await openMediaDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(blob, key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetVideoUrl(key) {
  if (!key || !key.startsWith('idb://')) return key;
  if (idbVideoUrlCache.has(key)) return idbVideoUrlCache.get(key);
  try {
    const db = await openMediaDB();
    const blob = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (!blob) return '';
    const url = URL.createObjectURL(blob);
    idbVideoUrlCache.set(key, url);
    return url;
  } catch (_) {
    return '';
  }
}

function hydrateIdbVideos(root = document) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('video[data-idb-src]').forEach(async v => {
    const key = v.getAttribute('data-idb-src');
    if (!key || v.dataset.idbLoaded === '1') return;
    v.dataset.idbLoaded = '1';
    const url = await idbGetVideoUrl(key);
    if (url) {
      v.src = url;
    } else {
      const cap = v.closest('figure')?.querySelector('figcaption');
      if (cap) cap.textContent = 'Video stored on another device';
    }
  });
}


function isValidImgSrc(src) {
  if (!src || typeof src !== 'string') return false;
  if (src.startsWith('blob:')) return false;
  if (src.startsWith('data:image/')) return src.length > 64;
  return /^(https?:\/\/|\.\/|\/)/i.test(src);
}

function getDisplayMedia(entry) {
  const meta = STYLE_META[entry.style] || STYLE_META.pencil;
  const mediaList = (entry.media || []).filter(m => m && isValidImgSrc(m.src) || (m && m.type === 'video' && m.src));
  const artUsable = isValidImgSrc(entry.art);
  const isDefaultArt = !artUsable || DEFAULT_ARTS.has(entry.art) || /assets\/(pencil|watercolor|charcoal|comic)\.jpg/i.test(entry.art);
  const coverPhoto = mediaList.find(m => m.type === 'photo' && m.isCover && isValidImgSrc(m.src))
    || mediaList.find(m => m.type === 'photo' && isValidImgSrc(m.src));
  if (isDefaultArt && coverPhoto) {
    return {
      heroSrc: coverPhoto.src,
      heroCaption: coverPhoto.caption || '',
      heroIsRealPhoto: true,
      restMedia: mediaList.filter(m => m !== coverPhoto)
    };
  }
  return {
    heroSrc: artUsable ? entry.art : meta.art,
    heroCaption: artUsable ? (entry.coverCaption || '') : '',
    heroIsRealPhoto: Boolean(!isDefaultArt && artUsable && entry.art.startsWith('data:image/')),
    restMedia: mediaList
  };
}

function buildEntryPageHTML(entry, compact = false) {
  const meta = STYLE_META[entry.style] || STYLE_META.pencil;
  const disp = getDisplayMedia(entry);
  return `
    <article ${compact ? `data-card-entry="${entry.id}" role="button" tabindex="0"` : ''} class="theme-${entry.style} ${compact ? 'cursor-pointer transition-transform active:scale-[0.99] hover:-translate-y-0.5' : ''} rounded-2xl p-4 sm:p-5 overflow-hidden flex flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="stamp-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-sans">
          <span>${meta.emoji}</span><span>${formatDisplayDate(entry.date)}</span>
        </span>
        <a href="${googleMapsUrl(entry.location)}" target="_blank" rel="noopener noreferrer" class="text-[11px] opacity-85 hover:opacity-100 hover:underline inline-flex items-center gap-1 font-sans" title="Open in Google Maps">
          <i data-lucide="map-pin" class="w-3 h-3"></i>${escapeHtml(entry.location?.label || 'Pinned location')}
          <i data-lucide="external-link" class="w-2.5 h-2.5 opacity-60"></i>
        </a>
      </div>
      <figure class="entry-hero-wrap rounded-xl overflow-hidden border border-black/15 bg-white m-0">
        <img src="${disp.heroSrc}" alt="${escapeHtml(disp.heroCaption || entry.title)}" class="w-full h-auto object-cover aspect-[4/3]" onerror="const fig=this.closest('figure'); if(fig) fig.style.display='none';" />
        ${disp.heroCaption ? `<figcaption class="text-[11px] font-semibold text-center py-1.5 px-2 bg-white/95 text-[#3f3930] font-sans border-t border-black/10 truncate">${escapeHtml(disp.heroCaption)}</figcaption>` : ''}
      </figure>
      <div>
        <div class="flex items-start justify-between gap-2">
          <h3 class="entry-title ${compact ? 'text-xl' : 'text-2xl sm:text-3xl'} font-bold leading-tight">${escapeHtml(entry.title)}</h3>
          <span class="mood-badge shrink-0 text-[10px] font-sans font-semibold px-2 py-0.5 rounded-md bg-black/8">${escapeHtml(entry.mood || 'Daily')}</span>
        </div>
        <p class="entry-body mt-2">${escapeHtml(entry.text)}</p>
      </div>
      ${entry.audioUrl ? `
        <div class="rounded-xl border border-dashed border-black/25 bg-white/75 p-2 flex items-center gap-2 font-sans">
          <i data-lucide="mic" class="w-3.5 h-3.5 text-[#b85d3b] shrink-0"></i>
          <audio src="${entry.audioUrl}" controls class="w-full h-7"></audio>
        </div>` : ''}
      ${renderMediaStrip({ ...entry, media: disp.restMedia }, compact)}
      <div class="flex items-center justify-between gap-2 pt-2 border-t border-black/10 font-sans">
        <span class="text-[10px] uppercase tracking-wider font-semibold opacity-70">${meta.short} · ${entry.textMode === 'polish' ? 'AI Polished' : 'Verbatim'}</span>
        <div class="flex items-center gap-1.5">
          ${compact ? `<button type="button" data-open-entry="${entry.id}" class="sketch-btn px-2.5 py-1.5 rounded-lg bg-black/8 hover:bg-black/15 text-[11px] font-semibold">Open</button>` : ''}
          <button type="button" data-share-entry="${entry.id}" class="sketch-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#24211c] text-[#fcfaf4] hover:bg-[#b85d3b] text-[11px] font-semibold">
            <i data-lucide="download" class="w-3 h-3"></i> Share
          </button>
        </div>
      </div>
    </article>`;
}

function bindEntryButtons(root) {
  hydrateIdbVideos(root);
  root.querySelectorAll('[data-open-entry]').forEach(btn => btn.addEventListener('click', e => {
    e.stopPropagation();
    openEntryModal(btn.dataset.openEntry);
  }));
  root.querySelectorAll('[data-share-entry]').forEach(btn => btn.addEventListener('click', e => {
    e.stopPropagation();
    openShareModal(btn.dataset.shareEntry);
  }));
  root.querySelectorAll('[data-card-entry]').forEach(card => {
    card.addEventListener('click', e => {
      if (e.target.closest('a, button, audio, video, input, select, textarea')) return;
      openEntryModal(card.dataset.cardEntry);
    });
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openEntryModal(card.dataset.cardEntry);
      }
    });
  });
}

function renderCalendar() {
  const now = new Date();
  const yr = now.getFullYear(), mo = now.getMonth();
  document.getElementById('calendar-month-title').textContent = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const days = new Date(yr, mo + 1, 0).getDate();
  const startDow = new Date(yr, mo, 1).getDay();
  const datesMap = new Set(entries.map(e => e.date));

  let html = '';
  for (let i = 0; i < startDow; i++) html += '<div></div>';
  for (let day = 1; day <= days; day++) {
    const iso = `${yr}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const has = datesMap.has(iso);
    const sel = selectedDate === iso;
    html += `<button type="button" data-cal-date="${iso}" class="h-9 rounded-xl text-xs font-semibold flex flex-col items-center justify-center transition ${
      sel ? 'bg-[#24211c] text-[#fcfaf4]' : has ? 'bg-[#efe7d8] text-[#24211c] hover:bg-[#e5d9c3]' : iso === TODAY_ISO ? 'border border-[#b85d3b] text-[#b85d3b]' : 'text-[#6c6458] hover:bg-[#24211c]/5'
    }"><span>${day}</span>${has ? `<span class="w-1.5 h-1.5 rounded-full ${sel ? 'bg-[#ffe169]' : 'bg-[#b85d3b]'} mt-0.5"></span>` : ''}</button>`;
  }
  const grid = document.getElementById('calendar-grid');
  grid.innerHTML = html;
  grid.querySelectorAll('[data-cal-date]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedDate = selectedDate === btn.dataset.calDate ? null : btn.dataset.calDate;
      renderAll();
    });
  });
  document.getElementById('filter-status-text').textContent = selectedDate ? `Filtered to ${formatDisplayDate(selectedDate)}` : 'Showing all entries · Tap an inked day to filter';
  document.getElementById('clear-date-filter').classList.toggle('hidden', !selectedDate);
}

function buildPathConnectorSVG(style, stepLabel) {
  const strokeMap = {
    pencil: '#4a443b',
    watercolor: '#5c7c6c',
    charcoal: '#1b1916',
    comic: '#111111'
  };
  const dotMap = {
    pencil: '#b85d3b',
    watercolor: '#c48374',
    charcoal: '#1b1916',
    comic: '#ffe169'
  };
  const stroke = strokeMap[style] || '#4a443b';
  const dot = dotMap[style] || '#b85d3b';
  const dash = style === 'charcoal' ? 'none' : style === 'comic' ? '6 4' : '4 5';
  const sw = style === 'comic' ? 3.5 : style === 'charcoal' ? 3 : 2.5;
  return `
    <div class="path-connector" aria-hidden="true">
      <svg viewBox="0 0 120 44" fill="none">
        <path d="M60 0 C 30 12, 90 30, 60 39" stroke="${stroke}" stroke-width="${sw}" stroke-dasharray="${dash}" stroke-linecap="round"/>
        <circle cx="60" cy="3" r="4" fill="${dot}" stroke="${stroke}" stroke-width="1.5"/>
        <path d="M53 33 L60 41 L67 33" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      </svg>
      ${stepLabel ? `<span class="path-connector-label">${stepLabel}</span>` : ''}
    </div>`;
}

function renderTimeline() {
  const feed = document.getElementById('timeline-feed');
  const list = getFilteredEntries();
  if (!list.length) {
    feed.innerHTML = `<div class="md:col-span-2 text-center py-12 bg-[#fcfaf4] rounded-2xl border border-dashed border-[#24211c]/25"><p class="text-sm font-bold">No sketch entries here yet</p><p class="text-xs text-[#6c6458] mt-1">Tap New Entry to sketch your day.</p></div>`;
    return;
  }

  // Group entries by date so same-day entries visibly connect into one InkPath
  const groups = new Map();
  list.forEach(e => {
    if (!groups.has(e.date)) groups.set(e.date, []);
    groups.get(e.date).push(e);
  });

  // Switch feed to single vertical reading column when days have multiple entries, else crisp 2-col grid
  const hasMulti = [...groups.values()].some(g => g.length > 1);
  feed.className = hasMulti ? 'max-w-xl mx-auto flex flex-col gap-7' : 'grid grid-cols-1 md:grid-cols-2 gap-6';

  const html = [];
  groups.forEach((dayEntries, dateIso) => {
    const inner = dayEntries.map((entry, idx) => {
      const card = buildEntryPageHTML(entry, true);
      if (idx < dayEntries.length - 1) {
        return card + buildPathConnectorSVG(entry.style, `same day · #${idx + 2}`);
      }
      return card;
    }).join('');

    html.push(`
      <div class="day-group">
        <div class="day-group-header">
          <span class="text-[11px] font-bold uppercase tracking-wider text-[#6c6458]">${formatDisplayDate(dateIso)}</span>
          ${dayEntries.length > 1 ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#b85d3b]/15 text-[#b85d3b]">● ${dayEntries.length} connected moments</span>` : ''}
        </div>
        ${inner}
      </div>
    `);
  });

  feed.innerHTML = html.join('');
  bindEntryButtons(feed);
}

function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function topMoodOf(list) {
  const counts = {};
  list.forEach(e => { const m = e.mood || 'Daily'; counts[m] = (counts[m] || 0) + 1; });
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Reflective';
}

function buildBookPages() {
  const sorted = entries.slice().sort((a, b) => b.date.localeCompare(a.date));
  const byMonth = new Map();
  sorted.forEach(e => {
    const ym = (e.date || TODAY_ISO).slice(0, 7);
    if (!byMonth.has(ym)) byMonth.set(ym, []);
    byMonth.get(ym).push(e);
  });

  const pages = [];
  pages.push({ type: 'cover', totalEntries: sorted.length, monthCount: byMonth.size });
  const tocEntries = [];
  pages.push({ type: 'toc', items: tocEntries });

  byMonth.forEach((mList, ym) => {
    const chapterPageNum = pages.length + 1;
    pages.push({
      type: 'chapter',
      ym,
      label: monthLabel(ym),
      count: mList.length,
      mood: topMoodOf(mList),
      places: new Set(mList.map(x => x.location?.label).filter(Boolean)).size
    });
    tocEntries.push({ kind: 'chapter', label: monthLabel(ym), pageIdx: chapterPageNum - 1, pageNum: chapterPageNum });
    mList.forEach(entry => {
      const pNum = pages.length + 1;
      pages.push({ type: 'entry', entry });
      tocEntries.push({ kind: 'entry', entry, pageIdx: pNum - 1, pageNum: pNum });
    });
  });

  return pages;
}

function renderNotebook() {
  const pages = buildBookPages();
  const container = document.getElementById('notebook-page-container');
  const indicator = document.getElementById('page-indicator');
  if (!entries.length) {
    container.innerHTML = '<p class="text-center text-sm text-[#6c6458] py-12">Your book is empty. Add your first sketch entry!</p>';
    indicator.textContent = '0 / 0';
    return;
  }
  if (notebookIndex >= pages.length) notebookIndex = 0;
  if (notebookIndex < 0) notebookIndex = pages.length - 1;
  const page = pages[notebookIndex];
  const pageLabel = `Pg ${notebookIndex + 1} / ${pages.length}`;
  indicator.textContent = pageLabel;

  let inner = '';
  if (page.type === 'cover') {
    const coverTheme = localStorage.getItem('inkpath_cover_theme') || 'linen';
    const latestYM = (entries[0]?.date || TODAY_ISO).slice(0, 7);
    const shortMonth = (() => {
      const [y, m] = latestYM.split('-');
      return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
    })();
    const statsText = `${page.totalEntries} ${page.totalEntries === 1 ? 'entry' : 'entries'} across ${page.monthCount} ${page.monthCount === 1 ? 'chapter' : 'chapters'}`;
    const themeBar = `
      <div class="cover-theme-bar">
        <button type="button" data-cover-theme="linen" class="cover-theme-pill ${coverTheme === 'linen' ? 'active' : ''}">Linen</button>
        <button type="button" data-cover-theme="forest" class="cover-theme-pill ${coverTheme === 'forest' ? 'active' : ''}">Forest</button>
        <button type="button" data-cover-theme="kraft" class="cover-theme-pill ${coverTheme === 'kraft' ? 'active' : ''}">Kraft</button>
      </div>`;
    let bookHTML = '';
    if (coverTheme === 'forest') {
      bookHTML = `
        <div class="cover-shell cover-forest">
          <div class="cover-spine">
            <div class="cover-rib" style="top:18%"></div>
            <div class="cover-rib" style="top:42%"></div>
            <div class="cover-rib" style="top:66%"></div>
          </div>
          <div class="relative z-10 text-center">
            <span class="inline-block border border-[#d9c496]/45 text-[#d9c496] text-[9px] tracking-[0.24em] uppercase px-2.5 py-1 rounded-full font-bold">Personal Sketchbook</span>
            <div class="mt-5"><img src="./icon-192.png" alt="InkPath" class="w-14 h-14 mx-auto rounded-2xl border border-[#d9c496]/40 object-cover" /></div>
            <h3 class="text-5xl font-semibold text-[#f2e1bc] tracking-tight mt-4" style="font-family:Newsreader,Georgia,serif">InkPath</h3>
            <p class="text-[15px] italic text-[#f2e1bc]/75 mt-1" style="font-family:Newsreader,Georgia,serif">Notes, places &amp; little detours</p>
          </div>
          <div class="cover-belly relative z-10">
            <p class="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5c5449] mb-3">${page.totalEntries} ${page.totalEntries === 1 ? 'Entry' : 'Entries'} · ${page.monthCount} ${page.monthCount === 1 ? 'Chapter' : 'Chapters'} · ${shortMonth}</p>
            <div class="flex flex-wrap justify-center gap-2">
              <button type="button" data-jump-page="1" class="sketch-btn px-4 py-2.5 rounded-xl bg-[#b85d3b] text-white text-xs font-bold">Table of Contents →</button>
              <button type="button" data-open-recap="monthly" class="sketch-btn px-4 py-2.5 rounded-xl border border-[#24211c] bg-transparent text-[#24211c] text-xs font-bold">Monthly Poster</button>
            </div>
          </div>
        </div>`;
    } else if (coverTheme === 'kraft') {
      bookHTML = `
        <div class="cover-shell cover-kraft">
          <div class="cover-spine"></div>
          <div class="relative z-10 flex items-center justify-between">
            <span class="cover-stamp">Archive · Vol. 01</span>
            <span class="text-[11px] font-bold opacity-75">${shortMonth}</span>
          </div>
          <div class="cover-label-card relative z-10">
            <div class="cover-tape"></div>
            <img src="./icon-192.png" alt="InkPath" class="w-12 h-12 mx-auto rounded-xl object-cover" />
            <h3 class="text-4xl font-bold mt-2.5" style="font-family:Newsreader,Georgia,serif">InkPath</h3>
            <p class="text-xl text-[#b85d3b] mt-0.5" style="font-family:Caveat,cursive">${statsText}</p>
            <svg class="w-40 h-5 mx-auto mt-3" viewBox="0 0 160 22" fill="none">
              <path d="M6 12 Q 44 2, 80 12 T 154 10" stroke="#b85d3b" stroke-width="2" stroke-dasharray="4 4"/>
              <circle cx="6" cy="12" r="3.5" fill="#b85d3b"/>
              <circle cx="154" cy="10" r="3.5" fill="#24211c"/>
            </svg>
          </div>
          <div class="flex flex-wrap justify-center gap-2 relative z-10">
            <button type="button" data-jump-page="1" class="sketch-btn px-4 py-2.5 rounded-xl bg-[#24211c] text-[#fcfaf4] text-xs font-bold">Table of Contents →</button>
            <button type="button" data-open-recap="monthly" class="sketch-btn px-4 py-2.5 rounded-xl bg-[#fcfaf4] text-[#24211c] border border-[#24211c] text-xs font-bold">Monthly Poster</button>
          </div>
        </div>`;
    } else {
      bookHTML = `
        <div class="cover-shell cover-linen">
          <div class="cover-spine"></div>
          <div class="cover-elastic"></div>
          <div class="cover-frame"></div>
          <div class="relative z-10 text-left">
            <p class="text-[10px] uppercase tracking-[0.24em] text-[#b85d3b] font-bold">Personal Sketchbook · Vol. 01</p>
            <img src="./icon-192.png" alt="InkPath" class="w-14 h-14 rounded-2xl shadow-md object-cover mt-4 mb-3" />
            <h3 class="text-5xl font-bold tracking-tight leading-none" style="font-family:Newsreader,Georgia,serif">InkPath</h3>
            <p class="text-[22px] text-[#6c6458] mt-1.5" style="font-family:Caveat,cursive">Collected days, sketches &amp; paths</p>
            <svg class="w-full h-8 my-3" viewBox="0 0 260 34" fill="none">
              <path d="M8 22 C 62 4, 108 32, 162 16 C 198 6, 224 26, 250 14" stroke="#b85d3b" stroke-width="2.2" stroke-dasharray="5 5" stroke-linecap="round"/>
              <circle cx="8" cy="22" r="4.5" fill="#b85d3b"/>
              <circle cx="162" cy="16" r="3.5" fill="#24211c"/>
              <circle cx="250" cy="14" r="4.5" fill="#b85d3b"/>
            </svg>
            <p class="text-xs text-[#5c5449] font-medium">${statsText} · ${shortMonth}</p>
          </div>
          <div class="flex flex-wrap gap-2 relative z-10 pt-3">
            <button type="button" data-jump-page="1" class="sketch-btn px-4 py-2.5 rounded-xl bg-[#24211c] text-[#fcfaf4] text-xs font-bold shadow">Contents →</button>
            <button type="button" data-open-recap="monthly" class="sketch-btn px-4 py-2.5 rounded-xl bg-[#fffdf9] text-[#24211c] border border-[#24211c] text-xs font-bold">Monthly Poster</button>
          </div>
        </div>`;
    }
    inner = `${themeBar}${bookHTML}`;
  } else if (page.type === 'toc') {
    inner = `
      <div class="theme-pencil rounded-3xl p-6 sm:p-8 space-y-4">
        <div class="flex items-center justify-between border-b border-black/15 pb-3 font-sans">
          <div>
            <p class="text-[10px] uppercase tracking-[0.2em] text-[#6c6458] font-bold">Contents</p>
            <h3 class="text-2xl font-bold" style="font-family:Newsreader,Georgia,serif">Index of Pages</h3>
          </div>
          <button type="button" data-jump-page="0" class="text-[11px] font-semibold text-[#b85d3b] hover:underline">← Cover</button>
        </div>
        <div class="space-y-1.5 font-sans">
          ${page.items.map(it => it.kind === 'chapter' ? `
            <button type="button" data-jump-page="${it.pageIdx}" class="w-full flex items-center justify-between pt-3 pb-1 text-left border-b border-black/10 hover:text-[#b85d3b]">
              <span class="text-xs font-bold uppercase tracking-wider">${escapeHtml(it.label)}</span>
              <span class="text-[11px] font-semibold opacity-70">p. ${it.pageNum}</span>
            </button>
          ` : `
            <button type="button" data-jump-page="${it.pageIdx}" class="w-full flex items-center justify-between py-1.5 px-2 rounded-lg text-left hover:bg-black/5">
              <span class="text-xs truncate pr-2">${(STYLE_META[it.entry.style] || STYLE_META.pencil).emoji} ${escapeHtml(it.entry.title)}</span>
              <span class="text-[11px] text-[#6c6458] shrink-0">p. ${it.pageNum}</span>
            </button>
          `).join('')}
        </div>
        <div class="pt-2 text-center font-sans text-[10px] text-[#6c6458]">InkPath · Page 2 of ${pages.length}</div>
      </div>`;
  } else if (page.type === 'chapter') {
    inner = `
      <div class="theme-watercolor rounded-3xl p-8 sm:p-12 text-center space-y-4">
        <p class="text-[11px] uppercase tracking-[0.22em] text-[#5c7c6c] font-sans font-bold">Chapter</p>
        <h3 class="text-3xl sm:text-4xl font-bold" style="font-family:Newsreader,Georgia,serif">${escapeHtml(page.label)}</h3>
        <div class="flex flex-wrap justify-center gap-2 font-sans text-xs pt-1">
          <span class="stamp-pill px-3 py-1 rounded-full">${page.count} ${page.count === 1 ? 'page' : 'pages'}</span>
          <span class="stamp-pill px-3 py-1 rounded-full">${page.places} ${page.places === 1 ? 'place' : 'places'}</span>
          <span class="stamp-pill px-3 py-1 rounded-full">Mood: ${escapeHtml(page.mood)}</span>
        </div>
        <div class="pt-3 flex justify-center gap-2 font-sans">
          <button type="button" data-open-recap="monthly" class="sketch-btn px-4 py-2 rounded-xl bg-[#24211c] text-[#fcfaf4] text-xs font-semibold">Export Month Poster</button>
          <button type="button" data-jump-page="1" class="sketch-btn px-4 py-2 rounded-xl border border-black/15 bg-white text-xs font-semibold">Contents</button>
        </div>
        <div class="pt-2 font-sans text-[10px] text-[#6c6458]">InkPath · Page ${notebookIndex + 1} of ${pages.length}</div>
      </div>`;
  } else {
    inner = `${buildEntryPageHTML(page.entry, false)}
      <div class="flex items-center justify-between px-2 pt-2 text-[11px] text-[#6c6458] font-sans">
        <button type="button" data-jump-page="1" class="hover:underline">Index</button>
        <span>InkPath Book · Page ${notebookIndex + 1} of ${pages.length}</span>
      </div>`;
  }

  container.innerHTML = `<div class="page-turn-anim">${inner}</div>`;
  bindEntryButtons(container);
  container.querySelectorAll('[data-cover-theme]').forEach(btn => {
    btn.addEventListener('click', () => {
      localStorage.setItem('inkpath_cover_theme', btn.dataset.coverTheme);
      renderNotebook();
    });
  });
  container.querySelectorAll('[data-jump-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      notebookIndex = Number(btn.dataset.jumpPage);
      renderNotebook();
      if (window.lucide) window.lucide.createIcons();
    });
  });
  container.querySelectorAll('[data-open-recap]').forEach(btn => {
    btn.addEventListener('click', () => {
      exportScope = btn.dataset.openRecap;
      if (!activeEntryId && entries.length) activeEntryId = entries[0].id;
      openShareModal(activeEntryId || entries[0]?.id, exportScope);
    });
  });
}

function ensureMap() {
  if (leafletMap) { setTimeout(() => leafletMap.invalidateSize(), 60); return; }
  leafletMap = L.map('diary-map', { zoomControl: true }).setView([12.97, 77.59], 7);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 18, attribution: 'Tiles © Esri'
  }).addTo(leafletMap);
}

function renderMap() {
  const listEl = document.getElementById('map-entry-list');
  listEl.innerHTML = entries.map(e => {
    const meta = STYLE_META[e.style] || STYLE_META.pencil;
    return `<button type="button" data-focus-pin="${e.id}" class="sketch-btn text-left p-3 rounded-2xl bg-[#fcfaf4] border border-[#24211c]/15 flex items-center gap-3 hover:bg-[#f2ebdf]">
      <img src="${getDisplayMedia(e).heroSrc}" alt="" class="w-12 h-12 rounded-xl object-cover border border-black/15 shrink-0" />
      <div class="min-w-0"><div class="text-xs font-bold truncate">${meta.emoji} ${escapeHtml(e.title)}</div><div class="text-[11px] text-[#6c6458] truncate">${escapeHtml(e.location?.label || 'Pinned')}</div></div>
    </button>`;
  }).join('');
  listEl.querySelectorAll('[data-focus-pin]').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = entries.find(x => x.id === btn.dataset.focusPin);
      if (entry && leafletMap && entry.location) {
        leafletMap.setView([entry.location.lat, entry.location.lng], 13, { animate: true });
        const found = leafletMarkers.find(m => m.id === entry.id);
        if (found) found.marker.openPopup();
      }
    });
  });
  if (activeTab !== 'map') return;
  ensureMap();
  leafletMarkers.forEach(m => leafletMap.removeLayer(m.marker));
  leafletMarkers = [];
  const bounds = [];
  entries.forEach(e => {
    if (!e.location) return;
    const meta = STYLE_META[e.style] || STYLE_META.pencil;
    const icon = L.divIcon({
      className: '', html: `<div class="ink-pin" style="background:${meta.pinColor}"><span>${meta.emoji}</span></div>`,
      iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -32]
    });
    const marker = L.marker([e.location.lat, e.location.lng], { icon }).addTo(leafletMap);
    marker.bindPopup(`<div style="width:180px;font-family:Inter,sans-serif"><img src="${e.art || meta.art}" style="width:100%;height:96px;object-fit:cover;border-radius:8px;margin-bottom:6px;border:1px solid #ddd" /><div style="font-weight:700;font-size:12px;margin-bottom:2px">${escapeHtml(e.title)}</div><div style="font-size:10px;color:#666;margin-bottom:6px">${escapeHtml(e.location.label)}</div><button onclick="window.openEntryModal('${e.id}')" style="width:100%;background:#24211c;color:#fff;border:none;border-radius:8px;padding:6px 8px;font-size:11px;font-weight:600;cursor:pointer">Open Entry</button><a href="${googleMapsUrl(e.location)}" target="_blank" rel="noopener noreferrer" style="display:block;text-align:center;margin-top:5px;color:#b85d3b;font-size:10px;font-weight:600;text-decoration:none">Open in Google Maps ↗</a></div>`);
    leafletMarkers.push({ id: e.id, marker });
    bounds.push([e.location.lat, e.location.lng]);
  });
  if (bounds.length) leafletMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 });
}

function renderAll() {
  document.getElementById('entry-count-badge').textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
  renderCalendar();
  renderTimeline();
  renderNotebook();
  renderMap();
  if (window.lucide) window.lucide.createIcons();
}

function openEntryModal(id) {
  const entry = entries.find(e => e.id === id);
  if (!entry) return;
  activeEntryId = id;
  const content = document.getElementById('entry-modal-content');
  content.innerHTML = buildEntryPageHTML(entry, false);
  bindEntryButtons(content);
  document.getElementById('entry-modal').classList.remove('hidden');
  if (window.lucide) window.lucide.createIcons();
}
window.openEntryModal = openEntryModal;

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('view-timeline').classList.toggle('hidden', tab !== 'timeline');
  document.getElementById('view-notebook').classList.toggle('hidden', tab !== 'notebook');
  document.getElementById('view-map').classList.toggle('hidden', tab !== 'map');
  if (tab === 'map') { renderMap(); setTimeout(() => { if (leafletMap) leafletMap.invalidateSize(); }, 100); }
  if (tab === 'notebook') renderNotebook();
}

// Export Canvas Generator for Social Media
function wrapLines(ctx, text, maxW) {
  const words = String(text || '').split(/\s+/);
  const lines = []; let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function loadImg(src) {
  return new Promise(res => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => res(img); img.onerror = () => res(null); img.src = src;
  });
}

async function drawExportCanvas(entry, fmt) {
  const canvas = document.getElementById('export-canvas');
  const dims = fmt === 'story' ? { w: 1080, h: 1920 } : fmt === 'card' ? { w: 1080, h: 1350 } : { w: 1080, h: 1080 };
  canvas.width = dims.w; canvas.height = dims.h;
  const ctx = canvas.getContext('2d');
  const meta = STYLE_META[entry.style] || STYLE_META.pencil;
  ctx.fillStyle = meta.bg; ctx.fillRect(0, 0, dims.w, dims.h);

  if (entry.style === 'pencil') {
    ctx.strokeStyle = 'rgba(66, 98, 128, 0.16)'; ctx.lineWidth = 2;
    for (let y = 120; y < dims.h - 40; y += 46) { ctx.beginPath(); ctx.moveTo(96, y); ctx.lineTo(dims.w - 60, y); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(196, 86, 76, 0.42)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(118, 54); ctx.lineTo(118, dims.h - 54); ctx.stroke();
    ctx.fillStyle = '#d3c7b1';
    for (let y = 110; y < dims.h - 90; y += 64) { ctx.beginPath(); ctx.arc(82, y, 11, 0, Math.PI * 2); ctx.fill(); }
  } else if (entry.style === 'watercolor') {
    const blooms = [
      [140, 180, 340, 'rgba(232, 184, 118, 0.30)'],
      [dims.w - 140, 240, 360, 'rgba(124, 168, 148, 0.28)'],
      [180, dims.h - 220, 380, 'rgba(212, 148, 138, 0.24)'],
      [dims.w - 160, dims.h - 180, 360, 'rgba(138, 168, 204, 0.22)']
    ];
    blooms.forEach(([bx, by, br, col]) => {
      const g = ctx.createRadialGradient(bx, by, 20, bx, by, br);
      g.addColorStop(0, col); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
    });
  } else if (entry.style === 'charcoal') {
    const vig = ctx.createRadialGradient(dims.w/2, dims.h/2, dims.w*0.28, dims.w/2, dims.h/2, dims.h*0.72);
    vig.addColorStop(0, 'rgba(255,255,255,0.22)');
    vig.addColorStop(1, 'rgba(24,21,18,0.22)');
    ctx.fillStyle = vig; ctx.fillRect(0, 0, dims.w, dims.h);
  } else if (entry.style === 'comic') {
    ctx.fillStyle = 'rgba(17,17,17,0.14)';
    for (let y = 16; y < dims.h; y += 18) for (let x = 16; x < dims.w; x += 18) { ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill(); }
  }

  const pad = 54;
  ctx.strokeStyle = meta.border; ctx.lineWidth = entry.style === 'comic' ? 12 : 6;
  ctx.strokeRect(pad, pad, dims.w - pad * 2, dims.h - pad * 2);

  ctx.fillStyle = meta.stampBg; ctx.fillRect(pad + 42, pad + 42, 340, 56);
  ctx.strokeStyle = meta.border; ctx.lineWidth = 3; ctx.strokeRect(pad + 42, pad + 42, 340, 56);
  ctx.fillStyle = meta.stampInk; ctx.font = 'bold 26px Inter, sans-serif';
  ctx.fillText(formatDisplayDate(entry.date), pad + 64, pad + 79);

  ctx.fillStyle = meta.muted; ctx.font = '600 24px Inter, sans-serif';
  const loc = entry.location?.label || '';
  ctx.fillText(loc, dims.w - pad - 42 - ctx.measureText(loc).width, pad + 79);

  const artTop = pad + 132, artW = dims.w - pad * 2 - 84;
  const artH = fmt === 'story' ? 680 : fmt === 'card' ? 540 : 440;
  const dispArt = getDisplayMedia(entry); const artImg = await loadImg(dispArt.heroSrc);
  ctx.fillStyle = '#fff'; ctx.fillRect(pad + 42, artTop, artW, artH);
  if (artImg) {
    const scale = Math.max(artW / artImg.width, artH / artImg.height);
    const sw = artImg.width * scale, sh = artImg.height * scale;
    ctx.save(); ctx.beginPath(); ctx.rect(pad + 42, artTop, artW, artH); ctx.clip();
    ctx.drawImage(artImg, pad + 42 + (artW - sw) / 2, artTop + (artH - sh) / 2, sw, sh);
    ctx.restore();
  }
  ctx.strokeStyle = meta.border; ctx.lineWidth = entry.style === 'comic' ? 8 : 4;
  ctx.strokeRect(pad + 42, artTop, artW, artH);

  const photo = (dispArt.restMedia || []).find(m => m.type === 'photo');
  if (photo) {
    const pImg = await loadImg(photo.src);
    if (pImg) {
      ctx.save();
      ctx.translate(dims.w - pad - 145, artTop + artH - 85); ctx.rotate(0.06);
      ctx.fillStyle = '#fff'; ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 14;
      ctx.fillRect(-102, -102, 204, 224); ctx.shadowBlur = 0;
      ctx.drawImage(pImg, -90, -90, 180, 175);
      ctx.strokeStyle = meta.border; ctx.lineWidth = 3; ctx.strokeRect(-102, -102, 204, 224);
      ctx.restore();
    }
  }

  let cy = artTop + artH + 78;
  ctx.fillStyle = meta.ink; ctx.font = meta.fontTitle;
  wrapLines(ctx, entry.title, artW).slice(0, 2).forEach(l => { ctx.fillText(l, pad + 42, cy); cy += 58; });
  cy += 16; ctx.font = meta.fontBody;
  const maxLines = fmt === 'story' ? 11 : fmt === 'card' ? 6 : 4;
  wrapLines(ctx, entry.text, artW).slice(0, maxLines).forEach(l => { ctx.fillText(l, pad + 42, cy); cy += meta.lineHeight; });
  ctx.fillStyle = meta.muted; ctx.font = '600 22px Inter, sans-serif';
  ctx.fillText(`InkPath · ${meta.label}`, pad + 42, dims.h - pad - 34);
}

function syncExportScopeButtons() {
  document.querySelectorAll('.export-scope-btn').forEach(b => {
    const on = b.dataset.exportScope === exportScope;
    b.classList.toggle('bg-white', on);
    b.classList.toggle('text-[#24211c]', on);
    b.classList.toggle('shadow-sm', on);
    b.classList.toggle('font-bold', on);
    b.classList.toggle('text-[#6c6458]', !on);
    b.classList.toggle('font-semibold', !on);
  });
  const dlLabel = document.getElementById('download-btn-label');
  if (dlLabel) {
    dlLabel.textContent = exportScope === 'monthly' ? 'Download PDF Book' : 'Download PNG';
  }
}

async function drawRecapCanvas(scope, fmt, anchorEntry) {
  const canvas = document.getElementById('export-canvas');
  const dims = fmt === 'story' ? { w: 1080, h: 1920 } : fmt === 'card' ? { w: 1080, h: 1350 } : { w: 1080, h: 1080 };
  canvas.width = dims.w; canvas.height = dims.h;
  const ctx = canvas.getContext('2d');

  // Cream dot-grid journal poster background
  ctx.fillStyle = '#fbf7ee';
  ctx.fillRect(0, 0, dims.w, dims.h);
  ctx.fillStyle = 'rgba(55,50,42,0.13)';
  for (let y = 30; y < dims.h; y += 34) for (let x = 30; x < dims.w; x += 34) {
    ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
  }

  const pad = 54;
  ctx.strokeStyle = '#24211c';
  ctx.lineWidth = 8;
  ctx.strokeRect(pad, pad, dims.w - pad * 2, dims.h - pad * 2);

  const anchorDate = anchorEntry?.date || TODAY_ISO;
  let subset = [];
  let heading = '';
  let subline = '';

  if (scope === 'weekly') {
    const end = new Date(anchorDate + 'T00:00:00');
    const start = new Date(end); start.setDate(end.getDate() - 6);
    subset = entries.filter(e => {
      const d = new Date(e.date + 'T00:00:00');
      return d >= start && d <= end;
    }).sort((a, b) => a.date.localeCompare(b.date));
    if (!subset.length) subset = entries.slice(0, 4);
    heading = 'Weekly Sketch Recap';
    subline = `${start.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${end.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  } else {
    const ym = anchorDate.slice(0, 7);
    subset = entries.filter(e => (e.date || '').startsWith(ym)).sort((a, b) => a.date.localeCompare(b.date));
    if (!subset.length) subset = entries.slice();
    heading = monthLabel(ym);
    subline = 'Monthly Edition';
  }

  // Header badge (auto-sized to fit text cleanly with padding)
  const badgeText = scope === 'weekly' ? 'WEEKLY RECAP' : 'MONTHLY EDITION';
  ctx.font = 'bold 22px Inter, sans-serif';
  const badgeW = Math.ceil(ctx.measureText(badgeText).width) + 44;
  ctx.fillStyle = '#b85d3b';
  ctx.fillRect(pad + 42, pad + 42, badgeW, 48);
  ctx.fillStyle = '#fcfaf4';
  ctx.fillText(badgeText, pad + 64, pad + 74);

  ctx.fillStyle = '#24211c';
  ctx.font = 'bold 58px Newsreader, Georgia, serif';
  ctx.fillText(heading, pad + 42, pad + 160);
  ctx.fillStyle = '#6c6458';
  ctx.font = '600 26px Inter, sans-serif';
  ctx.fillText(subline, pad + 42, pad + 202);

  // Stats strip
  const placesCount = new Set(subset.map(e => e.location?.label).filter(Boolean)).size;
  const mood = topMoodOf(subset);
  const statY = pad + 240;
  const boxW = (dims.w - pad * 2 - 84 - 32) / 3;
  [
    ['ENTRIES', String(subset.length)],
    ['PLACES', String(placesCount || 1)],
    ['TOP MOOD', mood]
  ].forEach(([lbl, val], idx) => {
    const x = pad + 42 + idx * (boxW + 16);
    ctx.fillStyle = '#efe7d8';
    ctx.fillRect(x, statY, boxW, 102);
    ctx.strokeStyle = '#24211c';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, statY, boxW, 102);
    ctx.fillStyle = '#6c6458';
    ctx.font = '700 18px Inter, sans-serif';
    ctx.fillText(lbl, x + 22, statY + 34);
    ctx.fillStyle = '#24211c';
    ctx.font = 'bold 34px Inter, sans-serif';
    ctx.fillText(val.slice(0, 11), x + 22, statY + 78);
  });

  // Winding path connectors behind highlight cards
  const gridTop = statY + 138;
  ctx.save();
  ctx.strokeStyle = scope === 'weekly' ? '#b85d3b' : '#5c7c6c';
  ctx.lineWidth = 6;
  ctx.setLineDash([14, 12]);
  ctx.beginPath();
  ctx.moveTo(pad + 260, gridTop + 95);
  ctx.bezierCurveTo(dims.w / 2, gridTop + 20, dims.w / 2, gridTop + 170, dims.w - pad - 260, gridTop + 95);
  if (subset.length > 2) {
    const stepH = fmt === 'story' ? 342 : fmt === 'card' ? 252 : 207;
    ctx.bezierCurveTo(dims.w - pad - 120, gridTop + stepH, pad + 120, gridTop + stepH - 20, pad + 260, gridTop + stepH + 95);
    if (subset.length > 3) {
      ctx.bezierCurveTo(dims.w / 2, gridTop + stepH + 170, dims.w / 2, gridTop + stepH + 20, dims.w - pad - 260, gridTop + stepH + 95);
    }
  }
  ctx.stroke();
  ctx.restore();
  // 2x2 Sketch Highlight Grid
  const gridW = dims.w - pad * 2 - 84;
  const cellW = (gridW - 22) / 2;
  const cellH = fmt === 'story' ? 320 : fmt === 'card' ? 230 : 185;
  const highlights = subset.slice(0, 4);
  for (let i = 0; i < highlights.length; i++) {
    const row = Math.floor(i / 2), col = i % 2;
    const x = pad + 42 + col * (cellW + 22);
    const y = gridTop + row * (cellH + 22);
    const e = highlights[i];
    const meta = STYLE_META[e.style] || STYLE_META.pencil;
    const img = await loadImg(e.art || meta.art);
    ctx.fillStyle = '#fff';
    ctx.fillRect(x, y, cellW, cellH);
    if (img) {
      const s = Math.max(cellW / img.width, cellH / img.height);
      const sw = img.width * s, sh = img.height * s;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, cellW, cellH); ctx.clip();
      ctx.drawImage(img, x + (cellW - sw) / 2, y + (cellH - sh) / 2, sw, sh);
      ctx.restore();
    }
    ctx.strokeStyle = '#24211c';
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y, cellW, cellH);
    // Tiny date tag
    ctx.fillStyle = 'rgba(36,33,28,0.82)';
    ctx.fillRect(x + 12, y + cellH - 42, 130, 30);
    ctx.fillStyle = '#fcfaf4';
    ctx.font = 'bold 16px Inter, sans-serif';
    ctx.fillText(e.date.slice(5), x + 26, y + cellH - 21);
  }

  // Monthly calendar dots or Weekly highlight list
  const listTop = gridTop + (highlights.length > 2 ? 2 : 1) * (cellH + 22) + 34;
  ctx.fillStyle = '#24211c';
  ctx.font = 'bold 26px Inter, sans-serif';
  if (scope === 'weekly') {
    ctx.fillText('Moments this week', pad + 42, listTop);
    let cy = listTop + 44;
    subset.slice(0, fmt === 'story' ? 6 : 3).forEach(e => {
      ctx.fillStyle = '#b85d3b';
      ctx.beginPath(); ctx.arc(pad + 54, cy - 8, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#24211c';
      ctx.font = '600 24px Inter, sans-serif';
      ctx.fillText(`${e.date.slice(5)} · ${e.title}`.slice(0, 44), pad + 72, cy);
      cy += 42;
    });
  } else if (fmt !== 'square') {
    ctx.fillText('Inked days', pad + 42, listTop);
    const [yr, mo] = anchorDate.slice(0, 7).split('-').map(Number);
    const totalDays = new Date(yr, mo, 0).getDate();
    const inked = new Set(subset.map(e => Number(e.date.slice(8, 10))));
    const cols = 10, dSize = 68, gap = 16;
    for (let d = 1; d <= totalDays; d++) {
      const r = Math.floor((d - 1) / cols), c = (d - 1) % cols;
      const dx = pad + 42 + c * (dSize + gap);
      const dy = listTop + 34 + r * (dSize + 12);
      if (dy + dSize > dims.h - 110) break;
      ctx.fillStyle = inked.has(d) ? '#24211c' : '#ede6d8';
      ctx.fillRect(dx, dy, dSize, dSize - 10);
      ctx.fillStyle = inked.has(d) ? '#fcfaf4' : '#6c6458';
      ctx.font = 'bold 22px Inter, sans-serif';
      ctx.fillText(String(d), dx + (d < 10 ? 27 : 20), dy + 37);
    }
  }

  // Footer
  ctx.fillStyle = '#6c6458';
  ctx.font = '600 22px Inter, sans-serif';
  ctx.fillText(`InkPath · ${scope === 'weekly' ? 'Weekly' : 'Monthly'} Sketchbook`, pad + 42, dims.h - pad - 34);
}


async function exportMonthlyPdfBook(anchorEntry) {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    showToast('PDF engine loading — try again in a second.');
    return;
  }
  showToast('Building your Monthly PDF Book...');
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();

  const anchorDate = anchorEntry?.date || TODAY_ISO;
  const ym = anchorDate.slice(0, 7);
  let monthEntries = entries
    .filter(e => (e.date || '').startsWith(ym))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!monthEntries.length) monthEntries = entries.slice().sort((a, b) => a.date.localeCompare(b.date));

  const titleStr = monthLabel(ym);
  const placesCount = new Set(monthEntries.map(e => e.location?.label).filter(Boolean)).size;
  const topMood = topMoodOf(monthEntries);

  // --- PAGE 1: DARK COVER ---
  pdf.setFillColor(36, 33, 28);
  pdf.rect(0, 0, W, H, 'F');
  pdf.setDrawColor(217, 200, 169);
  pdf.setLineWidth(2);
  pdf.rect(36, 36, W - 72, H - 72);

  pdf.setTextColor(217, 200, 169);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text('PERSONAL SKETCHBOOK', W / 2, 160, { align: 'center' });

  pdf.setTextColor(252, 250, 244);
  pdf.setFont('times', 'bold');
  pdf.setFontSize(52);
  pdf.text('InkPath', W / 2, 250, { align: 'center' });

  pdf.setFontSize(26);
  pdf.setTextColor(217, 200, 169);
  pdf.text(titleStr, W / 2, 310, { align: 'center' });

  // Drawn dotted path motif on cover
  pdf.setDrawColor(184, 93, 59);
  pdf.setLineWidth(3);
  pdf.setLineDashPattern([6, 6], 0);
  pdf.line(130, 380, W - 130, 380);
  pdf.setLineDashPattern([], 0);
  pdf.setFillColor(184, 93, 59);
  pdf.circle(130, 380, 6, 'F');
  pdf.circle(W - 130, 380, 6, 'F');

  pdf.setTextColor(252, 250, 244);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(14);
  pdf.text(`${monthEntries.length} ${monthEntries.length === 1 ? 'entry' : 'entries'}   ·   ${placesCount || 1} ${placesCount === 1 ? 'place' : 'places'}   ·   Top mood: ${topMood}`, W / 2, 460, { align: 'center' });

  // --- PAGE 2: TABLE OF CONTENTS ---
  pdf.addPage();
  pdf.setFillColor(251, 247, 238);
  pdf.rect(0, 0, W, H, 'F');
  pdf.setDrawColor(74, 68, 59);
  pdf.setLineWidth(1.5);
  pdf.rect(32, 32, W - 64, H - 64);

  pdf.setTextColor(36, 33, 28);
  pdf.setFont('times', 'bold');
  pdf.setFontSize(28);
  pdf.text('Contents', 56, 86);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(11);
  pdf.setTextColor(108, 100, 88);
  pdf.text(`${titleStr} · Connected Journey Index`, 56, 108);

  let ty = 148;
  monthEntries.forEach((e, idx) => {
    if (ty > H - 80) { pdf.addPage(); ty = 72; }
    const sameAsPrev = idx > 0 && monthEntries[idx - 1].date === e.date;
    pdf.setTextColor(184, 93, 59);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(sameAsPrev ? '  ↳' : '●', 56, ty);
    pdf.setTextColor(36, 33, 28);
    pdf.setFont('helvetica', sameAsPrev ? 'normal' : 'bold');
    pdf.setFontSize(11);
    pdf.text(`${formatDisplayDate(e.date)} — ${e.title}`.slice(0, 62), 76, ty);
    pdf.setTextColor(108, 100, 88);
    pdf.text(`p. ${idx + 3}`, W - 56, ty, { align: 'right' });
    ty += 24;
  });

  // --- PAGES 3+: INDIVIDUAL THEMED ENTRY PAGES ---
  for (let i = 0; i < monthEntries.length; i++) {
    const e = monthEntries[i];
    const disp = getDisplayMedia(e);
    const sameAsPrev = i > 0 && monthEntries[i - 1].date === e.date;
    const sameAsNext = i < monthEntries.length - 1 && monthEntries[i + 1].date === e.date;

    pdf.addPage();
    // Theme page background
    const bgMap = {
      pencil: [251, 247, 238],
      watercolor: [253, 250, 245],
      charcoal: [224, 219, 208],
      comic: [255, 253, 242]
    };
    const [r, g, b] = bgMap[e.style] || bgMap.pencil;
    pdf.setFillColor(r, g, b);
    pdf.rect(0, 0, W, H, 'F');

    // Pencil ruled lines & red margin
    if (e.style === 'pencil') {
      pdf.setDrawColor(196, 86, 76);
      pdf.setLineWidth(1);
      pdf.line(68, 36, 68, H - 36);
      pdf.setDrawColor(215, 224, 230);
      for (let ly = 80; ly < H - 50; ly += 26) pdf.line(36, ly, W - 36, ly);
    }

    // Outer frame
    pdf.setDrawColor(e.style === 'watercolor' ? 92 : 36, e.style === 'watercolor' ? 124 : 33, e.style === 'watercolor' ? 108 : 28);
    pdf.setLineWidth(e.style === 'comic' ? 3 : 1.5);
    pdf.rect(32, 32, W - 64, H - 64);

    if (sameAsPrev) {
      pdf.setTextColor(184, 93, 59);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.text('↑ connected from previous entry (same day)', W / 2, 50, { align: 'center' });
    }

    // Date & Location header
    pdf.setTextColor(108, 100, 88);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(formatDisplayDate(e.date).toUpperCase(), 54, 74);
    pdf.text((e.location?.label || '').slice(0, 38), W - 54, 74, { align: 'right' });

    // Real photo / artwork
    let textStartY = 104;
    const imgObj = await loadImg(disp.heroSrc);
    if (imgObj) {
      const boxW = W - 108, boxH = 290;
      const tmp = document.createElement('canvas');
      const sc = Math.min(1, 900 / imgObj.width);
      tmp.width = Math.max(1, Math.round(imgObj.width * sc));
      tmp.height = Math.max(1, Math.round(imgObj.height * sc));
      tmp.getContext('2d').drawImage(imgObj, 0, 0, tmp.width, tmp.height);
      const dataUrl = tmp.toDataURL('image/jpeg', 0.8);
      const ratio = tmp.height / tmp.width;
      let drawW = boxW, drawH = boxW * ratio;
      if (drawH > boxH) { drawH = boxH; drawW = boxH / ratio; }
      const ix = (W - drawW) / 2;
      pdf.setFillColor(255, 255, 255);
      pdf.rect(ix - 5, 92, drawW + 10, drawH + 10, 'F');
      pdf.addImage(dataUrl, 'JPEG', ix, 97, drawW, drawH);
      pdf.setDrawColor(36, 33, 28);
      pdf.setLineWidth(e.style === 'comic' ? 2.5 : 1);
      pdf.rect(ix - 5, 92, drawW + 10, drawH + 10);
      if (disp.heroCaption) {
        pdf.setFont('helvetica', 'italic');
        pdf.setFontSize(10);
        pdf.setTextColor(92, 84, 72);
        pdf.text(disp.heroCaption.slice(0, 70), W / 2, 92 + drawH + 22, { align: 'center' });
        textStartY = 92 + drawH + 54;
      } else {
        textStartY = 92 + drawH + 44;
      }
    }

    // Title
    pdf.setTextColor(28, 25, 22);
    pdf.setFont('times', 'bold');
    pdf.setFontSize(22);
    const titleLines = pdf.splitTextToSize(e.title || 'Daily Entry', W - 116);
    pdf.text(titleLines, 58, textStartY);
    textStartY += titleLines.length * 26 + 8;

    // Body text
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(12);
    pdf.setTextColor(40, 36, 30);
    const bodyLines = pdf.splitTextToSize(e.text || '', W - 116);
    pdf.text(bodyLines.slice(0, 22), 58, textStartY);

    // Same-day continuation arrow at bottom
    if (sameAsNext) {
      pdf.setDrawColor(184, 93, 59);
      pdf.setLineWidth(2);
      pdf.setLineDashPattern([4, 4], 0);
      pdf.line(W / 2, H - 88, W / 2, H - 62);
      pdf.setLineDashPattern([], 0);
      pdf.setTextColor(184, 93, 59);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.text('continues next page (same day) ↓', W / 2, H - 50, { align: 'center' });
    }

    pdf.setTextColor(108, 100, 88);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(`InkPath · ${STYLE_META[e.style]?.short || 'Sketch'} · ${e.mood || 'Daily'}`, 54, H - 44);
    pdf.text(`Page ${i + 3}`, W - 54, H - 44, { align: 'right' });
  }

  pdf.save(`inkpath-${ym}-book.pdf`);
  showToast('Monthly PDF Book downloaded!');
}

function renderActiveExport() {
  syncExportScopeButtons();
  const entry = entries.find(e => e.id === activeEntryId) || entries[0];
  if (!entry) return;
  if (exportScope === 'daily') drawExportCanvas(entry, exportFormat);
  else drawRecapCanvas(exportScope, exportFormat, entry);
}

function openShareModal(id, forcedScope = null) {
  const entry = entries.find(e => e.id === id) || entries[0];
  if (!entry) return;
  activeEntryId = entry.id;
  if (forcedScope) exportScope = forcedScope;
  document.getElementById('share-modal').classList.remove('hidden');
  renderActiveExport();
  if (window.lucide) window.lucide.createIcons();
}

// Optional Firebase initialization (loads SDKs dynamically only when configured)
async function initFirebaseIfConfigured() {
  if (!FIREBASE_ENABLED) return;
  try {
    const appMod = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js');
    const authMod = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js');
    const fsMod = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js');
    const fbApp = appMod.initializeApp(CFG.firebase);
    fbAuth = authMod.getAuth(fbApp);
    fbDb = fsMod.getFirestore(fbApp);
    fbMods = { authMod, fsMod };

    const authBtn = document.getElementById('auth-btn');
    authBtn.classList.remove('hidden');
    // Complete mobile redirect sign-in if returning from Google
    authMod.getRedirectResult(fbAuth).catch(err => {
      if (err?.message) showToast('Sign-in error: ' + (err.code || err.message));
    });
    authBtn.addEventListener('click', async () => {
      if (fbUser) {
        try { await authMod.signOut(fbAuth); showToast('Signed out.'); }
        catch (err) { showToast('Sign-out failed: ' + (err.code || 'try again')); }
        return;
      }
      const provider = new authMod.GoogleAuthProvider();
      try {
        await authMod.signInWithPopup(fbAuth, provider);
      } catch (err) {
        const code = err?.code || '';
        if (code === 'auth/popup-blocked' || code === 'auth/popup-closed-by-user' || code === 'auth/operation-not-supported-in-this-environment') {
          showToast('Opening Google sign-in...');
          try { await authMod.signInWithRedirect(fbAuth, provider); }
          catch (err2) { showToast('Sign-in failed: ' + (err2?.code || err2?.message || 'check Firebase')); }
        } else if (code === 'auth/unauthorized-domain') {
          showToast('Add heartfelt-gecko-5f7930.netlify.app in Firebase Authorized domains.');
        } else {
          showToast('Sign-in error: ' + (code || err?.message || 'check Firebase settings'));
        }
      }
    });

    authMod.onAuthStateChanged(fbAuth, async user => {
      fbUser = user;
      document.getElementById('auth-btn-label').textContent = user ? 'Sign out' : 'Sign in';
      document.getElementById('sync-status').textContent = user ? `Synced · ${user.email}` : 'Sign in to sync across devices';
      if (user) {
        const snap = await fsMod.getDocs(fsMod.collection(fbDb, 'diaries', user.uid, 'entries'));
        const cloud = [];
        snap.forEach(d => cloud.push({ id: d.id, ...d.data() }));
        if (cloud.length) {
          const localVideoMap = new Map();
          entries.forEach(le => {
            const vids = (le.media || []).filter(m => m && m.type === 'video' && m.src && m.src.startsWith('idb://'));
            if (vids.length) localVideoMap.set(le.id, vids);
          });
          entries = cloud
            .filter(e => e && e.id && !e.id.startsWith('starter-'))
            .map(e => {
              const cloudMedia = Array.isArray(e.media) ? e.media : [];
              const localVids = localVideoMap.get(e.id) || [];
              const existingKeys = new Set(cloudMedia.map(m => m && m.src));
              const merged = cloudMedia.concat(localVids.filter(v => !existingKeys.has(v.src)));
              return merged.length === cloudMedia.length ? e : { ...e, media: merged };
            })
            .sort((a, b) => b.date.localeCompare(a.date));
          saveLocalEntries();
          renderAll();
        }
      }
    });
  } catch (err) {
    document.getElementById('sync-status').textContent = 'Local mode (Firebase unavailable)';
  }
}

function compressImageToDataUrl(fileOrDataUrl, maxWidth = 820, quality = 0.72) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(null);
    if (typeof fileOrDataUrl === 'string') {
      img.src = fileOrDataUrl;
    } else {
      const reader = new FileReader();
      reader.onload = ev => { img.src = ev.target.result; };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(fileOrDataUrl);
    }
  });
}

// Event Listeners
document.getElementById('input-date').value = TODAY_ISO;
document.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
document.getElementById('clear-date-filter').addEventListener('click', () => { selectedDate = null; renderAll(); });

document.querySelectorAll('.style-filter-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    selectedStyleFilter = chip.dataset.styleFilter;
    document.querySelectorAll('.style-filter-chip').forEach(c => {
      const on = c.dataset.styleFilter === selectedStyleFilter;
      c.classList.toggle('bg-[#24211c]', on); c.classList.toggle('text-[#fcfaf4]', on); c.classList.toggle('border-[#24211c]', on);
      c.classList.toggle('bg-[#fcfaf4]', !on); c.classList.toggle('text-[#24211c]', !on); c.classList.toggle('border-[#24211c]/20', !on);
    });
    renderTimeline();
    if (window.lucide) window.lucide.createIcons();
  });
});

document.getElementById('prev-page-btn').addEventListener('click', () => { notebookIndex--; renderNotebook(); if (window.lucide) window.lucide.createIcons(); });
document.getElementById('next-page-btn').addEventListener('click', () => { notebookIndex++; renderNotebook(); if (window.lucide) window.lucide.createIcons(); });
document.addEventListener('keydown', e => {
  if (activeTab !== 'notebook' || !document.getElementById('composer-modal').classList.contains('hidden')) return;
  if (e.key === 'ArrowRight') { notebookIndex++; renderNotebook(); if (window.lucide) window.lucide.createIcons(); }
  if (e.key === 'ArrowLeft') { notebookIndex--; renderNotebook(); if (window.lucide) window.lucide.createIcons(); }
});

document.getElementById('map-fit-btn').addEventListener('click', () => {
  if (!leafletMap || !leafletMarkers.length) return;
  leafletMap.fitBounds(leafletMarkers.map(m => m.marker.getLatLng()), { padding: [36, 36], maxZoom: 12 });
});

document.getElementById('close-entry-modal').addEventListener('click', () => document.getElementById('entry-modal').classList.add('hidden'));
document.getElementById('open-share-from-modal').addEventListener('click', () => activeEntryId && openShareModal(activeEntryId));
document.getElementById('close-share-modal').addEventListener('click', () => document.getElementById('share-modal').classList.add('hidden'));

document.getElementById('delete-entry-btn').addEventListener('click', async () => {
  if (!activeEntryId) return;
  const id = activeEntryId;
  if (id.startsWith('starter-')) hideStarterId(id);
  entries = entries.filter(e => e.id !== id);
  saveLocalEntries();
  if (fbDb && fbUser && fbMods && !id.startsWith('starter-')) {
    try { await fbMods.fsMod.deleteDoc(fbMods.fsMod.doc(fbDb, 'diaries', fbUser.uid, 'entries', id)); } catch (_) {}
  }
  document.getElementById('entry-modal').classList.add('hidden');
  renderAll();
  showToast('Entry deleted.');
});

document.querySelectorAll('.export-fmt-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    exportFormat = btn.dataset.exportFmt;
    document.querySelectorAll('.export-fmt-btn').forEach(b => {
      const on = b.dataset.exportFmt === exportFormat;
      b.classList.toggle('bg-[#24211c]', on); b.classList.toggle('text-[#fcfaf4]', on); b.classList.toggle('border-2', on); b.classList.toggle('border-[#24211c]', on);
      b.classList.toggle('bg-white', !on); b.classList.toggle('text-[#24211c]', !on); b.classList.toggle('border-[#24211c]/20', !on);
    });
    renderActiveExport();
  });
});

document.getElementById('download-png-btn').addEventListener('click', async () => {
  if (exportScope === 'monthly') {
    const entry = entries.find(e => e.id === activeEntryId) || entries[0];
    await exportMonthlyPdfBook(entry);
    return;
  }
  const canvas = document.getElementById('export-canvas');
  const entry = entries.find(e => e.id === activeEntryId);
  const slug = (entry?.title || 'inkpath-entry').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
  canvas.toBlob(blob => {
    if (!blob) return showToast('Export failed.');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `${exportScope === 'daily' ? slug : 'inkpath-' + exportScope}-${exportFormat}.png`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('PNG downloaded!');
  }, 'image/png');
});

document.getElementById('copy-caption-btn').addEventListener('click', () => {
  const entry = entries.find(e => e.id === activeEntryId);
  if (!entry) return;
  const caption = `${entry.title}\n\n${entry.text}\n\n— ${formatDisplayDate(entry.date)} · ${entry.location?.label || ''}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(caption).then(() => showToast('Caption copied!')).catch(() => showToast('Could not copy caption.'));
  }
});

// Composer
function setStyleSelection(style) {
  composerStyle = style || 'pencil';
  document.querySelectorAll('.style-pick-btn').forEach(b => {
    const on = b.dataset.pickStyle === composerStyle;
    b.classList.toggle('border-2', on); b.classList.toggle('border-[#24211c]', on);
    b.classList.toggle('border', !on); b.classList.toggle('border-[#24211c]/20', !on);
  });
}

function setTextMode(mode) {
  composerTextMode = mode === 'polish' ? 'polish' : 'verbatim';
  const vBtn = document.getElementById('mode-verbatim');
  const pBtn = document.getElementById('mode-polish');
  if (composerTextMode === 'polish') {
    pBtn.className = 'px-2.5 py-1 rounded-md bg-white text-[#24211c] shadow-sm';
    vBtn.className = 'px-2.5 py-1 rounded-md text-[#6c6458]';
  } else {
    vBtn.className = 'px-2.5 py-1 rounded-md bg-white text-[#24211c] shadow-sm';
    pBtn.className = 'px-2.5 py-1 rounded-md text-[#6c6458]';
  }
}

function ensureCoverSelected() {
  const photos = composerMedia.filter(m => m.type === 'photo');
  if (photos.length && !photos.some(p => p.isCover)) {
    photos[0].isCover = true;
  }
}

function renderComposerMediaPreview() {
  ensureCoverSelected();
  const preview = document.getElementById('composer-media-preview');
  preview.innerHTML = composerMedia.map((m, idx) => `
    <div class="relative rounded-xl overflow-hidden border ${m.isCover ? 'border-2 border-[#b85d3b] ring-1 ring-[#b85d3b]/30' : 'border-[#24211c]/20'} bg-white flex flex-col">
      <div class="relative">
        ${m.type === 'video'
          ? (m.src && m.src.startsWith('idb://')
              ? `<video data-idb-src="${m.src}" preload="metadata" playsinline muted class="w-full h-24 object-cover bg-black"></video>`
              : `<video src="${m.src}" preload="metadata" playsinline muted class="w-full h-24 object-cover bg-black"></video>`)
          : `<img src="${m.src}" class="w-full h-24 object-cover bg-[#f5efe2]" />`}
        ${m.type === 'photo' ? `
          <button type="button" data-set-cover="${idx}" class="absolute bottom-1 left-1 px-2 py-0.5 rounded-full text-[10px] font-bold shadow ${m.isCover ? 'bg-[#b85d3b] text-white' : 'bg-white/90 text-[#24211c] hover:bg-white'}">
            ${m.isCover ? '★ Cover' : '☆ Set Cover'}
          </button>` : `<span class="absolute bottom-1 left-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-black/75 text-white">▶ Video</span>`}
        <button type="button" data-rm-media="${idx}" class="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white text-[10px] font-bold" title="Remove">×</button>
      </div>
      <input type="text" data-cap-media="${idx}" value="${escapeHtml(m.caption || '')}" placeholder="Photo title (optional)" class="w-full px-2 py-1.5 text-[11px] border-t border-[#24211c]/10 bg-[#fcfaf4] focus:outline-none focus:bg-white" />
    </div>`).join('');

  preview.querySelectorAll('[data-rm-media]').forEach(btn => btn.addEventListener('click', () => {
    composerMedia.splice(Number(btn.dataset.rmMedia), 1);
    renderComposerMediaPreview();
  }));
  preview.querySelectorAll('[data-set-cover]').forEach(btn => btn.addEventListener('click', () => {
    const targetIdx = Number(btn.dataset.setCover);
    composerMedia.forEach((item, i) => { item.isCover = (i === targetIdx); });
    renderComposerMediaPreview();
  }));
  hydrateIdbVideos(preview);
  preview.querySelectorAll('[data-cap-media]').forEach(inp => inp.addEventListener('input', () => {
    const i = Number(inp.dataset.capMedia);
    if (composerMedia[i]) composerMedia[i].caption = inp.value;
  }));
}

function resetComposerState() {
  editingEntryId = null;
  existingArtOnEdit = null;
  existingAudioOnEdit = null;
  composerMedia = [];
  composerAudioUrl = null;
  composerAudioBlob = null;
  composerCustomCoords = null;
  document.getElementById('composer-form').reset();
  document.getElementById('input-date').value = TODAY_ISO;
  document.getElementById('composer-heading').textContent = 'New Sketch Entry';
  document.getElementById('submit-entry-btn').textContent = 'Sketch This Entry';
  setStyleSelection('pencil');
  setTextMode('verbatim');
  renderComposerMediaPreview();
  document.getElementById('voice-preview-box').classList.add('hidden');
  document.getElementById('voice-status').textContent = '';
  const cmw = document.getElementById('composer-map-wrap'); if (cmw) cmw.classList.add('hidden');
}

function openEditModal(id) {
  const entry = entries.find(e => e.id === id);
  if (!entry) return;
  editingEntryId = entry.id;
  existingArtOnEdit = entry.art || null;
  existingAudioOnEdit = entry.audioUrl || null;

  document.getElementById('composer-heading').textContent = 'Edit Sketch Entry';
  document.getElementById('submit-entry-btn').textContent = 'Save Changes';
  document.getElementById('input-title').value = entry.title || '';
  document.getElementById('input-date').value = entry.date || TODAY_ISO;
  document.getElementById('input-note').value = entry.text || '';
  document.getElementById('input-location-label').value = entry.location?.label || '';
  composerCustomCoords = (entry.location && typeof entry.location.lat === 'number' && typeof entry.location.lng === 'number')
    ? { lat: entry.location.lat, lng: entry.location.lng }
    : null;

  setStyleSelection(entry.style || 'pencil');
  setTextMode(entry.textMode || 'verbatim');

  // Show existing photos/videos (including cover photo & captions) so user can rename, re-pick cover, add, or remove
  const disp = getDisplayMedia(entry);
  composerMedia = [];
  if (disp.heroIsRealPhoto && isValidImgSrc(disp.heroSrc)) {
    composerMedia.push({ type: 'photo', src: disp.heroSrc, caption: disp.heroCaption || '', isCover: true, file: null });
    existingArtOnEdit = null;
  }
  (disp.restMedia || []).forEach(m => {
    composerMedia.push({ type: m.type || 'photo', src: m.src, caption: m.caption || '', isCover: Boolean(m.isCover), file: null });
  });
  renderComposerMediaPreview();

  if (entry.audioUrl) {
    composerAudioUrl = entry.audioUrl;
    document.getElementById('composer-audio-preview').src = entry.audioUrl;
    document.getElementById('voice-preview-box').classList.remove('hidden');
    document.getElementById('voice-status').textContent = 'Existing voice note attached';
  } else {
    composerAudioUrl = null;
    document.getElementById('voice-preview-box').classList.add('hidden');
    document.getElementById('voice-status').textContent = '';
  }

  document.getElementById('entry-modal').classList.add('hidden');
  document.getElementById('composer-modal').classList.remove('hidden');
  if (window.lucide) window.lucide.createIcons();
}

document.getElementById('edit-entry-btn').addEventListener('click', () => {
  if (activeEntryId) openEditModal(activeEntryId);
});

document.getElementById('open-composer-btn').addEventListener('click', () => {
  resetComposerState();
  document.getElementById('composer-modal').classList.remove('hidden');
  if (window.lucide) window.lucide.createIcons();
});
document.getElementById('close-composer-btn').addEventListener('click', () => {
  resetComposerState();
  document.getElementById('composer-modal').classList.add('hidden');
});

document.getElementById('mode-verbatim').addEventListener('click', () => {
  composerTextMode = 'verbatim';
  document.getElementById('mode-verbatim').className = 'px-2.5 py-1 rounded-md bg-white text-[#24211c] shadow-sm';
  document.getElementById('mode-polish').className = 'px-2.5 py-1 rounded-md text-[#6c6458]';
});
document.getElementById('mode-polish').addEventListener('click', () => {
  composerTextMode = 'polish';
  document.getElementById('mode-polish').className = 'px-2.5 py-1 rounded-md bg-white text-[#24211c] shadow-sm';
  document.getElementById('mode-verbatim').className = 'px-2.5 py-1 rounded-md text-[#6c6458]';
});

document.querySelectorAll('.style-pick-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    composerStyle = btn.dataset.pickStyle;
    document.querySelectorAll('.style-pick-btn').forEach(b => {
      const on = b.dataset.pickStyle === composerStyle;
      b.classList.toggle('border-2', on); b.classList.toggle('border-[#24211c]', on);
      b.classList.toggle('border', !on); b.classList.toggle('border-[#24211c]/20', !on);
    });
  });
});

document.getElementById('input-media').addEventListener('change', e => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  files.forEach(file => {
    composerMedia.push({
      type: file.type.startsWith('video/') ? 'video' : 'photo',
      src: URL.createObjectURL(file),
      caption: '',
      isCover: false,
      file
    });
  });
  renderComposerMediaPreview();
  showToast(`Added ${files.length} ${files.length === 1 ? 'item' : 'items'} · ${composerMedia.length} attached`);
  e.target.value = '';
});

document.getElementById('record-voice-btn').addEventListener('click', async () => {
  const label = document.getElementById('record-voice-label');
  const status = document.getElementById('voice-status');
  const dot = document.getElementById('rec-indicator');
  if (isRecording && mediaRecorder) {
    mediaRecorder.stop(); isRecording = false; dot.classList.remove('rec-dot');
    label.textContent = 'Record voice note'; status.textContent = 'Saved audio clip'; return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = []; mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = ev => { if (ev.data.size > 0) audioChunks.push(ev.data); };
    mediaRecorder.onstop = () => {
      composerAudioBlob = new Blob(audioChunks, { type: 'audio/webm' });
      composerAudioUrl = URL.createObjectURL(composerAudioBlob);
      document.getElementById('composer-audio-preview').src = composerAudioUrl;
      document.getElementById('voice-preview-box').classList.remove('hidden');
      stream.getTracks().forEach(t => t.stop());
    };
    mediaRecorder.start(); isRecording = true; dot.classList.add('rec-dot');
    label.textContent = 'Stop recording'; status.textContent = 'Listening...';
  } catch (_) {
    status.textContent = 'Mic blocked — type your note above.';
  }
});

document.getElementById('remove-voice-btn').addEventListener('click', () => {
  composerAudioUrl = null; composerAudioBlob = null;
  document.getElementById('voice-preview-box').classList.add('hidden');
  document.getElementById('voice-status').textContent = '';
});

async function reverseGeocodePlace(lat, lng) {
  try {
    const res = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&localityLanguage=en`);
    if (res.ok) {
      const data = await res.json();
      const parts = [data.locality, data.city || data.principalSubdivision].filter(Boolean);
      const unique = [...new Set(parts)];
      if (unique.length) return unique.join(', ');
    }
  } catch (_) {}
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`);
    if (res.ok) {
      const data = await res.json();
      const addr = data.address || {};
      const parts = [addr.suburb || addr.neighbourhood || addr.village || addr.town, addr.city || addr.state_district || addr.state].filter(Boolean);
      const unique = [...new Set(parts)];
      if (unique.length) return unique.join(', ');
    }
  } catch (_) {}
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

document.getElementById('gps-btn').addEventListener('click', () => {
  if (!navigator.geolocation) return showToast('GPS unavailable.');
  const labelInput = document.getElementById('input-location-label');
  const gpsBtn = document.getElementById('gps-btn');
  const prevLabel = gpsBtn.innerHTML;
  gpsBtn.textContent = 'Finding place...';
  navigator.geolocation.getCurrentPosition(
    async pos => {
      const { latitude: lat, longitude: lng } = pos.coords;
      composerCustomCoords = { lat, lng };
      const placeName = await reverseGeocodePlace(lat, lng);
      labelInput.value = placeName;
      gpsBtn.innerHTML = prevLabel;
      if (window.lucide) window.lucide.createIcons();
      showToast(`Location set: ${placeName}`);
    },
    () => {
      gpsBtn.innerHTML = prevLabel;
      if (window.lucide) window.lucide.createIcons();
      showToast('Location permission denied — using preset.');
    }
  );
});

document.getElementById('composer-form').addEventListener('submit', async e => {
  e.preventDefault();
  const submitBtn = document.getElementById('submit-entry-btn');
  const rawNote = document.getElementById('input-note').value.trim();
  if (!rawNote) return;

  const isEditing = Boolean(editingEntryId);
  submitBtn.disabled = true;
  submitBtn.textContent = isEditing ? 'Saving changes...' : 'Sketching entry...';

  const presetVal = document.getElementById('input-location-preset').value.split(',');
  const location = {
    lat: composerCustomCoords ? composerCustomCoords.lat : Number(presetVal[0]),
    lng: composerCustomCoords ? composerCustomCoords.lng : Number(presetVal[1]),
    label: document.getElementById('input-location-label').value.trim() || presetVal.slice(2).join(',').trim()
  };

  let aiTitle = document.getElementById('input-title').value.trim();
  let aiText = rawNote;
  let aiMood = composerTextMode === 'polish' ? 'Reflected' : 'Raw Note';
  let aiArt = (isEditing && existingArtOnEdit) ? existingArtOnEdit : STYLE_META[composerStyle].art;
  let gotFreshAiArt = false;

  // Skip AI rewrite on edit when user chose Verbatim so exact edits save instantaneously
  if (!isEditing || composerTextMode === 'polish') try {
    const res = await fetch('/api/create-sketch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText: rawNote, style: composerStyle, textMode: composerTextMode, locationLabel: location.label })
    });
    if (res.ok) {
      const data = await res.json();
      if (!aiTitle && data.title) aiTitle = data.title;
      if (data.text) aiText = data.text;
      if (data.mood) aiMood = data.mood;
      if (data.imageDataUrl) { aiArt = data.imageDataUrl; gotFreshAiArt = true; }
    }
  } catch (_) {}

  const existingObj = isEditing ? entries.find(x => x.id === editingEntryId) : null;
  const entryId = isEditing ? editingEntryId : ('e-' + Date.now());
  // Compress AI sketch data URL if returned so Firestore stays well under 1MB per doc
  if (aiArt && aiArt.startsWith('data:image/')) {
    aiArt = (await compressImageToDataUrl(aiArt, 820, 0.72)) || aiArt;
  }

  // Adaptive compression keeps multi-photo entries safely under Firestore's 1MB limit so photos never silently disappear!
  const photoCount = composerMedia.filter(m => m.type === 'photo').length;
  const maxW = photoCount >= 5 ? 520 : photoCount >= 3 ? 640 : 800;
  const qual = photoCount >= 5 ? 0.54 : photoCount >= 3 ? 0.62 : 0.72;

  const prevBtnText = submitBtn.textContent;
  if (composerMedia.length) submitBtn.textContent = 'Saving media…';
  const uploadedMedia = [];
  for (let i = 0; i < composerMedia.length; i++) {
    const m = composerMedia[i];
    let finalSrc = m.src;
    if (m.type === 'photo') {
      if (m.file) {
        finalSrc = await compressImageToDataUrl(m.file, maxW, qual);
        if (!finalSrc) finalSrc = await compressImageToDataUrl(m.file, 560, 0.55);
      } else if (m.src && m.src.startsWith('data:image/') && photoCount >= 3) {
        finalSrc = (await compressImageToDataUrl(m.src, maxW, qual)) || m.src;
      }
      if (!finalSrc || finalSrc.startsWith('blob:')) continue;
    } else if (m.type === 'video') {
      if (m.file) {
        const key = `idb://vid_${entryId}_${Date.now()}_${i}`;
        try {
          await idbPutVideo(key, m.file);
          idbVideoUrlCache.set(key, URL.createObjectURL(m.file));
          finalSrc = key;
        } catch (_) {
          showToast('Video could not be saved locally (storage full).');
          continue;
        }
      } else if (!finalSrc || finalSrc.startsWith('blob:')) {
        continue;
      }
    }
    uploadedMedia.push({
      type: m.type,
      src: finalSrc,
      caption: (m.caption || '').trim(),
      isCover: m.type === 'photo' ? Boolean(m.isCover) : false
    });
  }
  submitBtn.textContent = prevBtnText;

  let finalAudioUrl = composerAudioUrl;

  const selectedCover = uploadedMedia.find(m => m.type === 'photo' && m.isCover) || uploadedMedia.find(m => m.type === 'photo');
  const hasRealExistingArt = isEditing && existingArtOnEdit && !DEFAULT_ARTS.has(existingArtOnEdit) && !/assets\/(pencil|watercolor|charcoal|comic)\.jpg/i.test(existingArtOnEdit);
  const usePhotoAsHero = Boolean(selectedCover && !gotFreshAiArt && !hasRealExistingArt);
  const heroArt = usePhotoAsHero ? selectedCover.src : aiArt;
  const coverCaption = usePhotoAsHero ? (selectedCover.caption || '') : '';
  const remainingMedia = usePhotoAsHero
    ? uploadedMedia.filter(m => m !== selectedCover)
    : uploadedMedia;

  const newEntry = {
    id: entryId,
    date: document.getElementById('input-date').value || TODAY_ISO,
    title: aiTitle || rawNote.split(/[.!?]/)[0].slice(0, 38) || 'Daily sketch',
    text: aiText,
    textMode: composerTextMode,
    style: composerStyle,
    mood: aiMood,
    location,
    art: heroArt,
    coverCaption,
    media: remainingMedia,
    audioUrl: finalAudioUrl || null
  };

  if (isEditing) {
    const idx = entries.findIndex(x => x.id === entryId);
    if (idx !== -1) entries[idx] = { ...existingObj, ...newEntry };
    else entries.unshift(newEntry);
  } else {
    entries.unshift(newEntry);
  }
  saveLocalEntries();
  if (fbDb && fbUser && fbMods) {
    try {
      const cleanMedia = (newEntry.media || []).filter(m => m.src && !m.src.startsWith('blob:'));
      let cleanArt = newEntry.art;
      if (!isValidImgSrc(cleanArt)) {
        const firstReal = cleanMedia.find(m => m.type === 'photo' && isValidImgSrc(m.src));
        cleanArt = firstReal ? firstReal.src : (STYLE_META[newEntry.style] || STYLE_META.pencil).art;
      }
      let cloudEntry = {
        ...newEntry,
        art: cleanArt,
        media: cleanMedia,
        audioUrl: (newEntry.audioUrl && !newEntry.audioUrl.startsWith('blob:')) ? newEntry.audioUrl : null
      };
      // If multi-photo doc is still near Firestore's 1MB cap, gently re-compress images instead of dropping photos
      if (JSON.stringify(cloudEntry).length > 880000) {
        if (cloudEntry.art && cloudEntry.art.startsWith('data:image/')) {
          cloudEntry.art = (await compressImageToDataUrl(cloudEntry.art, 480, 0.48)) || cloudEntry.art;
        }
        const squeezed = [];
        for (const m of cloudEntry.media) {
          if (m.type === 'photo' && m.src.startsWith('data:image/')) {
            squeezed.push({ ...m, src: (await compressImageToDataUrl(m.src, 460, 0.46)) || m.src });
          } else squeezed.push(m);
        }
        cloudEntry.media = squeezed;
      }
      await fbMods.fsMod.setDoc(fbMods.fsMod.doc(fbDb, 'diaries', fbUser.uid, 'entries', entryId), cloudEntry);
    } catch (_) {
      showToast('Saved locally (photo too large for free sync).');
    }
  }

  resetComposerState();
  document.getElementById('composer-modal').classList.add('hidden');
  submitBtn.disabled = false;

  selectedDate = null;
  if (!isEditing) notebookIndex = 0;
  renderAll();
  openEntryModal(newEntry.id);
  showToast(isEditing ? 'Changes saved!' : 'Sketch entry saved!');
});

// PIN Lock
function updatePinDots() {
  document.querySelectorAll('#pin-dots span').forEach((d, i) => d.classList.toggle('bg-[#24211c]', i < pinBuffer.length));
}
function openLockScreen() {
  pinBuffer = '';
  document.getElementById('pin-error').textContent = '';
  updatePinDots();
  document.getElementById('pin-settings-modal').classList.add('hidden');
  document.getElementById('lock-overlay').classList.remove('hidden');
}

document.getElementById('lock-demo-btn').addEventListener('click', () => {
  document.getElementById('new-pin-input').value = '';
  document.getElementById('pin-save-hint').textContent = `Current PIN is set (${getAppPin() === '1234' ? 'default 1234' : 'custom'}).`;
  document.getElementById('pin-settings-modal').classList.remove('hidden');
  if (window.lucide) window.lucide.createIcons();
});

document.getElementById('close-pin-settings').addEventListener('click', () => {
  document.getElementById('pin-settings-modal').classList.add('hidden');
});

document.getElementById('save-pin-btn').addEventListener('click', () => {
  const val = document.getElementById('new-pin-input').value.trim();
  if (!/^\d{4}$/.test(val)) {
    document.getElementById('pin-save-hint').textContent = 'Please enter exactly 4 numbers.';
    return;
  }
  try { localStorage.setItem('inkpath_pin_v1', val); } catch (_) {}
  document.getElementById('pin-save-hint').textContent = 'PIN saved! Tap Lock Now to test it.';
  document.getElementById('new-pin-input').value = '';
  showToast('New 4-digit PIN saved!');
});

document.getElementById('lock-now-btn').addEventListener('click', openLockScreen);
document.querySelectorAll('.pin-key').forEach(btn => {
  btn.addEventListener('click', () => {
    if (pinBuffer.length >= 4) return;
    pinBuffer += btn.dataset.pin; updatePinDots();
    if (pinBuffer.length === 4) {
      if (pinBuffer === getAppPin()) { document.getElementById('lock-overlay').classList.add('hidden'); showToast('Unlocked!'); }
      else { document.getElementById('pin-error').textContent = 'Incorrect PIN'; setTimeout(() => { pinBuffer = ''; updatePinDots(); }, 450); }
    }
  });
});
document.getElementById('pin-clear').addEventListener('click', () => { pinBuffer = ''; updatePinDots(); });
document.getElementById('pin-unlock-bypass').addEventListener('click', () => document.getElementById('lock-overlay').classList.add('hidden'));

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js?v=12').then(reg => reg.update()).catch(() => {});
}

renderAll();
initFirebaseIfConfigured();


document.querySelectorAll('.export-scope-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    exportScope = btn.dataset.exportScope;
    renderActiveExport();
  });
});

const openRecapBtn = document.getElementById('open-recap-btn');
if (openRecapBtn) {
  openRecapBtn.addEventListener('click', () => {
    if (!entries.length) return showToast('Add an entry first.');
    openShareModal(entries[0].id, 'weekly');
  });
}


function updatePickerUi(lat, lng, labelText) {
  const hint = document.getElementById('picker-coords-hint');
  const link = document.getElementById('picker-gmaps-link');
  if (hint) hint.textContent = labelText || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  if (link) link.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lat + ',' + lng)}`;
}

async function applyPickedCoords(lat, lng) {
  composerCustomCoords = { lat, lng };
  updatePickerUi(lat, lng, 'Finding place name...');
  const placeName = await reverseGeocodePlace(lat, lng);
  document.getElementById('input-location-label').value = placeName;
  updatePickerUi(lat, lng, `Pinned: ${placeName}`);
}

function initOrRefreshPickerMap() {
  const wrap = document.getElementById('composer-map-wrap');
  if (!wrap || wrap.classList.contains('hidden')) return;
  const presetVal = document.getElementById('input-location-preset').value.split(',');
  const lat = composerCustomCoords ? composerCustomCoords.lat : Number(presetVal[0]) || 13.0601;
  const lng = composerCustomCoords ? composerCustomCoords.lng : Number(presetVal[1]) || 77.5176;

  if (!pickerMap) {
    pickerMap = L.map('composer-map', { zoomControl: true }).setView([lat, lng], 14);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18, attribution: 'Tiles © Esri'
    }).addTo(pickerMap);
    pickerMarker = L.marker([lat, lng], { draggable: true }).addTo(pickerMap);
    pickerMarker.on('dragend', () => {
      const p = pickerMarker.getLatLng();
      applyPickedCoords(p.lat, p.lng);
    });
    pickerMap.on('click', ev => {
      pickerMarker.setLatLng(ev.latlng);
      applyPickedCoords(ev.latlng.lat, ev.latlng.lng);
    });
  } else {
    pickerMap.setView([lat, lng], 14);
    pickerMarker.setLatLng([lat, lng]);
  }
  updatePickerUi(lat, lng, document.getElementById('input-location-label').value || `${lat.toFixed(4)}, ${lng.toFixed(4)}`);
  setTimeout(() => pickerMap.invalidateSize(), 120);
}

const togglePickerBtn = document.getElementById('toggle-picker-map-btn');
if (togglePickerBtn) {
  togglePickerBtn.addEventListener('click', () => {
    const wrap = document.getElementById('composer-map-wrap');
    wrap.classList.toggle('hidden');
    if (!wrap.classList.contains('hidden')) initOrRefreshPickerMap();
  });
}

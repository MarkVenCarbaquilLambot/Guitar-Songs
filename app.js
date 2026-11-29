'use strict';

// Set this to the HTTPS GitHub Pages songs.json URL before packaging Android.
const publishedCatalogUrl = '';
const storageKey = 'guitar-songs.catalog';
const offlineStorageKey = 'guitar-songs.offline-songs';
const elements = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const starter = JSON.parse(elements['starter-catalog'].textContent);
const naturalNotes = { A: 9, B: 11, C: 0, D: 2, E: 4, F: 5, G: 7 };
const sharpNotes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const flatNotes = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const keyPattern = /^[A-G][#b]?m?$/;
let catalog = starter;
let sourceCatalog = starter;
let offlineSongs = [];
let currentSong;
let lyricsOnly = false;
let browseByArtist = false;
const songOrder = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
let semitones = 0;
let frameId = 0;
let previousTime;
let scrollPosition = 0;
let nativeRequestNumber = 0;

function parseCatalog(raw) {
  const data = JSON.parse(raw);
  const ids = new Set();
  if (!Number.isSafeInteger(data?.version) || data.version < 1 || !Array.isArray(data.songs)) {
    throw new Error('Invalid catalog format.');
  }
  for (const song of data.songs) {
    if (!song || !['id', 'title', 'artistId', 'artist', 'key', 'sheet'].every(
      field => typeof song[field] === 'string' && song[field].trim()
    ) || !keyPattern.test(song.key) || ids.has(song.id)) {
      throw new Error('Invalid or duplicate song in the catalog.');
    }
    ids.add(song.id);
  }
  return data;
}

try {
  const saved = parseCatalog(localStorage.getItem(storageKey));
  if (saved.version >= starter.version) sourceCatalog = saved;
} catch {
  // The bundled catalog also works when local storage is unavailable.
}

try {
  const saved = JSON.parse(localStorage.getItem(offlineStorageKey));
  if (Array.isArray(saved)) offlineSongs = parseCatalog(JSON.stringify({ version: 1, songs: saved })).songs;
} catch {}
catalog = withOfflineSongs(sourceCatalog);

function withOfflineSongs(base) {
  const ids = new Set(base.songs.map(song => song.id));
  const identity = song => normalizeSearch(song.artist) + ':' + normalizeSearch(song.title);
  const titles = new Set(base.songs.map(identity));
  return { ...base, songs: [...base.songs, ...offlineSongs.filter(song => !ids.has(song.id) && !titles.has(identity(song)))] };
}

function saveOfflineSongs(songs) {
  const combined = [...offlineSongs, ...songs];
  localStorage.setItem(offlineStorageKey, JSON.stringify(combined));
  offlineSongs = combined;
  catalog = withOfflineSongs(sourceCatalog);
  renderSearch();
}

function transposeNote(note, offset, notes) {
  const accidental = note[1] === '#' ? 1 : note[1] === 'b' ? -1 : 0;
  const pitch = naturalNotes[note[0]] + accidental + offset;
  return notes[((pitch % 12) + 12) % 12];
}

function transposeChord(chord) {
  const offset = semitones % 12;
  if (!offset) return chord;
  const match = chord.match(/^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/);
  if (!match) return chord;
  const [, root, quality, bass] = match;
  const target = transposeNote(currentSong.key, offset, sharpNotes);
  const flatKeys = currentSong.key.endsWith('m') ? ['D#', 'G#', 'A#'] : ['F', 'A#', 'D#', 'G#'];
  const notes = currentSong.key.includes('b') || flatKeys.includes(target) ? flatNotes : sharpNotes;
  return transposeNote(root, offset, notes) + quality + (bass ? '/' + transposeNote(bass, offset, notes) : '');
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function renderList(list, songs) {
  list.replaceChildren();
  for (const song of songs) {
    const item = element('li');
    const button = element('button', 'song-link');
    button.type = 'button';
    const info = element('span');
    info.append(element('span', 'song-name', song.title), element('span', 'song-meta', song.artist));
    button.append(info, element('span', 'song-key', song.key));
    button.addEventListener('click', () => openSong(song));
    item.append(button);
    list.append(item);
  }
}

function normalizeSearch(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function renderSearch() {
  const query = normalizeSearch(elements.search.value);
  const matches = catalog.songs.filter(song =>
    normalizeSearch(song.title).includes(query) || normalizeSearch(song.artist).includes(query));
  matches.sort((left, right) => songOrder.compare(left.title, right.title) ||
    songOrder.compare(left.artist, right.artist));
  if (browseByArtist && matches.length) {
    renderArtists(matches, Boolean(query));
  } else {
    renderList(elements.results, matches);
  }
  if (!matches.length) {
    const message = query ? 'No songs match your search.' : 'The catalog is empty.';
    elements.results.append(element('li', 'muted', message));
  }
}

function renderArtists(songs, expand) {
  const groups = new Map();
  for (const song of songs) {
    if (!groups.has(song.artistId)) groups.set(song.artistId, []);
    groups.get(song.artistId).push(song);
  }
  const sorted = [...groups.values()].sort(([left], [right]) => songOrder.compare(left.artist, right.artist));
  elements.results.replaceChildren();
  for (const group of sorted) {
    const item = element('li');
    const artist = element('details', 'artist-group');
    artist.open = expand;
    const label = element('summary', '', group[0].artist);
    const list = element('ul', 'song-list');
    renderList(list, group);
    artist.append(label, list);
    item.append(artist);
    elements.results.append(item);
  }
}

function setBrowseMode(byArtist) {
  browseByArtist = byArtist;
  elements['sort-song'].setAttribute('aria-pressed', String(!byArtist));
  elements['sort-artist'].setAttribute('aria-pressed', String(byArtist));
  renderSearch();
}

function chordControl(chord, interactive) {
  const label = element(interactive && chord ? 'button' : 'span', 'chord-label', chord);
  if (interactive && chord) {
    label.type = 'button';
    label.setAttribute('aria-label', 'Show guitar chord ' + chord);
    label.onclick = () => showChordDiagrams([chord], 'Guitar chord');
  }
  return label;
}

function chordMarkers(line) {
  return [...line.matchAll(/\[([^\[\]\r\n]+)\]|<([^<>\r\n]+)>/g)];
}

function addSegment(line, label, lyric) {
  const segment = element('span', 'chord-segment');
  segment.append(label, element('span', 'chord-lyric', lyric));
  line.append(segment);
}

function angleChords(source, transform, interactive) {
  const row = element('span', 'angle-chords');
  for (const part of source.match(/\s+|\S+/g) || []) {
    row.append(part.trim() ? chordControl(transform(part), interactive) : document.createTextNode(part));
  }
  return row;
}

function makeChordSheet(source, transformChord = value => value, interactive = false, hideChords = false) {
  const sheet = document.createDocumentFragment();
  for (const text of source.split(/\r?\n/)) {
    const heading = text.match(/^\{([^{}]+)\}$/);
    if (heading) {
      sheet.append(element('h2', '', heading[1]));
      continue;
    }
    if (!text.trim()) {
      sheet.append(element('div', 'chord-space'));
      continue;
    }
    const markers = chordMarkers(text);
    const angleRow = /^\s*(?:<[^<>]+>\s*)+$/.test(text);
    const line = element('div', angleRow ? 'chord-line angle-row' : 'chord-line');
    if (hideChords || !markers.length) {
      let lyric = text;
      for (const match of hideChords ? [...markers].reverse() : []) {
        lyric = lyric.slice(0, match.index) + lyric.slice(match.index + match[0].length);
      }
      if (!lyric.trim()) continue;
      line.append(element('span', 'chord-lyric', lyric));
    } else {
      if (markers[0].index > 0) addSegment(line, chordControl('', false), text.slice(0, markers[0].index));
      markers.forEach((match, index) => {
        const end = markers[index + 1]?.index ?? text.length;
        const label = match[2] !== undefined
          ? angleChords(match[2], transformChord, interactive)
          : chordControl(transformChord(match[1]), interactive);
        addSegment(line, label, text.slice(match.index + match[0].length, end));
      });
    }
    sheet.append(line);
  }
  return sheet;
}

function renderSheet() {
  elements.key.value = transposeChord(currentSong.key);
  elements.reset.disabled = semitones === 0;
  elements.sheet.replaceChildren(makeChordSheet(currentSong.sheet, transposeChord, !lyricsOnly, lyricsOnly));
  const names = [...new Set(currentSong.sheet.split(/\r?\n/).flatMap(line => {
    if (/^\{[^{}]+\}$/.test(line)) return [];
    return chordMarkers(line).flatMap(mark => mark[2] === undefined ? [mark[1]] : mark[2].trim().split(/\s+/).filter(Boolean));
  }).map(transposeChord))];
  if (typeof renderChordReference === 'function') renderChordReference(lyricsOnly ? [] : names);
}

function openSong(song) {
  pauseScroll();
  currentSong = song;
  lyricsOnly = false;
  elements['song-lyrics'].setAttribute('aria-pressed', 'false');
  elements['song-setlist-picker'].hidden = true;
  elements['song-add-setlist'].setAttribute('aria-expanded', 'false');
  elements['song-setlist-status'].hidden = true;
  semitones = 0;
  elements.title.textContent = song.title;
  elements.artist.textContent = song.artist;
  elements.uploader.textContent = song.uploadedBy ? 'Uploaded by ' + song.uploadedBy : 'Uploader unavailable';
  renderSheet();
  const similar = catalog.songs.filter(other => other.artistId === song.artistId && other.id !== song.id);
  renderList(elements.recommendations, similar);
  elements['no-recommendations'].hidden = similar.length > 0;
  elements.library.hidden = true;
  elements.song.hidden = false;
  window.scrollTo(0, 0);
  elements.title.focus({ preventScroll: true });
  if (typeof globalThis.refreshSongComments === 'function') globalThis.refreshSongComments();
}

function pauseScroll() {
  cancelAnimationFrame(frameId);
  frameId = 0;
  previousTime = undefined;
  elements.scroll.textContent = 'Auto-scroll';
}

function scrollFrame(time) {
  const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
  if (window.scrollY >= maxScroll - 1) {
    pauseScroll();
    return;
  }
  // Preserve fractional movement at slow speeds while allowing manual scrolling.
  if (Math.abs(window.scrollY - scrollPosition) >= 2) scrollPosition = window.scrollY;
  const elapsed = Math.min(time - (previousTime ?? time), 50);
  scrollPosition += elapsed * Number(elements.speed.value) * 0.009;
  previousTime = time;
  window.scrollTo(0, scrollPosition);
  frameId = requestAnimationFrame(scrollFrame);
}

function nativeDownload(url) {
  return new Promise((resolve, reject) => {
    const bridge = window.AppInventor;
    const id = ++nativeRequestNumber;
    const replyPrefix = 'catalog-result|' + id + '|';
    const timeout = setTimeout(() => {
      clearInterval(poll);
      reject(new Error('The app download timed out.'));
    }, 20000);
    const poll = setInterval(() => {
      const reply = bridge.getWebViewString();
      if (!reply.startsWith(replyPrefix)) return;
      clearTimeout(timeout);
      clearInterval(poll);
      const body = reply.slice(replyPrefix.length);
      if (!body) reject(new Error('The app could not download the catalog.'));
      else resolve(body);
    }, 125);
    try {
      bridge.setWebViewString('catalog-sync|' + id + '|' + url);
    } catch (error) {
      clearTimeout(timeout);
      clearInterval(poll);
      reject(error);
    }
  });
}

function saveCatalog(raw) {
  const update = parseCatalog(raw);
  if (update.version < catalog.version) throw new Error('The published catalog is older than the current copy.');
  localStorage.setItem(storageKey, raw);
  sourceCatalog = update;
  catalog = withOfflineSongs(sourceCatalog);
  renderSearch();
}

async function syncCatalog({ quiet = false } = {}) {
  const native = window.AppInventor && typeof window.AppInventor.setWebViewString === 'function';
  if ((native || location.protocol === 'file:') && !publishedCatalogUrl) {
    if (!quiet) elements.status.textContent = 'Sync needs a published catalog URL or a local web server.';
    return;
  }

  const url = new URL(publishedCatalogUrl || 'songs.json', location.href).href;
  elements.sync.disabled = true;
  if (!quiet) elements.status.textContent = 'Checking for updates…';
  try {
    let raw;
    if (native) {
      raw = await nativeDownload(url);
    } else {
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Download failed.');
      raw = await response.text();
    }
    const previousVersion = catalog.version;
    saveCatalog(raw);
    elements.status.textContent = quiet || catalog.version === previousVersion
      ? 'Catalog v' + catalog.version
      : 'Catalog updated to v' + catalog.version + '.';
  } catch {
    if (!quiet) elements.status.textContent = 'Sync failed. Still using catalog v' + catalog.version + '.';
  } finally {
    elements.sync.disabled = false;
  }
}

elements.search.addEventListener('input', renderSearch);
elements['sort-song'].addEventListener('click', () => setBrowseMode(false));
elements['sort-artist'].addEventListener('click', () => setBrowseMode(true));
elements.sync.addEventListener('click', () => syncCatalog());
elements.back.addEventListener('click', () => {
  pauseScroll();
  elements.song.hidden = true;
  elements.library.hidden = false;
  elements.search.focus();
  window.scrollTo(0, 0);
});
elements['song-print'].addEventListener('click', () => {
  pauseScroll();
  window.print();
});
elements['song-lyrics'].addEventListener('click', () => {
  lyricsOnly = !lyricsOnly;
  elements['song-lyrics'].setAttribute('aria-pressed', String(lyricsOnly));
  renderSheet();
});
elements.down.addEventListener('click', () => { semitones--; renderSheet(); });
elements.up.addEventListener('click', () => { semitones++; renderSheet(); });
elements.reset.addEventListener('click', () => { semitones = 0; renderSheet(); });
elements.speed.addEventListener('input', () => { elements['speed-value'].value = elements.speed.value; });
elements.scroll.addEventListener('click', () => {
  if (frameId) {
    pauseScroll();
  } else if (window.scrollY < document.documentElement.scrollHeight - window.innerHeight - 1) {
    scrollPosition = window.scrollY;
    elements.scroll.textContent = 'Pause';
    frameId = requestAnimationFrame(scrollFrame);
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseScroll();
});

renderSearch();
elements.status.textContent = 'Catalog v' + catalog.version;
if (!window.AppInventor && /^https?:$/.test(location.protocol)) {
  syncCatalog({ quiet: true });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

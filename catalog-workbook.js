'use strict';

const catalogHeaders = ['Song Title', 'Original Key', 'Chord Sheet', 'Artist', 'Artist ID', 'Song ID', 'Uploaded By'];
const catalogMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function makeCatalogWorkbook(songs) {
  const xml = value => String(value ?? '')
    .replace(/_x[\da-f]{4}_/gi, match => '_x005F_' + match.slice(1))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]);
  const table = [catalogHeaders, ...songs.map(song =>
    [song.title, song.key, song.sheet, song.artist, song.artistId, song.id, song.uploadedBy])];
  const worksheet = table.map((row, index) => '<row r="' + (index + 1) + '">' + row.map((value, column) =>
    '<c r="' + String.fromCharCode(65 + column) + (index + 1) +
    '" t="inlineStr"><is><t xml:space="preserve">' + xml(value) + '</t></is></c>').join('') + '</row>').join('');
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageRel = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const files = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': '<Relationships xmlns="' + packageRel + '"><Relationship Id="rId1" Type="' + rel +
      '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<workbook xmlns="' + main + '" xmlns:r="' + rel +
      '"><sheets><sheet name="Songs" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="' + packageRel +
      '"><Relationship Id="rId1" Type="' + rel + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': '<worksheet xmlns="' + main +
      '"><cols><col min="1" max="1" width="28" customWidth="1"/><col min="3" max="3" width="70" customWidth="1"/></cols><sheetData>' +
      worksheet + '</sheetData></worksheet>'
  };
  return new Blob(makeStoredZip(files), { type: catalogMime });
}

function makeStoredZip(files) {
  const encoder = new TextEncoder();
  const local = [];
  const central = [];
  let offset = 0;
  let directorySize = 0;
  function header(length, signature) {
    const bytes = new Uint8Array(length);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, signature, true);
    return { bytes, view };
  }
  const crcTable = Array.from({ length: 256 }, (_, entry) => {
    for (let bit = 0; bit < 8; bit++) entry = (entry >>> 1) ^ ((entry & 1) ? 0xedb88320 : 0);
    return entry;
  });
  for (const [filename, content] of Object.entries(files)) {
    const name = encoder.encode(filename);
    const body = encoder.encode(content);
    let crc = 0xffffffff;
    for (const byte of body) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    crc ^= 0xffffffff;
    const entry = header(30, 0x04034b50);
    entry.view.setUint16(4, 20, true);
    entry.view.setUint32(14, crc, true);
    entry.view.setUint32(18, body.length, true);
    entry.view.setUint32(22, body.length, true);
    entry.view.setUint16(26, name.length, true);
    local.push(entry.bytes, name, body);
    const directory = header(46, 0x02014b50);
    directory.view.setUint16(4, 20, true);
    directory.view.setUint16(6, 20, true);
    directory.view.setUint32(16, crc, true);
    directory.view.setUint32(20, body.length, true);
    directory.view.setUint32(24, body.length, true);
    directory.view.setUint16(28, name.length, true);
    directory.view.setUint32(42, offset, true);
    central.push(directory.bytes, name);
    offset += entry.bytes.length + name.length + body.length;
    directorySize += directory.bytes.length + name.length;
  }
  const end = header(22, 0x06054b50);
  const count = Object.keys(files).length;
  end.view.setUint16(8, count, true);
  end.view.setUint16(10, count, true);
  end.view.setUint32(12, directorySize, true);
  end.view.setUint32(16, offset, true);
  return [...local, ...central, end.bytes];
}

function planCatalogImport(rows, current, createId = () => crypto.randomUUID()) {
  const normalize = value => value.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const validKey = /^[A-G][#b]?m?$/;
  const artists = new Map(current.songs.map(song => [normalize(song.artist), { name: song.artist, id: song.artistId }]));
  const usedArtistIds = new Set(current.songs.map(song => song.artistId));
  const usedIds = new Set(current.songs.map(song => song.id));
  const identity = song => normalize(song.artist) + ':' + normalize(song.title);
  const usedTitles = new Set(current.songs.map(identity));
  const songs = [...current.songs];
  let skipped = 0;
  for (const row of rows) {
    if (!Array.isArray(row?.fields) || row.fields.length !== 7 || !row.fields.every(field => typeof field === 'string')) {
      throw new Error('Invalid catalog row.');
    }
    const [title, key, sheet, name, artistId, id, uploadedBy] = row.fields;
    if (row.problem || !normalize(title) || title.length > 120 || !validKey.test(key) ||
        !sheet.trim() || sheet.length > 16000 || !normalize(name) || name.length > 100 ||
        !id || id.length > 160 || !artistId || artistId.length > 160 || uploadedBy.length > 100) {
      throw new Error('Invalid catalog entry on Excel row ' + row.number + '.');
    }
    if (usedTitles.has(identity({ artist: name, title }))) {
      skipped++;
      continue;
    }
    let artist = artists.get(normalize(name));
    if (!artist) {
      artist = { name, id: usedArtistIds.has(artistId) ? createId() : artistId };
      artists.set(normalize(name), artist);
      usedArtistIds.add(artist.id);
    }
    const song = { id: usedIds.has(id) ? createId() : id, title, key, sheet,
      artist: artist.name, artistId: artist.id, uploadedBy };
    songs.push(song);
    usedIds.add(song.id);
    usedTitles.add(identity(song));
  }
  return { catalog: { ...current, songs }, added: songs.length - current.songs.length, skipped };
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = element('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

globalThis.planCatalogImport = planCatalogImport;

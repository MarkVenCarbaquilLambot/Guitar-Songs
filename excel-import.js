'use strict';

async function readSongWorkbook(file, database = false) {
  const columns = database ? catalogHeaders : ['Song Title', 'Original Key', 'Chord Sheet'];
  const rowLimit = database ? 20000 : 100;
  const maximum = (database ? 32 : 8) * 1024 * 1024;
  if (file.size > maximum) throw new Error('The .xlsx workbook exceeds the size limit.');
  const buffer = await file.arrayBuffer();
  const zip = new DataView(buffer);
  const decoder = new TextDecoder();
  const u16 = offset => zip.getUint16(offset, true);
  const u32 = offset => zip.getUint32(offset, true);
  let end = zip.byteLength - 22;
  const earliest = Math.max(0, end - 65535);
  while (end >= earliest && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== zip.byteLength)) end--;
  if (end < earliest || u16(end + 4) || u16(end + 6) || u16(end + 10) > 2048) {
    throw new Error('This file is not a supported .xlsx workbook.');
  }
  const entries = new Map();
  let offset = u32(end + 16);
  for (let index = 0; index < u16(end + 10); index++) {
    if (offset + 46 > end || u32(offset) !== 0x02014b50) throw new Error('Invalid workbook archive.');
    const size = u16(offset + 28);
    const next = offset + 46 + size + u16(offset + 30) + u16(offset + 32);
    if (next > end) throw new Error('Invalid workbook archive.');
    const name = decoder.decode(new Uint8Array(buffer, offset + 46, size));
    entries.set(name, { flags: u16(offset + 8), method: u16(offset + 10),
      compressed: u32(offset + 20), expanded: u32(offset + 24), start: u32(offset + 42) });
    offset = next;
  }

  async function xml(name, optional = false) {
    const entry = entries.get(name);
    if (!entry && optional) return null;
    if (!entry || (entry.flags & 1) || entry.expanded > maximum ||
        entry.start + 30 > zip.byteLength || u32(entry.start) !== 0x04034b50) {
      throw new Error('A workbook part is missing, encrypted, or too large.');
    }
    const start = entry.start + 30 + u16(entry.start + 26) + u16(entry.start + 28);
    if (start + entry.compressed > zip.byteLength) throw new Error('Invalid workbook archive.');
    const bytes = new Uint8Array(buffer, start, entry.compressed);
    let source;
    if (entry.method === 0 && entry.compressed === entry.expanded) {
      source = decoder.decode(bytes);
    } else if (entry.method === 8) {
      const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const parts = [];
      let length = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > entry.expanded || length > maximum) {
          await reader.cancel();
          throw new Error('A workbook part exceeded its size limit.');
        }
        parts.push(decoder.decode(value, { stream: true }));
      }
      if (length !== entry.expanded) throw new Error('A workbook part is incomplete.');
      source = parts.join('') + decoder.decode();
    } else {
      throw new Error('Unsupported Excel compression.');
    }
    if (/<!DOCTYPE/i.test(source)) throw new Error('Unsupported workbook XML.');
    const document = new DOMParser().parseFromString(source, 'application/xml');
    if (document.getElementsByTagName('parsererror').length) throw new Error('Invalid workbook XML.');
    return document;
  }

  const tags = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const workbook = await xml('xl/workbook.xml');
  const relationships = await xml('xl/_rels/workbook.xml.rels');
  const sheetId = tags(workbook, 'sheet')[0]?.getAttributeNS(
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const sheetLink = tags(relationships, 'Relationship').find(item => item.getAttribute('Id') === sheetId);
  const target = sheetLink?.getAttribute('Target');
  const path = target?.startsWith('/') ? target.slice(1) : 'xl/' + target;
  if (!sheetId || !/^xl\/worksheets\/[\w.-]+\.xml$/.test(path)) throw new Error('The first sheet must contain the song table.');
  const sheet = await xml(path);
  const stringTable = await xml('xl/sharedStrings.xml', true);
  function text(node) {
    return tags(node, 't').filter(item => item.parentNode.localName !== 'rPh')
      .map(item => item.textContent).join('').replace(/_x([\da-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
  const shared = stringTable ? tags(stringTable, 'si').map(text) : [];
  const rows = [];
  let header;
  for (const [index, row] of tags(sheet, 'row').entries()) {
    const number = Number(row.getAttribute('r')) || index + 1;
    const cells = new Map();
    for (const cell of tags(row, 'c')) {
      const column = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
      if (!column) continue;
      const type = cell.getAttribute('t');
      const value = tags(cell, 'v')[0]?.textContent || '';
      const formula = tags(cell, 'f').length > 0;
      cells.set(column, { value: type === 's' ? shared[Number(value)] || '' :
        type === 'inlineStr' ? text(cell) : value, formula: formula || type === 'e' || type === 'b' });
    }
    if (!header) {
      if (number !== 1) throw new Error('Put the column headings in Excel row 1.');
      header = columns.map(title =>
        [...cells].find(([, cell]) => !cell.formula && cell.value.trim().toLowerCase() === title.toLowerCase())?.[0]);
      if (header.some(column => !column)) throw new Error(database ? 'Select a Guitar Songs catalog backup workbook.' : 'Use the headings Song Title, Original Key, and Chord Sheet.');
      continue;
    }
    const fields = header.map(column => cells.get(column) || { value: '' });
    if (fields.every(field => !field.value.trim() && !field.formula)) continue;
    if (rows.length === rowLimit) throw new Error('This workbook exceeds the ' + rowLimit + ' song limit.');
    const [title, key, sheet] = fields.map(field => field.value);
    rows.push({ number, title, key, sheet, problem: fields.some(field => field.formula),
      ...(database && { fields: fields.map((field, position) => position === 2 ? field.value : field.value.trim()) }) });
  }
  if (!rows.length) throw new Error('Add at least one song below the headings.');
  return rows;
}

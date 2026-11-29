'use strict';

const guitarMidi = [40, 45, 50, 55, 59, 64];
const guitarTuning = guitarMidi.map(note => note % 12);
const chordNotes = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const chordIntervals = {
  '': [0,4,7], m:[0,3,7], '5':[0,7], '6':[0,4,7,9], m6:[0,3,7,9],
  '7':[0,4,7,10], m7:[0,3,7,10], maj7:[0,4,7,11], dim:[0,3,6], dim7:[0,3,6,9],
  aug:[0,4,8], aug7:[0,4,8,10], sus2:[0,2,7], sus4:[0,5,7], '7sus4':[0,5,7,10],
  add9:[0,2,4,7], madd9:[0,2,3,7], '9':[0,2,4,7,10], m9:[0,2,3,7,10],
  maj9:[0,2,4,7,11], m7b5:[0,3,6,10], mMaj7:[0,3,7,11],
  '11':[0,2,4,5,7,10], m11:[0,2,3,5,7,10], maj13:[0,2,4,5,7,9,11],
  '13':[0,2,4,5,7,9,10], '7#5':[0,4,8,10], '7b5':[0,4,6,10],
  '7#9':[0,3,4,7,10], '7b9':[0,1,4,7,10]
};
const chordAliases = { maj:'', M:'', min:'m', minor:'m', '-':'m', M7:'maj7', M9:'maj9',
  min7:'m7', mM7:'mMaj7', sus:'sus4', '+':'aug', '°':'dim', '°7':'dim7', 'ø':'m7b5', 'ø7':'m7b5', '7+':'aug7' };
const chordCache = new Map();
const standardShapes = {
  C:[-1,3,2,0,1,0], D:[-1,-1,0,2,3,2], E:[0,2,2,1,0,0], G:[3,2,0,0,0,3],
  A:[-1,0,2,2,2,0], Am:[-1,0,2,2,1,0], Em:[0,2,2,0,0,0],
  'D/F#':[2,-1,0,2,3,2], Cadd9:[-1,3,2,0,3,3], Em7:[0,2,2,0,3,0]
};

function parseGuitarChord(name) {
  const match = name.match(/^([A-G])([#b♯♭]{0,2})(.*?)(?:\/([A-G])([#b♯♭]{0,2}))?$/);
  if (!match) return null;
  const [, root, accidental, rawQuality, bass, bassAccidental] = match;
  const pitch = (note, marks) => (chordNotes[note] + [...marks].reduce(
    (offset, mark) => offset + ('#♯'.includes(mark) ? 1 : -1), 0) + 12) % 12;
  const rootPitch = pitch(root, accidental);
  const quality = rawQuality.replace(/\s|\(|\)/g, '');
  const canonical = chordAliases[quality] ?? quality;
  const intervals = chordIntervals[canonical];
  if (!Array.isArray(intervals)) return null;
  return { root, rootPitch, rootName: root + accidental + rawQuality, canonical, intervals,
    bassPitch: bass ? pitch(bass, bassAccidental) : rootPitch };
}

const optionalVoicingIntervals = {
  '11':[4,7], m11:[7], maj13:[2,5,7], '13':[2,5,7], '7#9':[7], '7b9':[7]
};

function chordInversions(name) {
  const parsed = parseGuitarChord(name);
  if (!parsed) return [];
  const { root, rootName, rootPitch, canonical, intervals } = parsed;
  const letters = 'CDEFGAB';
  const offsets = { 1:1, 2:1, 3:2, 4:2, 5:3, 6:4, 7:4, 8:4, 9:5, 10:6, 11:6 };
  const names = intervals.map(interval => {
    if (interval === 0) return { name: rootName, label: rootName + ' · Root position' };
    const degree = interval === 9 && canonical === 'dim7' ? 6 :
      interval === 3 && canonical === '7#9' ? 1 : offsets[interval];
    const letter = letters[(letters.indexOf(root) + degree) % letters.length];
    const pitch = (rootPitch + interval) % 12;
    const accidental = (pitch - chordNotes[letter] + 18) % 12 - 6;
    const bass = letter + (accidental < 0 ? 'b'.repeat(-accidental) : '#'.repeat(accidental));
    return { name: rootName + '/' + bass, label: rootName + '/' + bass + ' · Bass ' + bass };
  });
  if (!names.some(option => option.name === name)) names.push({ name, label: name + ' · As written' });
  return names;
}

function guitarShape(name) {
  if (chordCache.has(name)) return chordCache.get(name);
  const known = standardShapes[name];
  if (Array.isArray(known)) return known;
  const parsed = parseGuitarChord(name);
  if (!parsed) return null;
  const { rootPitch, bassPitch, intervals, canonical } = parsed;
  const optional = optionalVoicingIntervals[canonical] || [];
  const required = new Set(intervals.filter(interval => !optional.includes(interval))
    .map(interval => (rootPitch + interval) % 12));
  required.add(bassPitch);
  // The major third and 11th clash in common dominant 11 and 13 guitar shapes.
  const omitted = ['11', '13', 'maj13'].includes(canonical) ? (canonical === '11' ? 4 : 5) : -1;
  const tones = new Set(intervals.filter(interval => interval !== omitted).map(interval => (rootPitch + interval) % 12));
  tones.add(bassPitch);
  let best = null;
  let bestScore = Infinity;
  const shape = [];
  for (let position = 1; position <= 12; position++) {
    const possibilities = guitarTuning.map(open => [-1, 0, position, position + 1, position + 2, position + 3]
      .filter(fret => fret < 0 || tones.has((open + fret) % 12)));
    function visit(index, sounding, handNotes, used) {
      if (index === 6) {
        if ([...required].some(note => !used.has(note)) || sounding < 3 && required.size > 2) return;
        const lowest = Math.min(...shape.map((fret, string) => fret < 0 ? Infinity : guitarMidi[string] + fret));
        if (lowest % 12 !== bassPitch) return;
        const first = shape.findIndex(fret => fret >= 0);
        const last = shape.findLastIndex(fret => fret >= 0);
        const gaps = shape.slice(first, last).filter(fret => fret < 0).length;
        const score = position * 1.6 + handNotes * .7 + gaps * 2 - sounding - used.size * 2;
        if (score < bestScore) {
          best = [...shape];
          bestScore = score;
        }
        return;
      }
      for (const fret of possibilities[index]) {
        const played = fret >= 0;
        const note = (guitarTuning[index] + fret) % 12;
        if (played && !sounding && note !== bassPitch) continue;
        if (handNotes + Number(fret > 0) > 4) continue;
        shape[index] = fret;
        const next = new Set(used);
        if (played) next.add(note);
        visit(index + 1, sounding + Number(played), handNotes + Number(fret > 0), next);
      }
    }
    visit(0, 0, 0, new Set());
  }
  if (chordCache.size >= 256) chordCache.clear();
  chordCache.set(name, best);
  return best;
}

function chordDiagram(name) {
  const block = element('figure', 'chord-diagram');
  block.append(element('figcaption', '', name));
  const shape = guitarShape(name);
  if (!shape) {
    block.append(element('p', 'muted', 'Diagram unavailable for this chord.'));
    return block;
  }
  const caption = 'Low E to high e: ' + shape.map(fret => fret < 0 ? 'X' : fret).join(', ');
  const fretStart = Math.max(...shape) <= 4 ? 1 : Math.min(...shape.filter(fret => fret > 0));
  const ns = 'http://www.w3.org/2000/svg';
  function draw(tag, attributes, value) {
    const node = document.createElementNS(ns, tag);
    for (const [key, setting] of Object.entries(attributes)) node.setAttribute(key, setting);
    if (value) node.textContent = value;
    return node;
  }
  const svg = draw('svg', { viewBox:'0 0 150 120', role:'img', 'aria-label':caption });
  for (let index = 0; index < 5; index++) {
    const y = 28 + index * 17;
    svg.append(draw('line', { x1:32, x2:122, y1:y, y2:y, 'stroke-width':index === 0 && fretStart === 1 ? 3 : 1 }));
  }
  shape.forEach((fret, index) => {
    const x = 32 + index * 18;
    svg.append(draw('line', { x1:x, x2:x, y1:28, y2:96 }));
    if (fret > 0) svg.append(draw('circle', { cx:x, cy:36.5 + (fret - fretStart) * 17, r:5.5 }));
    else svg.append(draw('text', { x, y:20 }, fret === 0 ? '○' : '×'));
    svg.append(draw('text', { x, y:112 }, ['E','A','D','G','B','e'][index]));
  });
  if (fretStart > 1) svg.append(draw('text', { x:15, y:40 }, String(fretStart)));
  block.append(svg);
  const parsed = parseGuitarChord(name);
  if (parsed && optionalVoicingIntervals[parsed.canonical]) {
    const sounded = new Set(shape.flatMap((fret, index) => fret < 0 ? [] : [(guitarTuning[index] + fret) % 12]));
    if (parsed.intervals.some(interval => !sounded.has((parsed.rootPitch + interval) % 12))) {
      block.append(element('p', 'muted voicing-note', 'Reduced guitar voicing'));
    }
  }
  return block;
}

function showChordDiagrams(names, title) {
  pauseScroll();
  document.getElementById('diagram-title').textContent = title;
  const grid = document.getElementById('diagram-grid');
  const controls = document.getElementById('diagram-inversions');
  controls.replaceChildren();
  grid.replaceChildren(...names.map(chordDiagram));
  const options = names.length === 1 && title === 'Guitar chord' ? chordInversions(names[0]) : [];
  if (options.length > 1) {
    const label = element('label', '', 'Chord inversion');
    const select = element('select');
    for (const choice of options) {
      const option = element('option', '', choice.label);
      option.value = choice.name;
      select.append(option);
    }
    select.value = names[0];
    select.onchange = () => grid.replaceChildren(chordDiagram(select.value));
    label.append(select);
    controls.append(label);
  }
  const dialog = document.getElementById('diagram-dialog');
  if (!dialog.open) dialog.showModal();
}

function renderChordReference(names) {
  const section = elements['song-chords'];
  section.hidden = !names.length;
  const list = elements['song-chord-buttons'];
  list.replaceChildren();
  for (const name of names.slice(0, 3)) list.append(chordDiagram(name));
  elements['all-chords'].onclick = () => showChordDiagrams(names, 'Chords in this song');
}

const chordFamilies = [
  ['Basic Triads & Power Chords', [
    ['Major', '', '1 – 3 – 5', 'Bright and resolved.', 'C'],
    ['Minor', 'm', '1 – ♭3 – 5', 'Moody and introspective.', 'A'],
    ['Power Chord / 5th', '5', '1 – 5 or 1 – 5 – 8', 'Punchy, with no major or minor third. Common in rock and metal.', 'E'],
    ['Suspended 2nd', 'sus2', '1 – 2 – 5', 'An open sound with a second in place of the third.', 'D'],
    ['Suspended 4th', 'sus4', '1 – 4 – 5', 'A suspended sound that often resolves to a major or minor chord.', 'A'],
    ['Diminished', 'dim', '1 – ♭3 – ♭5', 'Unstable color used in passing and leading chords.', 'B'],
    ['Augmented', 'aug', '1 – 3 – ♯5', 'A symmetrical triad with a dreamy or suspenseful sound.', 'C']
  ]],
  ['Seventh Chords', [
    ['Major 7th', 'maj7', '1 – 3 – 5 – 7', 'Smooth, lush, and often heard in jazz.', 'C'],
    ['Minor 7th', 'm7', '1 – ♭3 – 5 – ♭7', 'Mellow and soulful. Common in jazz, R&B, and neo-soul.', 'A'],
    ['Dominant 7th', '7', '1 – 3 – 5 – ♭7', 'Bluesy tension that often resolves to the tonic.', 'G'],
    ['Half-Diminished 7th', 'm7b5', '1 – ♭3 – ♭5 – ♭7', 'Dark color heard in minor progressions and jazz turnarounds.', 'B'],
    ['Diminished 7th', 'dim7', '1 – ♭3 – ♭5 – ♭♭7', 'Symmetrical tension useful for chromatic motion.', 'B'],
    ['Minor-Major 7th', 'mMaj7', '1 – ♭3 – 5 – 7', 'A minor triad with a major seventh and a cinematic quality.', 'A'],
    ['Dominant 7sus4', '7sus4', '1 – 4 – 5 – ♭7', 'Floating dominant tension with a fourth in place of the third.', 'G']
  ]],
  ['Extended Chords', [
    ['Add9', 'add9', '1 – 3 – 5 – 9', 'An airy major triad with a ninth and no seventh.', 'C'],
    ['Minor Add9', 'madd9', '1 – ♭3 – 5 – 9', 'A minor triad with a ninth and no seventh.', 'A'],
    ['Major 9th', 'maj9', '1 – 3 – 5 – 7 – 9', 'A warm major seventh chord with added color.', 'C'],
    ['Minor 9th', 'm9', '1 – ♭3 – 5 – ♭7 – 9', 'Smooth and expressive minor seventh color.', 'A'],
    ['Dominant 9th', '9', '1 – 3 – 5 – ♭7 – 9', 'A grooving dominant sound heard in funk and blues.', 'C'],
    ['Dominant 11th', '11', '1 – 3 – 5 – ♭7 – 9 – 11', 'Layered dominant sound. Guitar voicings often leave out the major third.', 'C'],
    ['Minor 11th', 'm11', '1 – ♭3 – 5 – ♭7 – 9 – 11', 'Floating, modal color heard in jazz and R&B.', 'A'],
    ['Major 13th', 'maj13', '1 – 3 – 5 – 7 – 9 – 11 – 13', 'Expansive major sound. Guitar voicings commonly omit the fifth or 11th.', 'C'],
    ['Dominant 13th', '13', '1 – 3 – 5 – ♭7 – 9 – 11 – 13', 'Full dominant color. Guitar voicings commonly omit the fifth or 11th.', 'C']
  ]],
  ['Sixth & Altered Chords', [
    ['Major 6th', '6', '1 – 3 – 5 – 6', 'Sweet vintage color heard in swing, country, and oldies.', 'C'],
    ['Minor 6th', 'm6', '1 – ♭3 – 5 – 6', 'Bittersweet minor color with a major sixth.', 'A'],
    ['Dominant 7 Sharp 5', '7#5', '1 – 3 – ♯5 – ♭7', 'An altered fifth that builds tension before a resolution.', 'C'],
    ['Dominant 7 Flat 5', '7b5', '1 – 3 – ♭5 – ♭7', 'A flattened fifth adds a darker dominant tension.', 'C'],
    ['Dominant 7 Sharp 9', '7#9', '1 – 3 – 5 – ♭7 – ♯9', 'The Hendrix chord pairs the major third with a sharp ninth.', 'E'],
    ['Dominant 7 Flat 9', '7b9', '1 – 3 – 5 – ♭7 – ♭9', 'A close, dissonant dominant tension common before a minor resolution.', 'C']
  ]]
];

function mountChordLibrary(panel) {
  const controls = element('div', 'account-form library-controls');
  const root = element('select');
  const label = element('label', '', 'Root note');
  const example = element('option', '', 'Example roots');
  example.value = '';
  root.append(example);
  for (const note of ['C','Db','D','Eb','E','F','F#','G','Ab','A','Bb','B']) {
    const option = element('option', '', note);
    option.value = note;
    root.append(option);
  }
  label.append(root);
  controls.append(label);
  const list = element('div');
  panel.append(controls, list);
  function render() {
    list.replaceChildren();
    for (const [family, chords] of chordFamilies) {
      const group = element('section', 'chord-family');
      group.append(element('h3', '', family));
      const grid = element('div', 'chord-library-grid');
      for (const [name, suffix, formula, description, base] of chords) {
        const chord = (root.value || base) + suffix;
        const card = element('article', 'chord-library-card');
        const select = element('button', 'chord-chip', chord);
        select.type = 'button';
        select.setAttribute('aria-label', 'Show ' + chord + ' diagram and inversions');
        select.onclick = () => showChordDiagrams([chord], 'Guitar chord');
        card.append(element('strong', '', name), element('span', 'chord-formula', formula),
          element('p', 'muted', description), select);
        grid.append(card);
      }
      group.append(grid);
      list.append(group);
    }
  }
  root.onchange = render;
  render();
}

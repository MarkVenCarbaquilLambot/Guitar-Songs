'use strict';

(() => {
  const page = elements['account-page'];
  const content = elements['account-content'];
  const message = elements['account-message'];
  const accountButton = elements['account-open'];
  const apiSetting = document.querySelector('meta[name="guitar-api"]').content.replace(/\/$/, '');
  const apiBase = apiSetting === 'same-origin' ? '' : apiSetting;
  const localAccounts = apiSetting ? null : createLocalAccounts();
  const sessionKey = 'guitar-songs.session:' + (apiSetting || 'local');
  const songAdd = elements['song-add-setlist'];
  const songPicker = elements['song-setlist-picker'];
  const songStatus = elements['song-setlist-status'];
  const guestDialog = elements['guest-setlist-dialog'];
  const guestStatus = elements['guest-setlist-status'];
  let session;
  try {
    const token = sessionStorage.getItem(sessionKey);
    if (token) session = { token };
  } catch {}
  let view = 0;

  function setIcon(control, symbol, icon, label) {
    symbol.setAttribute('href', '#icon-' + icon);
    control.setAttribute('aria-label', label);
    control.title = label;
  }

  function iconButton(icon, label, action) {
    const control = element('button', 'icon-button');
    control.type = 'button';
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const symbol = document.createElementNS(ns, 'use');
    svg.setAttribute('aria-hidden', 'true');
    svg.append(symbol);
    control.append(svg);
    setIcon(control, symbol, icon, label);
    if (action) control.onclick = () => perform(control, action);
    return { control, symbol };
  }

  function setSession(value) {
    session = value;
    try {
      if (value) sessionStorage.setItem(sessionKey, value.token);
      else sessionStorage.removeItem(sessionKey);
    } catch {}
    updateAccountIcon();
    if (typeof globalThis.refreshSongComments === 'function') globalThis.refreshSongComments();
  }

  function updateAccountIcon() {
    setIcon(accountButton, elements['account-icon'], session ? 'dashboard' : 'account',
      session ? 'Dashboard' : 'Log in');
    songAdd.hidden = false;
    songAdd.textContent = session?.user ? 'Add to set list' : 'Add to guest set list';
    elements['guest-setlists'].hidden = Boolean(session?.user);
    if (!session) {
      songPicker.hidden = true;
      songAdd.setAttribute('aria-expanded', 'false');
    }
  }

  async function request(path, values) {
    if (localAccounts) {
      try {
        const result = await localAccounts('/api/' + path, values ? 'POST' : 'GET', values || {},
          session?.token || '', 'device');
        return result.data;
      } catch (error) {
        if (error.status) throw error;
        throw new Error('Local account storage is unavailable in this browser.');
      }
    }
    const headers = {};
    if (session) headers.Authorization = 'Bearer ' + session.token;
    if (values) headers['Content-Type'] = 'application/json';
    let data;
    try {
      const response = await fetch(apiBase + '/api/' + path, {
        method: values ? 'POST' : 'GET',
        headers,
        body: values && JSON.stringify(values),
        signal: AbortSignal.timeout(15000)
      });
      data = await response.json();
      if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
    } catch (error) {
      if (error.status) throw error;
      throw new Error('The account server is unavailable. You can still use the songbook.');
    }
    return data;
  }

  function show(title) {
    view++;
    message.textContent = '';
    content.querySelector('dialog[open]')?.close();
    content.replaceChildren(element('h1', '', title));
  }
  function button(label, run, className = '') {
    const control = element('button', className, label);
    control.type = 'button';
    control.onclick = () => perform(control, run);
    return control;
  }
  async function perform(control, run) {
    const current = view;
    control.disabled = true;
    message.textContent = '';
    const modalStatus = content.querySelector('dialog[open] .widget-message');
    if (modalStatus) modalStatus.textContent = '';
    try { await run(); }
    catch (error) {
      if (current === view) {
        if (error.status === 401 && session) {
          setSession(undefined);
          if (!page.hidden) login();
        }
        const feedback = guestDialog.open ? guestStatus : content.querySelector('dialog[open] .widget-message') || message;
        feedback.textContent = error.message;
        feedback.scrollIntoView({ block: 'nearest' });
      }
    } finally { control.disabled = false; }
  }

  function form(parent, fields, action, submit) {
    const node = element('form', 'account-form');
    for (const [name, label, type, options = {}] of fields) {
      const wrapper = element('label', '', label);
      const field = element(type === 'textarea' ? 'textarea' : 'input');
      if (type !== 'textarea') field.type = type;
      field.name = name;
      field.required = options.required !== false;
      if (options.value) field.value = options.value;
      if (options.min) field.minLength = options.min;
      if (options.max) field.maxLength = options.max;
      if (options.autocomplete) field.autocomplete = options.autocomplete;
      if (type === 'password') {
        const controls = element('span', 'password-control');
        const description = label.toLowerCase();
        const { control: toggle, symbol } = iconButton('eye', 'Show ' + description);
        toggle.onclick = () => {
          const reveal = field.type === 'password';
          field.type = reveal ? 'text' : 'password';
          setIcon(toggle, symbol, reveal ? 'eye-off' : 'eye', (reveal ? 'Hide ' : 'Show ') + description);
        };
        controls.append(field, toggle);
        wrapper.append(controls);
      } else {
        wrapper.append(field);
      }
      node.append(wrapper);
    }
    const save = element('button', 'accent', action);
    save.type = 'submit';
    node.append(save);
    node.onsubmit = event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(node));
      perform(save, () => submit(values));
    };
    parent.append(node);
    return node;
  }

  const username = ['username', 'Username', 'text', { max: 32, autocomplete: 'username' }];
  const newPassword = ['password', 'New password (at least 15 characters)', 'password',
    { min: 15, max: 128, autocomplete: 'new-password' }];
  function login() {
    show('Log in');
    form(content, [username, ['password', 'Password', 'password', { max: 128, autocomplete: 'current-password' }]],
    'Log in', async values => {
      const current = view;
      const loginResult = await request('login', values);
      if (view !== current) return;
      setSession(loginResult);
      await dashboard();
    });
    const actions = element('div', 'account-tools');
    actions.append(button('Create account', register), button('Reset password', restore));
    const { control: upload } = iconButton('upload', 'Upload Excel song database for offline access');
    const workbook = element('input');
    workbook.type = 'file';
    workbook.accept = '.xlsx';
    workbook.hidden = true;
    bindWorkbookUpload(upload, workbook, message);
    actions.append(upload, workbook);
    content.append(actions);
  }
  function bindWorkbookUpload(control, input, feedback, publish = false) {
    control.onclick = () => input.click();
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      control.disabled = true;
      feedback.textContent = 'Reading workbook…';
      try {
        const rows = await readSongWorkbook(file, true);
        let imported;
        if (publish) {
          imported = await request('catalog-import', { rows });
          if (!localAccounts && imported.added) saveCatalog(JSON.stringify(imported.catalog));
        } else {
          imported = localAccounts ? await localAccounts.installCatalog(rows) : planCatalogImport(rows, catalog);
          if (!localAccounts && imported.added) saveOfflineSongs(imported.catalog.songs.slice(-imported.added));
        }
        feedback.textContent = imported.added + (publish ? ' songs added to the shared catalog. ' : ' songs added for offline use. ') +
          imported.skipped + ' already in the songbook.';
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        control.disabled = false;
        input.value = '';
      }
    };
  }

  async function guestLists(path, input) {
    const key = 'guitar-songs.guest-setlists';
    const data = { catalog, setLists: JSON.parse(localStorage.getItem(key) || '[]') };
    if (!input) return { lists: data.setLists, songs: catalog.songs };
    const list = globalThis.changeSetList(data, 'guest', input, () => crypto.randomUUID(),
      (status, message) => { throw Object.assign(new Error(message), { status }); });
    localStorage.setItem(key, JSON.stringify(data.setLists));
    return { list };
  }

  function displaySecret(title, instructions, value, nextLabel, next) {
    show(title);
    const code = element('code', 'account-secret', value);
    const tools = element('div', 'account-tools');
    const { control: copy } = iconButton('copy', 'Copy recovery code');
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(value);
        message.textContent = 'Recovery code copied.';
      } catch {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(code);
        selection.removeAllRanges();
        selection.addRange(range);
        let copied = false;
        try { copied = document.execCommand('copy'); } catch {}
        if (copied) selection.removeAllRanges();
        message.textContent = copied ? 'Recovery code copied.' : 'Recovery code selected. Copy it using your browser.';
      }
    };
    tools.append(code, copy);
    content.append(element('p', '', instructions), tools,
      element('p', 'muted', 'Save this code somewhere private before leaving this screen.'),
      button(nextLabel, next));
  }
  function register() {
    show('Create account');
    form(content, [username, newPassword, ['question', 'Security question (optional)', 'text', { required: false, max: 150 }],
      ['answer', 'Security answer (optional)', 'password', { required: false, max: 150, autocomplete: 'off' }]],
    'Create account', async values => {
      const { code } = await request('register', values);
      displaySecret('Account created', 'Use this one-time recovery code if you lose access to your account.', code, 'Log in', login);
    });
    content.append(button('Back to log in', login));
  }
  function restore() {
    show('Reset password');
    form(content, [username, ['code', 'Recovery code', 'password', { autocomplete: 'off' }],
      ['answer', 'Security answer (if set at registration)', 'password', { required: false, max: 150, autocomplete: 'off' }], newPassword],
      'Set new password', async values => {
        const { code } = await request('restore', values);
        displaySecret('Password updated', 'This new recovery code replaces the one you already used.', code, 'Log in', login);
      });
    content.append(button('Back to log in', login));
  }

  function normalized(value) {
    return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  }
  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
      }
      row = next;
    }
    return row[b.length];
  }
  function notationHelp() {
    const help = element('details', 'notation-help');
    const toggle = element('summary', '', '?');
    toggle.setAttribute('aria-label', 'Chord notation help');
    toggle.title = 'Chord notation help';
    const instructions = element('div', 'notation-instructions');
    instructions.append(
      element('p', '', 'Use [G] before a word for an inline chord.'),
      element('p', '', 'Use < > for a row of chords above the next lyric line. Keep spaces between chords to set their positions.'),
      element('pre', '', '<    G        Bm >\nthis is a lyrics'));
    help.append(toggle, instructions);
    return help;
  }

  function songEditor(parent, data, song = {}, published = false) {
    const admin = session.user.role === 'admin';
    const selection = { id: song.artistId || '' };
    const editor = form(parent, [
      ['artist', 'Artist', 'text', { value: song.artist, max: 100 }],
      ['title', 'Song title', 'text', { value: song.title, max: 120 }],
      ['key', 'Original key (e.g. G, Bb or Am)', 'text', { value: song.key, max: 3 }],
      ['sheet', 'Chord sheet', 'textarea', { value: song.sheet, max: 16000 }]
    ], published ? 'Publish changes' : 'Submit for review', async values => {
      values.artistId = selection.id;
      if (published) {
        values.songId = song.id;
        await request('publish', values);
      } else {
        values.id = song.id;
        await request('submissions', values);
      }
      await dashboard();
    });
    const artistField = editor.elements.namedItem('artist');
    const suggestions = element('div', 'account-tools');
    artistField.closest('label').after(suggestions);
    function showMatches() {
      selection.id = '';
      suggestions.replaceChildren();
      const entered = normalized(artistField.value);
      if (!entered) return;
      const matches = data.artists.filter(artist => {
        const name = normalized(artist.name);
        return name === entered || (entered.length >= 3 &&
          (name.includes(entered) || distance(name, entered) <= (entered.length > 5 ? 2 : 1)));
      }).slice(0, 5);
      if (!matches.length) return;
      suggestions.append(element('span', 'muted', 'Similar artists'));
      for (const artist of matches) {
        suggestions.append(button(artist.name, () => {
          artistField.value = artist.name;
          selection.id = artist.id;
          suggestions.replaceChildren(element('span', 'muted', 'Selected ' + artist.name));
        }));
      }
    }
    artistField.addEventListener('input', showMatches);
    if (song.artist && !selection.id) showMatches();
    const sheet = editor.elements.namedItem('sheet');
    const preview = element('div', 'sheet');
    const help = notationHelp();
    sheet.closest('label').after(help, preview);
    const redraw = () => preview.replaceChildren(makeChordSheet(sheet.value));
    sheet.addEventListener('input', redraw);
    redraw();
    if (admin && !published && !song.id) {
      editor.append(button('Publish directly', async () => {
        if (!editor.reportValidity()) return;
        const values = Object.fromEntries(new FormData(editor));
        await request('publish', { ...values, artistId: selection.id, direct: true });
        await dashboard();
      }));
    }
  }

  function bulkUpload(parent, artists) {
    const section = element('section', 'bulk-section');
    section.append(element('h2', '', 'Import songs from Excel'));
    const template = element('a', 'template-link', 'Download Excel template');
    template.href = 'song-import-template.xlsx';
    template.download = 'song-import-template.xlsx';
    section.append(template, notationHelp());
    const controls = element('form', 'account-form');
    const select = element('select');
    const artistLabel = element('label', '', 'Artist for this workbook');
    const first = element('option', '', 'Choose an artist');
    first.value = '';
    select.required = true;
    select.append(first);
    for (const artist of [...artists].sort((a, b) => songOrder.compare(a.name, b.name))) {
      const option = element('option', '', artist.name);
      option.value = artist.id;
      select.append(option);
    }
    const newArtist = element('option', '', 'Add a new artist');
    newArtist.value = '__new__';
    select.append(newArtist);
    artistLabel.append(select);
    const nameLabel = element('label', '', 'New artist name');
    const name = element('input');
    name.maxLength = 100;
    nameLabel.append(name);
    nameLabel.hidden = true;
    const file = element('input');
    file.type = 'file';
    file.accept = '.xlsx';
    file.required = true;
    const fileLabel = element('label', '', 'Excel workbook (.xlsx)');
    fileLabel.append(file);
    const previewButton = element('button', 'accent', 'Preview import');
    previewButton.type = 'submit';
    const result = element('div', 'bulk-results');
    const status = element('p', 'muted');
    status.setAttribute('role', 'status');
    controls.append(artistLabel, nameLabel, fileLabel, previewButton);
    section.append(controls, status, result);
    parent.append(section);
    function invalidate() {
      result.replaceChildren();
      status.textContent = '';
    }
    select.onchange = () => {
      nameLabel.hidden = select.value !== '__new__';
      name.required = !nameLabel.hidden;
      invalidate();
    };
    file.onchange = invalidate;
    name.oninput = invalidate;
    controls.onsubmit = event => {
      event.preventDefault();
      const choice = select.value;
      const artist = name.value;
      const workbook = file.files[0];
      return perform(previewButton, async () => {
        invalidate();
        const rows = await readSongWorkbook(workbook);
        const values = { rows, artistId: choice === '__new__' ? '' : choice, artist };
        const preview = await request('bulk-submissions', values);
        if (choice !== select.value || artist !== name.value || workbook !== file.files[0]) return;
        status.textContent = preview.prepared.length + ' ready · ' + preview.issues.length + ' skipped';
        for (const issue of preview.issues) result.append(element('p', 'muted', 'Row ' + issue.number + ' · ' + issue.message));
        for (const song of preview.prepared) {
          const detail = element('details', 'bulk-song');
          detail.append(element('summary', '', 'Row ' + song.number + ' · ' + song.title + ' · ' + song.key));
          detail.addEventListener('toggle', () => {
            if (detail.open && detail.children.length === 1) {
              const sheet = element('div', 'sheet');
              sheet.append(makeChordSheet(song.sheet));
              detail.append(sheet);
            }
          });
          result.append(detail);
        }
        if (preview.prepared.length) {
          result.append(button('Submit ' + preview.prepared.length + ' for review', async () => {
            const saved = await request('bulk-submissions', {
              ...values, rows: rows.filter(row => preview.prepared.some(song => song.number === row.number)), confirm: true
            });
            await dashboard();
            const feedback = content.querySelector('dialog[open] .widget-message') || message;
            feedback.textContent = saved.prepared.length + ' submitted for review' +
              (saved.issues.length ? '. ' + saved.issues.length + ' became duplicates or invalid and were skipped.' : '.');
          }, 'accent'));
        }
      });
    };
  }

  function widget(id, title, description, icon, openId) {
    const panel = element('dialog', 'app-dialog');
    panel.id = id;
    panel.setAttribute('aria-labelledby', id + '-title');
    const header = element('div', 'dialog-head');
    const heading = element('h2', '', title);
    heading.id = id + '-title';
    const close = element('button', '', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close ' + title);
    close.onclick = () => panel.close();
    header.append(heading, close);
    const feedback = element('p', 'widget-message');
    feedback.setAttribute('role', 'status');
    panel.append(header, feedback);
    const trigger = button('', () => {
      panel.showModal();
      panel.dispatchEvent(new Event('widget-open'));
    }, 'widget-card');
    trigger.setAttribute('aria-haspopup', 'dialog');
    const mark = element('span', 'widget-mark', icon);
    mark.setAttribute('aria-hidden', 'true');
    const text = element('span');
    text.append(element('strong', '', title), element('span', 'muted', description));
    trigger.append(mark, text);
    content.querySelector('.widgets').append(trigger);
    content.append(panel);
    if (id === openId) panel.showModal();
    return panel;
  }
  function row(parent, label) {
    const entry = element('div', 'account-row');
    entry.append(element('strong', '', label));
    parent.append(entry);
    return entry;
  }
  const setListName = ['name', 'Set list name', 'text', { max: 80 }];

  async function renderSetLists(parent, selectedId, query = '', api = request) {
    const { lists, songs } = await api('setlists');
    parent.replaceChildren();
    form(parent, [setListName], 'Create set list', async values => {
      const { list } = await api('setlists', { ...values, action: 'create' });
      await renderSetLists(parent, list.id, '', api);
    });
    if (!lists.length) {
      parent.append(element('p', 'muted', 'You have no set lists yet.'));
      return;
    }
    const selector = element('select');
    const label = element('label', '', 'Choose a set list');
    label.append(selector);
    const selectorBody = element('div', 'account-form');
    selectorBody.append(label);
    parent.append(selectorBody);
    for (const list of lists) {
      const option = element('option', '', list.name);
      option.value = list.id;
      selector.append(option);
    }
    if (lists.some(list => list.id === selectedId)) selector.value = selectedId;
    const editor = element('div');
    parent.append(editor);

    function editList(searchText = '') {
      editor.replaceChildren();
      const list = lists.find(item => item.id === selector.value);
      if (!list) return;
      async function change(action, options = {}) {
        await api('setlists', { action, id: list.id, ...options });
        await renderSetLists(parent, list.id, search.value, api);
      }
      form(editor, [['name', 'Rename set list', 'text', { max: 80, value: list.name }]],
        'Save name', values => change('rename', values));
      const removeList = button('Delete set list', () => {
        if (window.confirm('Delete the set list “' + list.name + '”?')) return change('delete');
      });
      editor.append(removeList, element('h2', '', 'Set order'));
      if (!list.songIds.length) editor.append(element('p', 'muted', 'This set list is empty.'));
      list.songIds.forEach((id, index) => {
        const song = songs.find(entry => entry.id === id);
        const entry = row(editor, (index + 1) + '. ' + (song ? song.title + ' · ' + song.artist : 'Unavailable song'));
        if (song) entry.append(button('Open', () => {
          view++;
          parent.closest('dialog')?.close();
          page.hidden = true;
          openSong(song);
        }));
        const up = button('↑', () => change('move', { songId: id, direction: -1 }));
        const down = button('↓', () => change('move', { songId: id, direction: 1 }));
        up.setAttribute('aria-label', 'Move ' + (song?.title || 'song') + ' up');
        down.setAttribute('aria-label', 'Move ' + (song?.title || 'song') + ' down');
        up.disabled = index === 0;
        down.disabled = index === list.songIds.length - 1;
        entry.append(up, down, button('Remove', () => change('remove', { songId: id })));
      });
      const search = element('input');
      search.type = 'search';
      search.placeholder = 'Search by song title or artist';
      search.value = searchText;
      const searchLabel = element('label', '', 'Find a song to add');
      searchLabel.append(search);
      const searchBody = element('div', 'account-form');
      searchBody.append(searchLabel);
      const matches = element('div');
      editor.append(searchBody, matches);
      function showMatches() {
        matches.replaceChildren();
        const term = normalizeSearch(search.value);
        if (!term) return;
        const found = songs.filter(song => !list.songIds.includes(song.id) &&
          (normalizeSearch(song.title).includes(term) || normalizeSearch(song.artist).includes(term)))
          .sort((left, right) => songOrder.compare(left.title, right.title));
        if (!found.length) matches.append(element('p', 'muted', 'No available songs match.'));
        for (const song of found) {
          row(matches, song.title + ' · ' + song.artist)
            .append(button('Add', () => change('add', { songId: song.id })));
        }
      }
      search.addEventListener('input', showMatches);
      showMatches();
    }
    selector.onchange = () => editList();
    editList(query);
  }

  async function showSongPicker() {
    if (!songPicker.hidden) {
      songPicker.hidden = true;
      songAdd.setAttribute('aria-expanded', 'false');
      return;
    }
    const songId = currentSong.id;
    const api = session?.user ? request : guestLists;
    const { lists } = await api('setlists');
    if (songId !== currentSong.id || elements.song.hidden) return;
    songPicker.replaceChildren();
    songStatus.hidden = true;
    songPicker.hidden = false;
    songAdd.setAttribute('aria-expanded', 'true');
    const requestAdd = async values => {
      try {
        const { list } = await api('setlists', { ...values, songId });
        if (songId !== currentSong.id || elements.song.hidden) return;
        songPicker.hidden = true;
        songAdd.setAttribute('aria-expanded', 'false');
        songStatus.textContent = 'Added to ' + list.name + '.';
      } catch (error) {
        if (error.status === 401) setSession(undefined);
        songStatus.textContent = error.message;
      }
      songStatus.hidden = false;
    };
    for (const list of lists) {
      const added = list.songIds.includes(songId);
      const choice = button(list.name + (added ? ' · Added' : ''),
        () => requestAdd({ action: 'add', id: list.id }));
      choice.disabled = added;
      songPicker.append(choice);
    }
    form(songPicker, [setListName], 'Create set list and add song',
      values => requestAdd({ ...values, action: 'create' }));
  }

  function deleteButton(label, prompt, path, id) {
    return button(label, async () => {
      if (!window.confirm(prompt)) return;
      await request(path, { id });
      await dashboard();
      const feedback = content.querySelector('dialog[open] .widget-message');
      if (feedback) feedback.textContent = 'Deleted.';
    }, 'danger-button');
  }

  async function dashboard() {
    const current = view;
    const data = await request('dashboard');
    if (view !== current || !session) return;
    const admin = session.user.role === 'admin';
    const openId = content.querySelector('dialog[open]')?.id;
    show('Dashboard');
    const tools = element('div', 'account-tools');
    tools.append(element('span', '', session.user.username + (admin ? ' · SuperAdmin' : '')),
      button('Log out', async () => {
        try { await request('logout', {}); }
        finally {
          setSession(undefined);
          if (!page.hidden) login();
        }
      }));
    content.append(tools, element('div', 'widgets'));
    const songs = widget('songs-widget', 'Song and Chord Management', 'Edit chord sheets and track submissions', '♫', openId);
    const editor = element('div');
    songEditor(editor, data);
    songs.append(editor);
    bulkUpload(songs, data.artists);
    songs.append(element('h2', '', 'Submissions'));
    if (!data.submissions.length) songs.append(element('p', 'muted', 'No submissions yet.'));
    for (const song of data.submissions) {
      const entry = row(songs, song.title + ' · ' + song.artist + ' · ' + song.state);
      const metadata = element('span', 'submission-meta muted',
        'Submitted by ' + (song.submittedBy || 'Unknown user') + ' · ' +
        (song.submittedAt ? new Date(song.submittedAt).toLocaleString() : 'Date unavailable'));
      entry.querySelector('strong').append(metadata);
      if (song.state === 'published') continue;
      entry.append(deleteButton('Delete submission', 'Delete the submission “' + song.title + '”?',
        'delete-submission', song.id));
      entry.append(button('Edit', () => {
        editor.replaceChildren();
        songEditor(editor, data, song);
        editor.scrollIntoView({ block: 'start' });
      }));
      if (admin && song.state === 'pending') {
        entry.append(button('Approve and publish', async () => {
          await request('publish', { id: song.id });
          await dashboard();
        }), button('Return for editing', async () => {
          await request('reject', { id: song.id });
          await dashboard();
        }));
      }
    }
    const setLists = widget('setlists-widget', 'Set List Management', 'Build and arrange your sets', '≡', openId);
    const setListBody = element('div');
    setLists.append(setListBody);
    const chordLibrary = widget('chord-library-widget', 'Guitar Chords Diagrams', 'Browse chord families and inversions', '♫', openId);
    mountChordLibrary(chordLibrary);
    const chats = widget('chats-widget', 'Chat Friends', 'Connect with friends or start a group', '☏', openId);
    community.mountChat(chats);
    await renderSetLists(setListBody);
    if (!admin || view !== current + 1) return;
    songs.append(element('h2', '', 'Published songs'));
    for (const song of data.published) {
      const entry = row(songs, song.title + ' · ' + song.artist);
      entry.append(button('Edit published song', () => {
        editor.replaceChildren();
        songEditor(editor, data, song, true);
        editor.scrollIntoView({ block: 'start' });
      }), deleteButton('Delete song', 'Delete “' + song.title + '” from the songbook and all set lists?',
        'delete-song', song.id));
    }
    const backup = widget('backup-widget', 'Song Database Backup', 'Download the online or local catalog for offline use', '↓', openId);
    backup.append(element('p', 'muted', 'The workbook contains published songs and their chord sheets.'));
    backup.append(button('Download Excel song database', async () => {
      const snapshot = await request('catalog-export');
      downloadBlob(makeCatalogWorkbook(snapshot.songs), 'guitar-songs-catalog.xlsx');
    }, 'accent'));
    const catalogUpload = element('button', '', 'Upload Excel song database');
    catalogUpload.type = 'button';
    const catalogFile = element('input');
    catalogFile.type = 'file';
    catalogFile.hidden = true;
    catalogFile.accept = '.xlsx';
    backup.append(catalogUpload, catalogFile);
    bindWorkbookUpload(catalogUpload, catalogFile, backup.querySelector('.widget-message'), true);
    const users = widget('users-widget', 'User Management', 'Find and manage user accounts', '♙', openId);
    const search = element('input');
    search.type = 'search';
    search.placeholder = 'Search by username';
    search.setAttribute('aria-label', 'Search users by username');
    const userResults = element('div');
    users.append(search, userResults);
    function filterUsers() {
      const term = normalizeSearch(search.value);
      let count = 0;
      for (const entry of userResults.querySelectorAll('.account-row')) {
        entry.hidden = !normalizeSearch(entry.dataset.username).includes(term);
        if (!entry.hidden) count++;
      }
      emptyUsers.hidden = count > 0;
    }
    search.addEventListener('input', filterUsers);
    const emptyUsers = element('p', 'muted', 'No matching users.');
    userResults.append(emptyUsers);
    const presenceIndicators = new Map();
    for (const user of data.users) {
      const entry = row(userResults, user.username);
      const presence = element('span', 'presence ' + (user.active ? 'presence-active' : ''),
        user.active ? 'Active' : 'Inactive');
      presence.title = 'Based on activity in the last five minutes';
      presenceIndicators.set(user.id, presence);
      entry.querySelector('strong').after(presence);
      entry.dataset.username = user.username;
      const label = element('label', 'checkbox-label', 'Is locked?');
      const box = element('input');
      box.type = 'checkbox';
      box.checked = user.locked;
      label.prepend(box);
      entry.append(label, button('Save', async () => {
        await request('lock', { id: user.id, locked: box.checked });
        await dashboard();
      }), deleteButton('Delete user', 'Delete “' + user.username +
        '”, their submissions, and the published songs attributed to them? This is permanent.', 'delete-user', user.id));
    }
    filterUsers();
    let presenceTimer;
    const refreshPresence = async () => {
      try {
        const { active } = await request('presence');
        for (const [id, indicator] of presenceIndicators) {
          const present = active.includes(id);
          indicator.textContent = present ? 'Active' : 'Inactive';
          indicator.classList.toggle('presence-active', present);
        }
      } catch {}
    };
    const watchPresence = () => {
      clearInterval(presenceTimer);
      refreshPresence();
      presenceTimer = setInterval(refreshPresence, 30000);
    };
    users.addEventListener('widget-open', watchPresence);
    users.addEventListener('close', () => clearInterval(presenceTimer));
    if (users.open) watchPresence();
  }
  bindWorkbookUpload(elements['songbook-upload'], elements['manual-songbook-file'], elements.status);
  elements['guest-setlists'].onclick = async () => {
    guestStatus.textContent = '';
    guestDialog.showModal();
    try { await renderSetLists(elements['guest-setlist-editor'], undefined, '', guestLists); }
    catch (error) { guestStatus.textContent = error.message; }
  };
  const community = createCommunityUI({
    request, form, button, row, iconButton, signedIn: () => Boolean(session?.user)
  });
  globalThis.refreshSongComments = community.refreshSongComments;
  setInterval(() => {
    if (session?.user && !document.hidden) request('session').catch(error => {
      if (error.status === 401) setSession(undefined);
    });
  }, 120000);
  updateAccountIcon();
  const restoreSession = session ? request('session').then(({ user }) => {
    setSession({ token: session.token, user });
  }).catch(error => {
    if (error.status === 401) setSession(undefined);
  }) : Promise.resolve();
  songAdd.onclick = async () => {
    songAdd.disabled = true;
    try { await showSongPicker(); }
    catch (error) {
      if (error.status === 401) setSession(undefined);
      songStatus.textContent = error.message;
      songStatus.hidden = false;
    } finally { songAdd.disabled = false; }
  };
  accountButton.onclick = () => perform(accountButton, async () => {
    await restoreSession;
    pauseScroll();
    elements.song.hidden = true;
    elements.library.hidden = true;
    page.hidden = false;
    window.scrollTo(0, 0);
    if (session) {
      if (!session.user) {
        const { user } = await request('session');
        setSession({ token: session.token, user });
      }
      await dashboard();
    }
    else login();
  });
  elements['account-back'].onclick = () => {
    view++;
    page.hidden = true;
    elements.library.hidden = false;
    elements.search.focus();
  };
})();

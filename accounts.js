'use strict';

(() => {
  const page = elements['account-page'];
  const content = elements['account-content'];
  const message = elements['account-message'];
  const accountButton = elements['account-open'];
  const theme = elements.theme;
  const root = document.documentElement;
  const apiBase = document.querySelector('meta[name="guitar-api"]').content.replace(/\/$/, '');
  let session;
  let view = 0;

  function setTheme(value) {
    root.dataset.theme = value;
    theme.textContent = value === 'light' ? 'Dark mode' : 'Light mode';
    try { localStorage.setItem('guitar-songs.theme', value); } catch {}
  }
  try {
    setTheme(localStorage.getItem('guitar-songs.theme') === 'light' ? 'light' : 'dark');
  } catch {
    setTheme('dark');
  }
  theme.onclick = () => setTheme(root.dataset.theme === 'light' ? 'dark' : 'light');

  async function request(path, values) {
    if (!apiBase && (location.protocol === 'file:' || window.AppInventor)) {
      throw new Error('Connect to the Guitar Songs account server to continue.');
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
    try { await run(); }
    catch (error) {
      if (current === view) {
        if (error.status === 401 && session) {
          session = undefined;
          accountButton.textContent = 'Log in';
          login();
        }
        message.textContent = error.message;
        message.scrollIntoView({ block: 'nearest' });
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
        const toggle = element('button', '', 'Show');
        toggle.type = 'button';
        toggle.setAttribute('aria-label', 'Show ' + label.toLowerCase());
        toggle.onclick = () => {
          const hidden = field.type === 'password';
          field.type = hidden ? 'text' : 'password';
          toggle.textContent = hidden ? 'Hide' : 'Show';
          toggle.setAttribute('aria-label', toggle.textContent + ' ' + label.toLowerCase());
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
      session = loginResult;
      accountButton.textContent = 'Dashboard';
      await dashboard();
    });
    const actions = element('div', 'account-tools');
    const createAccount = button('Create account', register);
    createAccount.disabled = true;
    const registration = element('p', 'muted', 'Checking registration availability…');
    actions.append(createAccount, button('Request recovery', recover), button('Reset password', restore));
    content.append(actions, registration);
    request('registration-status').then(({ enabled }) => {
      createAccount.disabled = !enabled;
      registration.textContent = enabled ? '' : 'Registration opens after SuperAdmin connects GitHub.';
      registration.hidden = enabled;
    }).catch(() => {
      registration.textContent = 'Registration requires a connection to the account server.';
    });
  }
  function displaySecret(title, instructions, value, nextLabel, next) {
    show(title);
    content.append(element('p', '', instructions), element('code', 'account-secret', value),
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
  function recover() {
    show('Request account recovery');
    form(content, [username, ['code', 'Recovery code', 'password', { autocomplete: 'off' }],
      ['answer', 'Security answer (if set at registration)', 'password', { required: false, max: 150, autocomplete: 'off' }]],
    'Request recovery', async values => {
      const { receipt } = await request('recover', values);
      displaySecret('Recovery request received',
        'If your details are valid, the SuperAdmin can review the request. Keep this receipt to reset your password after approval.',
        receipt, 'Back to log in', login);
    });
    content.append(button('Back to log in', login));
  }
  function restore() {
    show('Reset password');
    form(content, [username, ['receipt', 'Recovery receipt', 'password', { autocomplete: 'off' }], newPassword],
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
    const help = element('p', 'muted', 'Use [G] before a word, [D/F#] on a line by itself, or place [Em7] after the lyrics.');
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

  function widget(title) {
    const panel = element('details', 'account-widget');
    panel.open = title === 'Song and Chord Management';
    panel.append(element('summary', '', title));
    content.append(panel);
    return panel;
  }
  function row(parent, label) {
    const entry = element('div', 'account-row');
    entry.append(element('strong', '', label));
    parent.append(entry);
    return entry;
  }
  function githubSettings(github, wasOpen) {
    const panel = widget('General Settings');
    panel.id = 'settings-widget';
    panel.open = Boolean(wasOpen);
    const status = github
      ? 'GitHub connected to ' + github.repository + ' (' + github.branch + '). Verified ' +
        new Date(github.checkedAt).toLocaleString() + '.'
      : 'GitHub is disconnected. Registration is closed.';
    panel.append(element('p', '', status));
    form(panel, [
      ['repository', 'Public GitHub repository (owner/repository)', 'text', { max: 140, value: github?.repository }],
      ['branch', 'Branch', 'text', { max: 100, value: github?.branch || 'main' }]
    ], github ? 'Verify GitHub again' : 'Connect and verify GitHub', async values => {
      await request('github', values);
      await dashboard();
      message.textContent = 'GitHub verified. Registration is open.';
    });
    if (github) {
      panel.append(button('Disconnect GitHub', async () => {
        await request('github', { disconnect: true });
        await dashboard();
        message.textContent = 'GitHub disconnected. Registration is closed.';
      }));
    }
  }

  async function dashboard() {
    const current = view;
    const data = await request('dashboard');
    if (view !== current || !session) return;
    const admin = session.user.role === 'admin';
    const settingsWasOpen = content.querySelector('#settings-widget')?.open;
    const usersWasOpen = content.querySelector('#users-widget')?.open;
    show('Dashboard');
    const tools = element('div', 'account-tools');
    tools.append(element('span', '', session.user.username + (admin ? ' · SuperAdmin' : '')),
      button('Log out', async () => {
        try { await request('logout', {}); }
        finally {
          session = undefined;
          accountButton.textContent = 'Log in';
          login();
        }
      }));
    content.append(tools);
    if (admin) githubSettings(data.github, settingsWasOpen);
    const songs = widget('Song and Chord Management');
    const editor = element('div');
    songEditor(editor, data);
    songs.append(editor, element('h2', '', 'Submissions'));
    if (!data.submissions.length) songs.append(element('p', 'muted', 'No submissions yet.'));
    for (const song of data.submissions) {
      const entry = row(songs, song.title + ' · ' + song.artist + ' · ' + song.state);
      if (song.state === 'published') continue;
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
    if (!admin) return;
    songs.append(element('h2', '', 'Published songs'));
    for (const song of data.published) {
      row(songs, song.title + ' · ' + song.artist).append(button('Edit published song', () => {
        editor.replaceChildren();
        songEditor(editor, data, song, true);
        editor.scrollIntoView({ block: 'start' });
      }));
    }
    const users = widget('User Management');
    users.id = 'users-widget';
    users.open = Boolean(usersWasOpen);
    if (!data.users.length) users.append(element('p', 'muted', 'No registered users yet.'));
    for (const user of data.users) {
      const entry = row(users, user.username);
      const label = element('label', 'checkbox-label', 'Is locked?');
      const box = element('input');
      box.type = 'checkbox';
      box.checked = user.locked;
      label.prepend(box);
      entry.append(label, button('Save', async () => {
        await request('lock', { id: user.id, locked: box.checked });
        await dashboard();
      }));
      for (const recovery of data.requests.filter(item => item.userId === user.id)) {
        entry.append(recovery.state === 'pending' ? button('Approve recovery', async () => {
          await request('approve-recovery', { id: recovery.id });
          await dashboard();
        }) : element('span', 'muted', 'Reset approved'));
      }
    }
  }
  accountButton.onclick = () => perform(accountButton, async () => {
    pauseScroll();
    elements.song.hidden = true;
    elements.library.hidden = true;
    page.hidden = false;
    window.scrollTo(0, 0);
    if (session) await dashboard();
    else login();
  });
  elements['account-back'].onclick = () => {
    view++;
    page.hidden = true;
    elements.library.hidden = false;
    elements.search.focus();
  };
})();

'use strict';

globalThis.changeSetList = function changeSetList(data, owner, input, secret, fail) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const song = data.catalog.songs.find(item => item.id === input.songId);
  let list = data.setLists.find(item => item.id === input.id && item.owner === owner);
  if (input.action === 'create') {
    if (!name || name.length > 80) fail(400, 'Enter a set list name up to 80 characters.');
    if (input.songId && !song) fail(404, 'That song is unavailable.');
    list = { id: secret(), owner, name, songIds: song ? [song.id] : [] };
    data.setLists.push(list);
  } else {
    if (!list) fail(404, 'Set list not found.');
    const position = list.songIds.indexOf(input.songId);
    switch (input.action) {
      case 'rename':
        if (!name || name.length > 80) fail(400, 'Enter a set list name up to 80 characters.');
        list.name = name;
        break;
      case 'delete':
        data.setLists = data.setLists.filter(item => item.id !== list.id);
        break;
      case 'add':
        if (!song) fail(404, 'That song is unavailable.');
        if (position < 0) list.songIds.push(song.id);
        break;
      case 'remove':
        if (position >= 0) list.songIds.splice(position, 1);
        break;
      case 'move': {
        const direction = input.direction;
        if (direction !== -1 && direction !== 1) fail(400, 'Invalid move direction.');
        const target = position + direction;
        if (position >= 0 && target >= 0 && target < list.songIds.length) {
          [list.songIds[position], list.songIds[target]] = [list.songIds[target], list.songIds[position]];
        }
        break;
      }
      default:
        fail(400, 'Invalid set list action.');
    }
  }
  return list;
};

globalThis.createAccountService = function createAccountService(dependencies) {
  const { read, save, secret, digest, passwordHash, passMatches, equal } = dependencies;
  const now = () => Date.now();
  const attempts = new Map();
  let dummyPasswordValue;
  let pending = Promise.resolve();
  const artistKey = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const userKey = value => value.toLowerCase();
  function validPassword(value) {
    return typeof value === 'string' && value.length >= 15 && value.length <= 128;
  }
  function validUsername(value) {
    return typeof value === 'string' && /^[a-zA-Z0-9_.-]{3,32}$/.test(value);
  }

  function fail(status, message) {
    throw Object.assign(new Error(message), { status });
  }
  function throttle(ip, action, username = '') {
    const bucket = Math.floor(now() / 600000);
    for (const [key, entry] of attempts) if (entry.bucket !== bucket) attempts.delete(key);
    for (const [key, limit] of [[action + ':ip:' + ip, 30], [action + ':user:' + username, 8]]) {
      if (!username && key.endsWith(':user:')) continue;
      const count = (attempts.get(key)?.count ?? 0) + 1;
      attempts.set(key, { bucket, count });
      if (count > limit) fail(429, 'Too many attempts. Try again later.');
    }
  }
  function revoke(data, userId) {
    data.sessions = data.sessions.filter(session => session.userId !== userId);
  }
  function audit(data, actor, action, target) {
    data.audit.push({ at: new Date().toISOString(), actor: actor.id, action, target });
  }
  const publicUser = ({ id, username, role, locked }) => ({ id, username, role, locked });

  const publicSong = ({ uploadedById, sourceSubmissionId, ...song }) => song;

  function matchingPublishedSubmissions(data, song) {
    return data.submissions.filter(item => {
      if (item.state !== 'published' || artistKey(item.artist) !== artistKey(song.artist) ||
          artistKey(item.title) !== artistKey(song.title)) return false;
      const owner = item.submittedBy || data.users.find(user => user.id === item.owner)?.username;
      return !song.uploadedBy || (owner && userKey(owner) === userKey(song.uploadedBy));
    });
  }

  function removeCatalogSongs(data, ids) {
    if (!ids.size) return;
    if (data.comments) data.comments = data.comments.filter(comment => !ids.has(comment.songId));
    data.catalog.songs = data.catalog.songs.filter(song => !ids.has(song.id));
    data.catalog.version++;
    for (const list of data.setLists) list.songIds = list.songIds.filter(id => !ids.has(id));
  }

  function artists(data) {
    return [...new Map(data.catalog.songs.map(song => [song.artistId, { id: song.artistId, name: song.artist }])).values()];
  }
  function validateSong(input, existingArtists) {
    const raw = typeof input.artist === 'string' ? input.artist.trim() : '';
    const selected = existingArtists.find(artist => artist.id === input.artistId);
    const name = selected?.name || raw;
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const key = typeof input.key === 'string' ? input.key.trim() : '';
    const sheet = typeof input.sheet === 'string' ? input.sheet.replace(/\r\n/g, '\n') : '';
    if (input.artistId && !selected) fail(400, 'Select an existing artist.');
    if (!name || name.length > 100 || !artistKey(name) || !title || title.length > 120 ||
        !/^[A-G][#b]?m?$/.test(key) || !sheet.trim() || sheet.length > 16000) {
      fail(400, 'Enter a valid artist, title, key and chord sheet.');
    }
    const match = selected || existingArtists.find(artist => artistKey(artist.name) === artistKey(name));
    return { title, key, sheet, artist: match?.name || name, artistId: match?.id || '' };
  }

  async function handle(path, method, input, authorization, client) {
    const data = read();
    data.sessions ??= [];
    data.setLists ??= [];
    const dummyPassword = await (dummyPasswordValue ??= passwordHash(secret()));
    const username = validUsername(input.username) ? userKey(input.username) : '';
    const account = data.users.find(user => userKey(user.username) === username);

    if (path === '/api/register' && method === 'POST') {
      throttle(client, 'register');
      if (!username || !validPassword(input.password)) fail(400, 'Use a 3–32 character username and a 15–128 character password.');
      if (account) fail(409, 'That username is unavailable.');
      const question = typeof input.question === 'string' ? input.question.trim() : '';
      const answer = typeof input.answer === 'string' ? input.answer.trim() : '';
      if (question.length > 150 || answer.length > 150 || Boolean(question) !== Boolean(answer)) {
        fail(400, 'Provide both a security question and answer, or leave both blank.');
      }
      const code = secret();
      data.users.push({ id: secret(), username: input.username, password: await passwordHash(input.password), role: 'user',
        locked: false, question, answer: answer ? await passwordHash(answer) : '', recovery: await digest(code) });
      save(data);
      return { status: 201, data: { code } };
    }
    if (path === '/api/login' && method === 'POST') {
      throttle(client, 'login', username);
      if (typeof input.password !== 'string' || input.password.length > 128 ||
          !(await passMatches(input.password, account?.password || dummyPassword)) || !account || account.locked) {
        fail(401, 'Sign-in failed. Check your credentials or use account recovery.');
      }
      data.sessions = data.sessions.filter(session => session.expires > now());
      const token = secret();
      data.sessions.push({ token: await digest(token), userId: account.id, lastSeen: now(), expires: now() + 8 * 3600000 });
      save(data);
      return { status: 200, data: { token, user: publicUser(account) } };
    }
    if (path === '/api/restore' && method === 'POST') {
      throttle(client, 'restore', username);
      const answer = typeof input.answer === 'string' ? input.answer.trim().slice(0, 151) : '';
      const answerMatches = await passMatches(answer, account?.answer || dummyPassword);
      const proof = typeof input.code === 'string' ? await digest(input.code.trim()) : await digest('');
      const hasCode = equal(proof, account?.recovery || await digest(dummyPassword));
      const approved = data.requests.find(item => item.userId === account?.id && item.receipt === proof &&
        item.state === 'approved' && item.expires > now());
      if (account?.role !== 'user' || account.locked ||
          (!approved && (!hasCode || (account.answer && (!answerMatches || answer.length > 150))))) {
        fail(400, 'Recovery is unavailable. Check your code and security answer or contact the SuperAdmin.');
      }
      if (!validPassword(input.password)) fail(400, 'Use a 15–128 character password.');
      const code = secret();
      account.password = await passwordHash(input.password);
      account.recovery = await digest(code);
      data.requests = data.requests.filter(item => item.userId !== account.id);
      revoke(data, account.id);
      save(data);
      return { status: 200, data: { code } };
    }

    const token = await digest(authorization);
    const session = data.sessions.find(entry => entry.token === token);
    const user = session && session.expires > now() && data.users.find(item => item.id === session.userId && !item.locked);
    const context = { data, user, secret, save, fail };
    if (typeof globalThis.handleCommunity === 'function' && path === '/api/comments') {
      const result = globalThis.handleCommunity(path, method, input, context);
      if (result) return result;
    }
    if (!user) fail(401, 'Sign in again to continue.');
    const admin = user.role === 'admin';

    if (!session.lastSeen || now() - session.lastSeen > 60000) {
      session.lastSeen = now();
      save(data);
    }
    if (typeof globalThis.handleCommunity === 'function') {
      const result = globalThis.handleCommunity(path, method, input, context);
      if (result) return result;
    }
    if (path === '/api/presence' && method === 'GET') {
      if (!admin) fail(403, 'SuperAdmin access required.');
      return { status: 200, data: { active: [...new Set(data.sessions
        .filter(entry => entry.expires > now() && now() - (entry.lastSeen || 0) < 5 * 60000)
        .map(entry => entry.userId))] } };
    }
    if (path === '/api/catalog-export' && method === 'GET') {
      if (!admin) fail(403, 'SuperAdmin access required.');
      return { status: 200, data: { ...data.catalog, songs: data.catalog.songs.map(publicSong) } };
    }
    if (path === '/api/catalog-import' && method === 'POST') {
      if (!admin) fail(403, 'SuperAdmin access required.');
      if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > 20000) fail(400, 'Select a valid catalog workbook.');
      let imported;
      try {
        imported = globalThis.planCatalogImport(input.rows, data.catalog, secret);
      } catch (error) {
        fail(400, error.message);
      }
      if (imported.added) {
        data.catalog = { ...imported.catalog, version: data.catalog.version + 1 };
        audit(data, user, 'import catalog', imported.added);
        save(data);
      }
      return { status: 200, data: { added: imported.added, skipped: imported.skipped,
        catalog: { ...data.catalog, songs: data.catalog.songs.map(publicSong) } } };
    }
    if (path === '/api/session' && method === 'GET') {
      return { status: 200, data: { user: publicUser(user) } };
    }
    if (path === '/api/setlists' && method === 'GET') {
      return { status: 200, data: {
        lists: data.setLists.filter(item => item.owner === user.id),
        songs: data.catalog.songs.map(publicSong)
      } };
    }
    if (path === '/api/setlists' && method === 'POST') {
      const list = globalThis.changeSetList(data, user.id, input, secret, fail);
      save(data);
      return { status: 200, data: { list } };
    }
    if (path === '/api/logout' && method === 'POST') {
      data.sessions = data.sessions.filter(entry => entry.token !== token);
      save(data);
      return { status: 200, data: {} };
    }
    if (path === '/api/dashboard' && method === 'GET') {
      const result = {
        artists: artists(data),
        submissions: data.submissions.filter(item => admin || item.owner === user.id).map(item => ({
          ...item, submittedBy: item.submittedBy || data.users.find(owner => owner.id === item.owner)?.username
        })),
        published: admin ? data.catalog.songs.map(publicSong) : []
      };
      if (admin) {
        result.users = data.users.filter(item => item.role === 'user').map(item => ({
          ...publicUser(item),
          active: !item.locked && data.sessions.some(session => session.userId === item.id &&
            session.expires > now() && now() - (session.lastSeen || 0) < 5 * 60000)
        }));

      }
      return { status: 200, data: result };
    }
    if (path === '/api/bulk-submissions' && method === 'POST') {
      const available = artists(data);
      const name = typeof input.artist === 'string' ? input.artist.trim() : '';
      const artist = input.artistId ? available.find(entry => entry.id === input.artistId) :
        available.find(entry => artistKey(entry.name) === artistKey(name)) || { id: '', name };
      if (!artist?.name || artist.name.length > 100 || !artistKey(artist.name)) fail(400, 'Select or enter a valid artist.');
      if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > 100) {
        fail(400, 'Upload between 1 and 100 song rows.');
      }
      const titleKeys = new Set([...data.catalog.songs, ...data.submissions.filter(item => item.state === 'pending')]
        .filter(item => (artist.id && item.artistId === artist.id) || artistKey(item.artist) === artistKey(artist.name))
        .map(item => artistKey(item.title)));
      const prepared = [];
      const issues = [];
      for (const row of input.rows) {
        const number = Number.isSafeInteger(row?.number) ? row.number : 0;
        try {
          if (!row || row.problem) fail(400, 'Use plain text cells for the song title, key and chord sheet.');
          const song = validateSong({ ...row, artist: artist.name, artistId: artist.id }, available);
          const key = artistKey(song.title);
          if (!key) fail(400, 'Enter a title containing letters or numbers.');
          if (titleKeys.has(key)) fail(409, 'Duplicate song title for this artist.');
          titleKeys.add(key);
          prepared.push({ number, ...song });
        } catch (error) {
          if (!error.status) throw error;
          issues.push({ number, message: error.message });
        }
      }
      if (input.confirm === true && prepared.length) {
        const submittedAt = new Date().toISOString();
        for (const { number, ...song } of prepared) {
          data.submissions.push({ ...song, id: secret(), owner: user.id, submittedBy: user.username,
            submittedAt, state: 'pending' });
        }
        save(data);
      }
      return { status: 200, data: { prepared, issues } };
    }
    if (path === '/api/submissions' && method === 'POST') {
      const song = validateSong(input, artists(data));
      const previous = input.id && data.submissions.find(item => item.id === input.id);
      if (input.id && (!previous || (!admin && previous.owner !== user.id) || previous.state === 'published')) {
        fail(403, 'You cannot edit this submission.');
      }
      const item = previous || { id: secret(), owner: user.id, submittedBy: user.username, submittedAt: new Date().toISOString() };
      Object.assign(item, song, { state: 'pending' });
      if (!previous) data.submissions.push(item);
      save(data);
      return { status: 200, data: {} };
    }
    if (path === '/api/delete-submission' && method === 'POST') {
      const submission = data.submissions.find(item => item.id === input.id &&
        item.state !== 'published' && (admin || item.owner === user.id));
      if (!submission) fail(404, 'Submission not found.');
      data.submissions = data.submissions.filter(item => item.id !== submission.id);
      audit(data, user, 'delete submission', submission.id);
      save(data);
      return { status: 200, data: {} };
    }
    if (!admin) fail(403, 'SuperAdmin access required.');
    if (path === '/api/delete-user' && method === 'POST') {
      const target = data.users.find(item => item.id === input.id && item.role === 'user');
      if (!target) fail(404, 'User not found.');
      const uploaded = new Set(data.catalog.songs.filter(song => {
        if (song.uploadedById) return song.uploadedById === target.id;
        if (typeof song.uploadedBy === 'string' && song.uploadedBy) {
          return userKey(song.uploadedBy) === userKey(target.username);
        }
        const owners = new Set(matchingPublishedSubmissions(data, song).map(item => item.owner));
        return owners.size === 1 && owners.has(target.id);
      }).map(song => song.id));

      removeCatalogSongs(data, uploaded);
      data.submissions = data.submissions.filter(item => item.owner !== target.id);
      data.users = data.users.filter(item => item.id !== target.id);
      data.setLists = data.setLists.filter(item => item.owner !== target.id);
      data.requests = data.requests.filter(item => item.userId !== target.id);
      if (data.comments) data.comments = data.comments.filter(item => item.owner !== target.id);
      if (data.friendships) data.friendships = data.friendships.filter(item => item.from !== target.id && item.to !== target.id);
      if (data.chats) {
        data.chats = data.chats.map(chat => ({ ...chat, members: chat.members.filter(id => id !== target.id) }))
          .filter(chat => chat.direct ? chat.members.length === 2 : chat.members.length > 0);
        if (data.messages) data.messages = data.messages.filter(item =>
          item.owner !== target.id && data.chats.some(chat => chat.id === item.chatId));
      }
      revoke(data, target.id);
      audit(data, user, 'delete user', target.id);
      save(data);
      return { status: 200, data: { removedSongs: uploaded.size } };
    }
    if (path === '/api/delete-song' && method === 'POST') {
      const song = data.catalog.songs.find(item => item.id === input.id);
      if (!song) fail(404, 'Published song not found.');
      const matching = matchingPublishedSubmissions(data, song);
      const submissionId = song.sourceSubmissionId || (matching.length === 1 ? matching[0].id : undefined);
      if (submissionId) data.submissions = data.submissions.filter(item => item.id !== submissionId);
      removeCatalogSongs(data, new Set([song.id]));
      audit(data, user, 'delete song', song.id);
      save(data);
      return { status: 200, data: {} };
    }
    if (path === '/api/publish' && method === 'POST') {
      const submission = data.submissions.find(item => item.id === input.id && item.state === 'pending');
      const existing = data.catalog.songs.find(item => item.id === input.songId);
      if (!submission && !existing && !input.direct) fail(404, 'Song or submission not found.');
      if (input.songId && !existing) fail(404, 'Published song not found.');
      const song = validateSong(submission || input, artists(data));
      const artistId = song.artistId || secret();
      if (data.catalog.songs.some(item => item.id !== existing?.id && item.artistId === artistId &&
          artistKey(item.title) === artistKey(song.title))) fail(409, 'This artist already has a song with that title.');
      const legacy = existing && !existing.uploadedById && matchingPublishedSubmissions(data, existing);
      const source = submission || (legacy?.length === 1 ? legacy[0] : undefined);
      const uploader = source ? data.users.find(owner => owner.id === source.owner) : undefined;
      const uploadedBy = existing?.uploadedBy || source?.submittedBy || uploader?.username ||
        (!existing && !submission ? user.username : undefined);
      const record = { ...song, id: existing?.id || secret(), artistId, uploadedBy };
      if (source) {
        record.uploadedById = source.owner;
        record.sourceSubmissionId = source.id;
      } else if (!existing) {
        record.uploadedById = user.id;
      }
      if (existing) Object.assign(existing, record);
      else data.catalog.songs.push(record);
      if (submission) submission.state = 'published';
      data.catalog.version++;
      audit(data, user, 'publish', record.id);
      save(data);
      return { status: 200, data: { version: data.catalog.version } };
    }
    if (path === '/api/reject' && method === 'POST') {
      const item = data.submissions.find(entry => entry.id === input.id && entry.state === 'pending');
      if (!item) fail(404, 'Pending submission not found.');
      item.state = 'returned';
      audit(data, user, 'return submission', item.id);
      save(data);
      return { status: 200, data: {} };
    }
    if (path === '/api/lock' && method === 'POST') {
      const target = data.users.find(item => item.id === input.id && item.role === 'user');
      if (!target || typeof input.locked !== 'boolean') fail(400, 'Invalid account update.');
      if (target.locked !== input.locked) {
        target.locked = input.locked;
        if (target.locked) revoke(data, target.id);
        audit(data, user, target.locked ? 'lock' : 'unlock', target.id);
        save(data);
      }
      return { status: 200, data: {} };
    }
    fail(404, 'Not found.');
  }

  return (...args) => {
    const result = pending.then(() => handle(...args));
    pending = result.catch(() => {});
    return result;
  };
};

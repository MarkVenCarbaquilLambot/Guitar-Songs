import http from 'node:http';
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const store = resolve(process.env.GUITAR_DATA_DIR || '.guitar-data');
const dbFile = join(store, 'database.json');
const initial = JSON.parse(readFileSync(new URL('songs.json', import.meta.url), 'utf8'));
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const now = () => Date.now();
const secret = () => randomBytes(24).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
function passMatches(password, stored) {
  return timingSafeEqual(Buffer.from(stored), Buffer.from(passwordHash(password, stored.split(':')[0])));
}
const artistKey = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const userKey = value => value.toLowerCase();
function validPassword(value) {
  return typeof value === 'string' && value.length >= 15 && value.length <= 128;
}
function validUsername(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_.-]{3,32}$/.test(value);
}
function save(data) {
  writeFileSync(dbFile + '.tmp', JSON.stringify(data), { mode: 0o600 });
  renameSync(dbFile + '.tmp', dbFile);
}
function read() {
  return JSON.parse(readFileSync(dbFile, 'utf8'));
}
function base32(bytes) {
  const bits = [...bytes].map(byte => byte.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{1,5}/g).map(group => alphabet[parseInt(group.padEnd(5, '0'), 2)]).join('');
}
function verifyTotp(user, value) {
  if (typeof value !== 'string' || !/^\d{6}$/.test(value)) return false;
  const step = Math.floor(now() / 30000);
  for (const candidate of [step, step - 1, step + 1]) {
    if (candidate <= (user.lastStep ?? -1)) continue;
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(candidate));
    const mac = createHmac('sha1', Buffer.from(user.totp, 'hex')).update(counter).digest();
    const offset = mac[mac.length - 1] & 15;
    const code = String((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
    if (timingSafeEqual(Buffer.from(code), Buffer.from(value))) {
      user.lastStep = candidate;
      return true;
    }
  }
  return false;
}
if (process.argv[2] === 'init-admin') {
  const username = process.env.GUITAR_ADMIN_USER || 'superadmin';
  const password = process.env.GUITAR_ADMIN_PASSWORD;
  if (!validUsername(username) || !validPassword(password)) {
    throw new Error('Set GUITAR_ADMIN_PASSWORD to 15–128 characters and choose a valid GUITAR_ADMIN_USER.');
  }
  mkdirSync(store, { recursive: true, mode: 0o700 });
  let data;
  try {
    data = read();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    data = { users: [], requests: [], submissions: [], audit: [], catalog: initial };
  }
  if (data.users.some(user => user.role === 'admin' || userKey(user.username) === userKey(username))) {
    throw new Error('SuperAdmin already configured or username taken.');
  }
  const key = randomBytes(20);
  data.users.push({ id: secret(), username, password: passwordHash(password), role: 'admin', locked: false, totp: key.toString('hex') });
  save(data);
  console.log('Add a time-based 6-digit entry in your authenticator for ' + username + '. Setup key: ' + base32(key));
  process.exit();
}

read();
const sessions = new Map();
const attempts = new Map();
const files = {
  '/': ['index.html', 'text/html'],
  '/index.html': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/accounts.js': ['accounts.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
  '/sw.js': ['sw.js', 'text/javascript']
};
const webOrigins = new Set((process.env.GUITAR_WEB_ORIGIN || '').split(',').map(origin => origin.trim()).filter(Boolean));
const dummyPassword = passwordHash(secret());

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function send(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}
async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 100000) fail(413, 'Request is too large.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    fail(400, 'Invalid request.');
  }
}
function throttle(req, action, username = '') {
  const bucket = Math.floor(now() / 600000);
  const ip = req.socket.remoteAddress;
  for (const [key, entry] of attempts) if (entry.bucket !== bucket) attempts.delete(key);
  for (const [key, limit] of [[action + ':ip:' + ip, 30], [action + ':user:' + username, 8]]) {
    if (!username && key.endsWith(':user:')) continue;
    const count = (attempts.get(key)?.count ?? 0) + 1;
    attempts.set(key, { bucket, count });
    if (count > limit) fail(429, 'Too many attempts. Try again later.');
  }
}
function revoke(userId) {
  for (const [token, session] of sessions) {
    if (session.userId === userId) sessions.delete(token);
  }
}
function audit(data, actor, action, target) {
  data.audit.push({ at: new Date().toISOString(), actor: actor.id, action, target });
}
const publicUser = ({ id, username, role, locked }) => ({ id, username, role, locked });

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

const server = http.createServer(async (req, res) => {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const path = new URL(req.url, 'http://localhost').pathname;
    const method = req.method;
    if (webOrigins.has(req.headers.origin)) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    if (method === 'GET' && Object.hasOwn(files, path)) {
      const [name, type] = files[path];
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(readFileSync(new URL(name, import.meta.url)));
      return;
    }
    if (method === 'GET' && path === '/songs.json') {
      send(res, 200, read().catalog);
      return;
    }
    if (!path.startsWith('/api/')) fail(404, 'Not found.');
    const input = method === 'POST' ? await body(req) : {};
    const data = read();
    const username = validUsername(input.username) ? userKey(input.username) : '';
    const account = data.users.find(user => userKey(user.username) === username);

    if (path === '/api/register' && method === 'POST') {
      throttle(req, 'register');
      if (!username || !validPassword(input.password)) fail(400, 'Use a 3–32 character username and a 15–128 character password.');
      if (account) fail(409, 'That username is unavailable.');
      const question = typeof input.question === 'string' ? input.question.trim() : '';
      const answer = typeof input.answer === 'string' ? input.answer.trim() : '';
      if (question.length > 150 || answer.length > 150 || Boolean(question) !== Boolean(answer)) {
        fail(400, 'Provide both a security question and answer, or leave both blank.');
      }
      const code = secret();
      data.users.push({ id: secret(), username: input.username, password: passwordHash(input.password), role: 'user',
        locked: false, question, answer: answer ? passwordHash(answer) : '', recovery: digest(code) });
      save(data);
      return send(res, 201, { code });
    }
    if (path === '/api/login' && method === 'POST') {
      throttle(req, 'login', username);
      if (typeof input.password !== 'string' || input.password.length > 128 ||
          !passMatches(input.password, account?.password || dummyPassword) || !account || account.locked ||
          (account.role === 'admin' && !verifyTotp(account, input.otp))) {
        fail(401, 'Sign-in failed. Check your credentials or use account recovery.');
      }
      if (account.role === 'admin') save(data);
      for (const [token, session] of sessions) if (session.expires <= now()) sessions.delete(token);
      const token = secret();
      sessions.set(digest(token), { userId: account.id, expires: now() + 8 * 3600000 });
      return send(res, 200, { token, user: publicUser(account) });
    }
    if (path === '/api/recover' && method === 'POST') {
      throttle(req, 'recover', username);
      const receipt = secret();
      const active = data.requests.some(item => item.userId === account?.id && item.state !== 'completed' && item.expires > now());
      const answer = typeof input.answer === 'string' ? input.answer.trim().slice(0, 151) : '';
      const answerMatches = passMatches(answer, account?.answer || dummyPassword);
      const code = typeof input.code === 'string' ? digest(input.code.trim()) : digest('');
      const codeMatches = timingSafeEqual(Buffer.from(code), Buffer.from(account?.recovery || digest(dummyPassword)));
      if (!active && account?.role === 'user' && codeMatches && (!account.answer || (answer.length <= 150 && answerMatches))) {
        // Allow one active request and bind the eventual reset to its separate receipt.
        data.requests.push({ id: secret(), userId: account.id, receipt: digest(receipt), state: 'pending', expires: now() + 7 * 86400000 });
        save(data);
      }
      return send(res, 200, { receipt });
    }
    if (path === '/api/restore' && method === 'POST') {
      throttle(req, 'restore', username);
      const receipt = typeof input.receipt === 'string' ? digest(input.receipt.trim()) : '';
      const request = data.requests.find(item => item.userId === account?.id && item.receipt === receipt &&
        item.state === 'approved' && item.expires > now());
      if (!account || account.locked || !request) fail(400, 'Recovery is unavailable. Check your receipt and approval status.');
      if (!validPassword(input.password)) fail(400, 'Use a 15–128 character password.');
      const code = secret();
      account.password = passwordHash(input.password);
      account.recovery = digest(code);
      request.state = 'completed';
      revoke(account.id);
      save(data);
      return send(res, 200, { code });
    }

    const token = digest((req.headers.authorization || '').replace(/^Bearer /, ''));
    const session = sessions.get(token);
    const user = session && session.expires > now() && data.users.find(item => item.id === session.userId && !item.locked);
    if (!user) fail(401, 'Sign in again to continue.');
    const admin = user.role === 'admin';

    if (path === '/api/logout' && method === 'POST') {
      sessions.delete(token);
      return send(res, 200, {});
    }
    if (path === '/api/dashboard' && method === 'GET') {
      const result = {
        artists: artists(data),
        submissions: data.submissions.filter(item => admin || item.owner === user.id),
        published: admin ? data.catalog.songs : []
      };
      if (admin) {
        result.users = data.users.filter(item => item.role === 'user').map(publicUser);
        result.requests = data.requests.filter(item => ['pending', 'approved'].includes(item.state) && item.expires > now())
          .map(({ id, userId, state }) => ({ id, userId, state }));
      }
      return send(res, 200, result);
    }
    if (path === '/api/submissions' && method === 'POST') {
      const song = validateSong(input, artists(data));
      const previous = input.id && data.submissions.find(item => item.id === input.id);
      if (input.id && (!previous || (!admin && previous.owner !== user.id) || previous.state === 'published')) {
        fail(403, 'You cannot edit this submission.');
      }
      const item = previous || { id: secret(), owner: user.id };
      Object.assign(item, song, { state: 'pending' });
      if (!previous) data.submissions.push(item);
      save(data);
      return send(res, 200, {});
    }
    if (!admin) fail(403, 'SuperAdmin access required.');
    if (path === '/api/publish' && method === 'POST') {
      const submission = data.submissions.find(item => item.id === input.id && item.state === 'pending');
      const existing = data.catalog.songs.find(item => item.id === input.songId);
      if (!submission && !existing && !input.direct) fail(404, 'Song or submission not found.');
      if (input.songId && !existing) fail(404, 'Published song not found.');
      const song = validateSong(submission || input, artists(data));
      const artistId = song.artistId || secret();
      if (data.catalog.songs.some(item => item.id !== existing?.id && item.artistId === artistId &&
          artistKey(item.title) === artistKey(song.title))) fail(409, 'This artist already has a song with that title.');
      const record = { ...song, id: existing?.id || secret(), artistId };
      if (existing) Object.assign(existing, record);
      else data.catalog.songs.push(record);
      if (submission) submission.state = 'published';
      data.catalog.version++;
      audit(data, user, 'publish', record.id);
      save(data);
      return send(res, 200, { version: data.catalog.version });
    }
    if (path === '/api/reject' && method === 'POST') {
      const item = data.submissions.find(entry => entry.id === input.id && entry.state === 'pending');
      if (!item) fail(404, 'Pending submission not found.');
      item.state = 'returned';
      audit(data, user, 'return submission', item.id);
      save(data);
      return send(res, 200, {});
    }
    if (path === '/api/lock' && method === 'POST') {
      const target = data.users.find(item => item.id === input.id && item.role === 'user');
      if (!target || typeof input.locked !== 'boolean') fail(400, 'Invalid account update.');
      if (target.locked !== input.locked) {
        target.locked = input.locked;
        if (target.locked) revoke(target.id);
        audit(data, user, target.locked ? 'lock' : 'unlock', target.id);
        save(data);
      }
      return send(res, 200, {});
    }
    if (path === '/api/approve-recovery' && method === 'POST') {
      const request = data.requests.find(item => item.id === input.id && item.state === 'pending' && item.expires > now());
      if (!request) fail(404, 'Pending recovery request not found.');
      request.state = 'approved';
      request.expires = now() + 86400000;
      audit(data, user, 'approve recovery', request.userId);
      save(data);
      return send(res, 200, {});
    }
    fail(404, 'Not found.');
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) send(res, error.status || 500, { error: error.status ? error.message : 'Server error.' });
  }
});

const host = process.env.GUITAR_HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8000);
server.listen(port, host, () => console.log('Guitar Songs running at http://' + host + ':' + port));

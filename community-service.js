'use strict';

globalThis.handleCommunity = function handleCommunity(path, method, input, context) {
  const { data, user, secret, save, fail } = context;
  for (const key of ['comments', 'friendships', 'chats', 'messages']) data[key] ??= [];
  const result = value => ({ status: 200, data: value });
  const timestamp = () => new Date().toISOString();
  const clean = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
  const member = id => data.users.find(person => person.id === id);
  const person = id => ({ id, username: member(id)?.username || 'Deleted user',
    active: Boolean(member(id) && !member(id).locked && data.sessions.some(session => session.userId === id &&
      session.expires > Date.now() && Date.now() - (session.lastSeen || 0) < 300000)) });
  function groupPicture(value) {
    if (!value || !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(value.mime) ||
        typeof value.bytes !== 'string' || !value.bytes.length || value.bytes.length > 174764 ||
        value.bytes.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.bytes)) {
      fail(400, 'Choose a PNG, JPEG, WebP, or GIF up to 128 KB.');
    }
    return { mime: value.mime, bytes: value.bytes };
  }

  if (path === '/api/comments' && method === 'POST') {
    const song = data.catalog.songs.find(item => item.id === input.songId);
    if (!song) fail(404, 'Song not found.');
    if (input.action !== 'read') {
      if (!user) fail(401, 'Sign in to comment.');
      const comment = data.comments.find(item => item.id === input.id && item.songId === song.id && item.owner === user.id);
      const text = clean(input.text, 2000);
      if (input.action === 'add' && text) {
        data.comments.push({ id: secret(), songId: song.id, owner: user.id, text, at: timestamp() });
      } else if (input.action === 'edit' && comment && text) {
        Object.assign(comment, { text, edited: true });
      } else if (input.action === 'delete' && comment) {
        data.comments = data.comments.filter(item => item.id !== comment.id);
      } else {
        fail(400, 'Enter a comment or select one of your own comments.');
      }
      save(data);
    }
    const comments = data.comments.filter(item => item.songId === song.id).slice(-100)
      .map(({ id, owner, text, at, edited }) => ({ id, username: person(owner).username,
        mine: owner === user?.id, text, at, edited }));
    return result({ comments });
  }

  if (!['/api/friends', '/api/chats', '/api/messages'].includes(path)) return null;
  if (!user) fail(401, 'Sign in again to continue.');
  const relationships = data.friendships.filter(item => [item.from, item.to].includes(user.id));
  const friends = relationships.filter(item => item.accepted)
    .map(item => person(item.from === user.id ? item.to : item.from));
  const chats = data.chats.filter(item => item.members.includes(user.id));

  if (path === '/api/friends' && method === 'GET') {
    return result({
      friends,
      incoming: relationships.filter(item => !item.accepted && item.to === user.id)
        .map(item => ({ id: item.id, from: person(item.from) })),
      outgoing: relationships.filter(item => !item.accepted && item.from === user.id)
        .map(item => person(item.to))
    });
  }
  if (path === '/api/friends' && method === 'POST') {
    if (input.action === 'request') {
      const username = clean(input.username, 32).toLowerCase();
      const target = data.users.find(item => item.username.toLowerCase() === username);
      if (!target || target.id === user.id || target.locked) fail(404, 'No available user with that username.');
      if (relationships.some(item => [item.from, item.to].includes(target.id))) {
        fail(409, 'A friendship or request already exists.');
      }
      data.friendships.push({ id: secret(), from: user.id, to: target.id, accepted: false });
    } else {
      const request = relationships.find(item => item.id === input.id && item.to === user.id && !item.accepted);
      if (!request || !['accept', 'decline'].includes(input.action)) fail(404, 'Request not found.');
      if (input.action === 'accept') request.accepted = true;
      else data.friendships = data.friendships.filter(item => item.id !== request.id);
    }
    save(data);
    return result({});
  }
  if (path === '/api/chats' && method === 'GET') {
    return result({ chats: chats.map(chat => ({ id: chat.id,
      name: chat.direct ? person(chat.members.find(id => id !== user.id)).username : chat.name,
      members: chat.members.map(person), direct: Boolean(chat.direct),
      canEdit: !chat.direct && chat.members[0] === user.id, picture: chat.picture })) });
  }
  if (path === '/api/chats' && method === 'POST') {
    if (input.action === 'edit') {
      const chat = chats.find(item => item.id === input.id && !item.direct && item.members[0] === user.id);
      const name = clean(input.name, 80);
      if (!chat) fail(404, 'Only the group owner can edit this group.');
      if (!name) fail(400, 'Enter a group name.');
      const picture = input.picture ? groupPicture(input.picture) : undefined;
      chat.name = name;
      if (picture) chat.picture = picture;
      if (input.removePicture === true) delete chat.picture;
      save(data);
      return result({ id: chat.id });
    }
    const chosen = [...new Set(Array.isArray(input.members) ? input.members : [])];
    const direct = input.direct === true;
    const name = clean(input.name, 80);
    if (!chosen.length || chosen.length > 20 || (direct ? chosen.length !== 1 : !name) ||
        chosen.some(id => !friends.some(friend => friend.id === id))) {
      fail(400, 'Choose confirmed friends and enter a group name when creating a group.');
    }
    const existing = direct && chats.find(item => item.direct && item.members.includes(chosen[0]));
    if (existing) return result({ id: existing.id });
    const id = secret();
    data.chats.push({ id, direct, name, members: [user.id, ...chosen],
      picture: !direct && input.picture ? groupPicture(input.picture) : undefined });
    save(data);
    return result({ id });
  }
  if (path === '/api/messages' && method === 'POST') {
    const chat = chats.find(item => item.id === input.chatId);
    if (!chat) fail(404, 'Chat not found.');
    const message = data.messages.find(item => item.id === input.id && item.chatId === chat.id);
    if (input.action === 'download') {
      if (!message?.attachment) fail(404, 'Attachment unavailable.');
      return result({ attachment: message.attachment });
    }
    if (input.action === 'send') {
      const text = clean(input.text, 4000);
      let attachment;
      if (input.attachment) {
        const { bytes, name } = input.attachment;
        if (typeof bytes !== 'string' || !bytes.length || bytes.length > 699052 || bytes.length % 4 ||
            /[^A-Za-z0-9+/=]/.test(bytes) || !/^[^=]+={0,2}$/.test(bytes) || !clean(name, 120)) {
          fail(400, 'Choose a file up to 512 KB.');
        }
        const mime = ['image/png','image/jpeg','image/webp','image/gif'].includes(input.attachment.mime)
          ? input.attachment.mime : 'application/octet-stream';
        attachment = { name: clean(name, 120).replace(/[\\/\u0000-\u001f]/g, '_'), mime, bytes };
      }
      if (!text && !attachment) fail(400, 'Enter a message or attach a file.');
      data.messages.push({ id: secret(), chatId: chat.id, owner: user.id, text, attachment, at: timestamp() });
      save(data);
    } else if (['edit', 'unsend'].includes(input.action)) {
      if (!message || message.owner !== user.id) fail(404, 'Message not found.');
      if (input.action === 'unsend') data.messages = data.messages.filter(item => item.id !== message.id);
      else {
        const text = clean(input.text, 4000);
        if (!text && !message.attachment) fail(400, 'Enter a message.');
        Object.assign(message, { text, edited: true });
      }
      save(data);
    } else if (input.action !== 'read') {
      fail(400, 'Invalid chat action.');
    }
    const messages = data.messages.filter(item => item.chatId === chat.id).slice(-100)
      .map(({ id, owner, text, at, edited, attachment }) => ({
        id, username: person(owner).username, mine: owner === user.id, text, at, edited,
        attachment: attachment && { name: attachment.name, mime: attachment.mime }
      }));
    return result({ messages });
  }
  fail(404, 'Not found.');
};

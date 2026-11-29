'use strict';

function createCommunityUI({ request, form, button, row, signedIn, iconButton }) {
  const comments = elements['song-comments'];
  const actionIcon = (icon, label, run) => iconButton(icon, label, run).control;
  let commentView = 0;
  function metadata(item) {
    return item.username + ' · ' + new Date(item.at).toLocaleString() + (item.edited ? ' · Edited' : '');
  }
  function editText(parent, value, limit, label, update) {
    if (parent.querySelector('form')) return;
    const editor = form(parent, [['text', label, 'textarea', { value, max: limit, required: Boolean(value) }]],
      'Save edit', async values => update(values.text));
    editor.append(button('Cancel', () => editor.remove()));
    editor.querySelector('textarea').focus();
  }

  async function refreshSongComments() {
    if (!currentSong || elements.song.hidden) return;
    const id = currentSong.id;
    const view = ++commentView;
    comments.replaceChildren(element('h2', '', 'Comments'));
    const feedback = element('p', 'muted');
    feedback.setAttribute('role', 'status');
    const entries = element('div', 'conversation');
    comments.append(feedback, entries);
    async function change(action, values = {}) {
      try {
        const result = await request('comments', { action, songId: id, ...values });
        if (view !== commentView || currentSong.id !== id || elements.song.hidden) return;
        feedback.textContent = '';
        render(result.comments);
        return true;
      } catch (error) {
        if (view === commentView) feedback.textContent = error.message;
      }
    }
    function render(items) {
      entries.replaceChildren();
      if (!items.length) entries.append(element('p', 'muted', 'No comments yet.'));
      for (const item of items) {
        const entry = element('article', 'conversation-entry');
        entry.append(element('strong', '', metadata(item)), element('p', 'message-text', item.text));
        if (item.mine) {
          const actions = element('div', 'account-tools inline-icon-actions');
          actions.append(actionIcon('edit', 'Edit comment', () => editText(entry, item.text, 2000, 'Edit comment',
            text => change('edit', { id: item.id, text }))), actionIcon('delete', 'Delete comment', async () => {
            if (window.confirm('Delete your comment?')) await change('delete', { id: item.id });
          }));
          entry.append(actions);
        }
        entries.append(entry);
      }
    }
    if (signedIn()) {
      const compose = form(comments, [['text', 'Your comment', 'textarea', { max: 2000 }]],
        'Post comment', async values => {
          if (await change('add', { text: values.text })) compose.reset();
        });
    } else {
      comments.append(element('p', 'muted', 'Sign in to leave a comment.'));
    }
    await change('read');
  }

  function attachmentBytes(file, limit = 512) {
    if (file.size > limit * 1024) throw new Error('Choose a file up to ' + limit + ' KB.');
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, mime: file.type, bytes: String(reader.result).split(',')[1] });
      reader.onerror = () => reject(new Error('The attachment could not be read.'));
      reader.readAsDataURL(file);
    });
  }

  function attachmentBlob(attachment, download = false) {
    const bytes = Uint8Array.from(atob(attachment.bytes), character => character.charCodeAt(0));
    return new Blob([bytes], { type: download ? 'application/octet-stream' : attachment.mime });
  }

  function mountChat(panel) {
    panel.classList.add('messenger-dialog');
    const body = element('div', 'messenger-layout');
    const social = element('aside', 'messenger-sidebar');
    const rooms = element('section', 'messenger-main');
    const toolbar = element('div', 'messenger-toolbar');
    const searchForm = element('form', 'messenger-search');
    const search = element('input');
    search.type = 'search';
    search.placeholder = 'Search username';
    search.setAttribute('aria-label', 'Search username');
    const { control: addFriend } = iconButton('friend-add', 'Send friend request to this username');
    addFriend.type = 'submit';
    searchForm.append(search, addFriend);
    const { control: reload } = iconButton('sync', 'Refresh friends and messages');
    const { control: gear } = iconButton('gear', 'Create group chat');
    toolbar.append(searchForm, reload, gear);
    const navigation = element('div', 'messenger-navigation');
    social.append(toolbar, navigation);
    body.append(social, rooms);
    panel.append(body);
    const feedback = panel.querySelector('.widget-message');
    let selected;
    let signature = '';
    let rendering = false;
    let entries;
    let refreshTimer;
    let peopleTimer;
    let friends = [];
    let roomsData = [];
    let incoming = [];
    let outgoing = [];
    const urls = new Set();

    function revokePreviews() {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    }
    function fault(error) { feedback.textContent = error.message; }
    function run(action) {
      feedback.textContent = '';
      return Promise.resolve().then(action).catch(fault);
    }
    function avatar(name, picture, active) {
      const mark = element('span', 'messenger-avatar', picture ? '' : name.slice(0, 1).toUpperCase());
      mark.setAttribute('aria-hidden', 'true');
      if (picture) {
        const image = element('img');
        image.alt = '';
        image.src = 'data:' + picture.mime + ';base64,' + picture.bytes;
        mark.append(image);
      }
      if (typeof active === 'boolean') mark.append(element('span', 'friend-dot' + (active ? ' online' : '')));
      return mark;
    }
    function chatLink(name, details, action, picture, active, current) {
      const control = button('', action, 'messenger-link');
      control.setAttribute('aria-current', current ? 'true' : 'false');
      const label = element('span');
      label.append(element('strong', '', name), element('span', 'muted', details));
      control.append(avatar(name, picture, active), label, element('span', 'messenger-chevron', '›'));
      return control;
    }

    function drawSidebar() {
      navigation.replaceChildren();
      const term = normalizeSearch(search.value);
      const matching = name => normalizeSearch(name).includes(term);
      const pending = incoming.filter(item => matching(item.from.username));
      if (pending.length) navigation.append(element('h3', '', 'Friend requests'));
      for (const item of pending) {
        row(navigation, item.from.username).append(
          button('Confirm', async () => {
            await request('friends', { action: 'accept', id: item.id });
            await load();
          }), button('Decline', async () => {
            await request('friends', { action: 'decline', id: item.id });
            await load();
          }));
      }
      navigation.append(element('h3', '', 'Friends'));
      const visibleFriends = friends.filter(person => matching(person.username));
      for (const friend of visibleFriends) {
        const direct = roomsData.find(chat => chat.direct && chat.members.some(member => member.id === friend.id));
        navigation.append(chatLink(friend.username, friend.active ? 'Active' : 'Inactive', async () => {
          if (direct) return open(direct);
          const { id } = await request('chats', { direct: true, members: [friend.id] });
          await load();
          const chat = roomsData.find(item => item.id === id);
          if (chat) await open(chat);
        }, undefined, friend.active, Boolean(direct && selected === direct.id)));
      }
      if (!visibleFriends.length) navigation.append(element('p', 'muted', term ? 'No matching friends.' : 'Search a username to add a friend.'));
      if (outgoing.length && !term) navigation.append(element('p', 'muted', 'Pending: ' + outgoing.map(item => item.username).join(', ')));
      const groups = roomsData.filter(chat => !chat.direct && matching(chat.name));
      if (groups.length) navigation.append(element('h3', '', 'Groups'));
      for (const group of groups) {
        navigation.append(chatLink(group.name, group.members.length + ' members', () => open(group),
          group.picture, undefined, selected === group.id));
      }
      gear.disabled = !friends.length;
    }

    async function load() {
      const [socialData, conversations] = await Promise.all([request('friends'), request('chats')]);
      if (!panel.isConnected || !panel.open) return;
      ({ friends, incoming, outgoing } = socialData);
      roomsData = conversations.chats;
      if (selected && !roomsData.some(chat => chat.id === selected)) {
        selected = undefined;
        entries = undefined;
        rooms.replaceChildren(element('p', 'muted', 'Select a friend or group to start chatting.'));
      }
      drawSidebar();
    }

    function groupSettings(chat) {
      const direct = roomsData.find(item => item.id === selected && item.direct);
      entries = undefined;
      rooms.replaceChildren(element('h3', '', chat ? 'Edit group' : 'Create group chat'));
      const editor = form(rooms, [['name', 'Group name', 'text', { max: 80, value: chat?.name }]],
        chat ? 'Save group' : 'Create group', async values => {
          const picture = file.files[0] ? await attachmentBytes(file.files[0], 128) : undefined;
          const members = [...editor.querySelectorAll('fieldset input:checked')].map(box => box.value);
          const { id } = await request('chats', { ...values, id: chat?.id, action: chat ? 'edit' : 'create',
            members, picture, removePicture: Boolean(remove?.checked && !picture) });
          await load();
          const result = roomsData.find(item => item.id === id);
          if (result) await open(result);
        });
      let remove;
      if (!chat) {
        const choices = element('fieldset', 'group-members');
        choices.append(element('legend', '', 'Friends to include'));
        for (const person of friends) {
          const label = element('label', 'checkbox-label', person.username);
          const box = element('input');
          box.type = 'checkbox';
          box.value = person.id;
          box.checked = Boolean(direct?.members.some(member => member.id === person.id));
          label.prepend(box);
          choices.append(label);
        }
        editor.querySelector('button[type="submit"]').before(choices);
      }
      const photo = element('label', '', 'Group picture (up to 128 KB)');
      const file = element('input');
      file.type = 'file';
      file.accept = 'image/png,image/jpeg,image/webp,image/gif';
      photo.append(file);
      editor.querySelector('button[type="submit"]').before(photo);
      if (chat?.picture) {
        const label = element('label', 'checkbox-label', 'Remove existing picture');
        remove = element('input');
        remove.type = 'checkbox';
        label.prepend(remove);
        editor.querySelector('button[type="submit"]').before(label);
      }
    }

    search.oninput = drawSidebar;
    searchForm.onsubmit = event => {
      event.preventDefault();
      if (!search.value.trim()) return;
      run(async () => {
        await request('friends', { action: 'request', username: search.value.trim() });
        search.value = '';
        await load();
        feedback.textContent = 'Friend request sent.';
      });
    };
    reload.onclick = () => run(async () => { await load(); await refresh(); });
    gear.onclick = () => groupSettings();

    async function open(chat) {
      selected = chat.id;
      signature = '';
      revokePreviews();
      rooms.replaceChildren();
      drawSidebar();
      const thread = element('section', 'chat-thread');
      const titleBar = element('div', 'messenger-thread-heading');
      const labels = element('div');
      labels.append(element('h3', '', chat.name), element('p', 'muted', chat.members.map(person => person.username).join(', ')));
      titleBar.append(avatar(chat.name, chat.picture), labels);
      if (chat.canEdit) {
        const { control: editGroup } = iconButton('gear', 'Edit group name and picture');
        editGroup.onclick = () => groupSettings(chat);
        titleBar.append(editGroup);
      }
      thread.append(titleBar);
      entries = element('div', 'conversation');
      const listing = entries;
      const chatId = selected;
      thread.append(listing);
      const composer = form(thread, [['text', 'Message', 'textarea', { max: 4000, required: false }]],
        'Send message', async values => {
          const attachment = file.files[0] ? await attachmentBytes(file.files[0]) : undefined;
          await request('messages', { ...values, attachment, action: 'send', chatId });
          composer.reset();
          await refresh();
          if (entries === listing) listing.scrollTop = listing.scrollHeight;
        });
      const label = element('label', '', 'Photo or file (up to 512 KB)');
      const file = element('input');
      file.type = 'file';
      label.append(file);
      composer.querySelector('button[type="submit"]').before(label);
      rooms.append(thread);
      await refresh();
      listing.scrollTop = listing.scrollHeight;
    }

    async function refresh() {
      if (!selected || !entries || !panel.open || rendering) return;
      const target = entries;
      const chatId = selected;
      rendering = true;
      try {
        const { messages } = await request('messages', { action: 'read', chatId });
        if (target !== entries || chatId !== selected || !panel.open) return;
        const snapshot = JSON.stringify(messages);
        if (signature === snapshot || target.querySelector('form')) return;
        signature = snapshot;
        revokePreviews();
        target.replaceChildren();
        if (!messages.length) target.append(element('p', 'muted', 'No messages yet.'));
        for (const item of messages) {
          const entry = element('article', 'conversation-entry' + (item.mine ? ' message-mine' : ''));
          entry.append(element('strong', '', metadata(item)));
          if (item.text) entry.append(element('p', 'message-text', item.text));
          const actions = element('div', 'account-tools inline-icon-actions');
          if (item.attachment) {
            const loadAttachment = async () => (await request('messages', { action: 'download', chatId, id: item.id })).attachment;
            if (item.attachment.mime.startsWith('image/')) {
              actions.append(actionIcon('photo', 'View photo', async () => {
                const attachment = await loadAttachment();
                if (!entry.isConnected || entry.querySelector('img')) return;
                const url = URL.createObjectURL(attachmentBlob(attachment));
                urls.add(url);
                const image = element('img', 'chat-photo');
                image.src = url;
                image.alt = attachment.name;
                entry.append(image);
              }));
            }
            actions.append(actionIcon('download', 'Download ' + item.attachment.name, async () => {
              const attachment = await loadAttachment();
              downloadBlob(attachmentBlob(attachment, true), attachment.name);
            }));
          }
          if (item.mine) {
            actions.append(actionIcon('edit', 'Edit message', () => editText(entry, item.text, 4000, 'Edit message', async text => {
              await request('messages', { action: 'edit', chatId, id: item.id, text });
              entry.querySelector('form')?.remove();
              await refresh();
            })), actionIcon('unsend', 'Unsend message', async () => {
              if (!window.confirm('Unsend this message for everyone in the chat?')) return;
              await request('messages', { action: 'unsend', chatId, id: item.id });
              entry.querySelector('form')?.remove();
              await refresh();
            }));
          }
          if (actions.children.length) entry.append(actions);
          target.append(entry);
        }
      } catch (error) { fault(error); }
      finally { rendering = false; }
    }

    const start = () => {
      clearInterval(refreshTimer);
      clearInterval(peopleTimer);
      if (!selected) rooms.replaceChildren(element('p', 'muted', 'Select a friend or group to start chatting.'));
      load().catch(fault);
      refreshTimer = setInterval(refresh, 2500);
      peopleTimer = setInterval(() => load().catch(fault), 30000);
    };
    panel.addEventListener('widget-open', start);
    panel.addEventListener('close', () => {
      clearInterval(refreshTimer);
      clearInterval(peopleTimer);
      revokePreviews();
      signature = '';
    });
    if (panel.open) start();
  }

  return { refreshSongComments, mountChat };
}

'use strict';

function createLocalAccounts() {
  const storage = 'guitar-songs.accounts.v1';
  const initialAdmin = {
    id: 'local-superadmin',
    username: 'SuperAdmin2026',
    role: 'admin',
    locked: false,
    password: 'd04f0c8ac8ee84890e30f3a0097d3637:5a358003cfa8e3e8b5f5f71824788a7ba1c44f31330ac757841922ca30a9f759'
  };
  const encoder = new TextEncoder();
  const hex = bytes => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const secret = () => hex(crypto.getRandomValues(new Uint8Array(24)));
  const digest = async value => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  async function passwordHash(value, salt = secret()) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(value), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({
      name: 'PBKDF2', salt: encoder.encode(salt), iterations: 600000, hash: 'SHA-256'
    }, key, 256);
    return salt + ':' + hex(bits);
  }

  function read() {
    const saved = localStorage.getItem(storage);
    const data = saved ? JSON.parse(saved) : {
      users: [{ ...initialAdmin }], requests: [], submissions: [], audit: [], catalog: structuredClone(catalog)
    };
    if (catalog.version > data.catalog.version) data.catalog = structuredClone(catalog);
    return data;
  }

  function applyLocalCatalog(updated) {
    if (updated.version >= catalog.version) {
      catalog = updated;
      renderSearch();
      elements.status.textContent = 'Catalog v' + catalog.version;
    }
  }

  function save(data) {
    localStorage.setItem(storage, JSON.stringify(data));
    if (data.catalog.version > catalog.version) applyLocalCatalog(data.catalog);
  }

  try {
    applyLocalCatalog(read().catalog);
  } catch {
    // The bundled songbook can still open when browser storage is unavailable.
  }

  const service = globalThis.createAccountService({
    read, save, secret, digest, passwordHash,
    passMatches: async (candidate, stored) => await passwordHash(candidate, stored.split(':')[0]) === stored,
    equal: (left, right) => left === right
  });
  const exclusive = task => typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request(storage, task) : task();
  const request = (...args) => exclusive(() => service(...args));
  request.installCatalog = rows => exclusive(() => {
    const data = read();
    const imported = planCatalogImport(rows, data.catalog);
    if (imported.added) {
      data.catalog = imported.catalog;
      save(data);
      applyLocalCatalog(data.catalog);
    }
    return imported;
  });
  return request;
}

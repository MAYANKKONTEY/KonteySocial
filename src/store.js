/*
 * Local storage for the extension.
 *
 * - Planner posts (drafts, scheduled, history) live in IndexedDB on instagram.com, because they
 *   hold large media Blobs. They never leave this browser.
 * - Small settings (time slots, templates, hashtag sets, follower snapshots) live in
 *   chrome.storage.local so the background worker can read them too.
 */
(() => {
  'use strict';

  const IGDU = globalThis.IGDU;

  const DB_NAME = 'igdu-planner';
  const STORE = 'posts';
  let dbPromise = null;

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          dbPromise = null;
          reject(req.error || new Error('Could not open local storage.'));
        };
      });
    }
    return dbPromise;
  }

  async function tx(mode, fn) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const store = t.objectStore(STORE);
      let result;
      const req = fn(store);
      if (req) req.onsuccess = () => (result = req.result);
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Storage write was aborted (disk full?).'));
    });
  }

  const posts = {
    put: (rec) => tx('readwrite', (s) => s.put({ ...rec, updatedAt: Date.now() })),
    get: (id) => tx('readonly', (s) => s.get(id)),
    all: async () => (await tx('readonly', (s) => s.getAll())) || [],
    remove: (id) => tx('readwrite', (s) => s.delete(id)),
    /** Read-modify-write in one transaction. fn(rec) returns the new record (or null to skip). */
    async update(id, fn) {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const t = db.transaction(STORE, 'readwrite');
        const s = t.objectStore(STORE);
        let out = null;
        const req = s.get(id);
        req.onsuccess = () => {
          const next = req.result ? fn(req.result) : null;
          if (next) {
            out = { ...next, updatedAt: Date.now() };
            s.put(out);
          }
        };
        t.oncomplete = () => resolve(out);
        t.onerror = () => reject(t.error);
      });
    },
  };

  // ------------------------------------------------------------ settings

  const DEFAULTS = {
    slots: ['09:00', '13:00', '18:00'],
    hideSponsored: false,
    hideSuggested: false,
    templates: [],
    hashtagSets: [],
    scheduleMirror: {},
    followerSnapshot: null,
    welcomed: false,
    musicSearchOff: 0,
  };

  async function get(key) {
    const data = await chrome.storage.local.get(key);
    return data[key] ?? structuredClone(DEFAULTS[key]);
  }

  async function set(key, value) {
    await chrome.storage.local.set({ [key]: value });
  }

  function onChange(key, fn) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && key in changes) fn(changes[key].newValue ?? structuredClone(DEFAULTS[key]));
    });
  }

  const newId = () => `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

  IGDU.store = { posts, get, set, onChange, newId, DEFAULTS };
})();

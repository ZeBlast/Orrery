// The whole library is one IndexedDB record: localStorage is too small for a long list.
const open = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('shelf', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = action(tx.objectStore('kv'));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export const load = () => run('readonly', s => s.get('state'));
export const save = state => run('readwrite', s => s.put(state, 'state'));

// Saves only if no other window has saved since this one read the library (rev is the count of saves). Answers
// { rev } when it saved, or { stored } with the other window's library when it did not, so the two can be combined.
export async function saveIfUnchanged(state, rev) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite'), store = tx.objectStore('kv');
    let answer;
    const get = store.get('state');
    get.onsuccess = () => {
      const stored = get.result;
      if ((stored?.rev || 0) !== rev) { answer = { stored }; return; }
      store.put({ ...state, rev: rev + 1 }, 'state');
      answer = { rev: rev + 1 };
    };
    tx.oncomplete = () => { db.close(); resolve(answer); };
    tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

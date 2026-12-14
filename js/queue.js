// Smallest offline queue (P0): a failed send stays on the phone and is retried when the app opens or the signal returns.
const DB = 'dhafra-drafts', STORE = 'drafts';

function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => res(out?.result ?? out);
    t.onerror = () => rej(t.error);
  });
}
export const saveDraft = draft => tx('readwrite', s => s.put(draft));
export const dropDraft = id => tx('readwrite', s => s.delete(id));
export const allDrafts = () => tx('readonly', s => s.getAll());

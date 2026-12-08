// Local persistence: the current draft in IndexedDB (survives refreshes), custom presets in localStorage. Nothing leaves the device.
const DB = 'myhypic', STORE = 'kv'
let dbP = null
function db() {
  if (dbP) return dbP
  dbP = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new Error('no IndexedDB'))
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
  }).catch(e => { dbP = null; throw e })
  return dbP
}
const tx = (mode, fn) => db().then(d => new Promise((res, rej) => { const t = d.transaction(STORE, mode), s = t.objectStore(STORE), q = fn(s); t.oncomplete = () => res(q?.result); t.onerror = t.onabort = () => rej(t.error) }))
export const putDraft = draft => tx('readwrite', s => s.put(draft, 'draft')).catch(() => {})
export const getDraft = () => tx('readonly', s => s.get('draft')).catch(() => null)
export const clearDraft = () => tx('readwrite', s => s.delete('draft')).catch(() => {})

const KEY = 'myhypic.presets'
export function loadPresets() { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } }
export function savePresets(list) { try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { /* storage full or blocked */ } }

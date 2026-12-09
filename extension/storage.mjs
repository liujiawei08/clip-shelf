import { clipPrefix, normalizeClip } from './clips.mjs';

function exclusive(operation) {
  // The toolbar popup and library can both update the same browser storage.
  return navigator.locks.request('clipshelf-storage', operation);
}

export async function readClips() {
  const data = await chrome.storage.local.get(null);
  return Object.entries(data).flatMap(([key, value]) => {
    const clip = key.startsWith(clipPrefix) ? normalizeClip(value) : null;
    return clip ? [{ key, ...clip }] : [];
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function watchClips(listener) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some(key => key.startsWith(clipPrefix))) {
      listener();
    }
  });
}

export function saveClip(value) {
  const clip = normalizeClip({ ...value, createdAt: new Date().toISOString() });
  if (!clip) throw new Error('无效的摘录。');
  return exclusive(() => chrome.storage.local.set({ [clipPrefix + crypto.randomUUID()]: clip }));
}

export function updateClip(key, changes) {
  return exclusive(async () => {
    const existing = normalizeClip((await chrome.storage.local.get(key))[key]);
    if (!existing) throw new Error('这条摘录已被删除。');
    const revised = normalizeClip({ ...existing, ...changes });
    if (!revised) throw new Error('无效的摘录。');
    await chrome.storage.local.set({ [key]: revised });
  });
}

export function removeClip(key) {
  return exclusive(() => chrome.storage.local.remove(key));
}

export function mergeBackup(clips) {
  return exclusive(async () => {
    const existing = await chrome.storage.local.get(clips.map(clip => clip.key));
    const additions = Object.fromEntries(clips.flatMap(({ key, ...clip }) =>
      Object.hasOwn(existing, key) ? [] : [[key, clip]]
    ));
    await chrome.storage.local.set(additions);
    return Object.keys(additions).length;
  });
}

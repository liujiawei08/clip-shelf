export const clipPrefix = 'clip:';
export const selectionLimit = 20000;
const backupFormat = 'clipshelf-backup';
const backupVersion = 1;
const clipKey = /^clip:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function webUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    url.username = '';
    url.password = '';
    return url;
  } catch {
    return null;
  }
}

export function preview(value, limit = 115) {
  // Avoid cutting a surrogate pair when truncating CJK and emoji selections.
  const characters = Array.from(value);
  return characters.length > limit ? characters.slice(0, limit).join('') + '…' : value;
}

export function matches(clip, query) {
  const fields = [clip.title, clip.url, clip.text, clip.note, ...(clip.tags ?? [])].join('\n').toLocaleLowerCase();
  return query.trim().toLocaleLowerCase().split(/\s+/).every(word => fields.includes(word));
}

export function parseTags(value) {
  const tags = new Map();
  for (const tag of value.split(/[,，、\n]/).map(part => part.trim()).filter(Boolean)) {
    if (tag.length > 40) throw new Error('单个标签最多 40 个字符。');
    const key = tag.toLocaleLowerCase();
    if (!tags.has(key)) tags.set(key, tag);
  }
  if (tags.size > 12) throw new Error('每条摘录最多 12 个标签。');
  return [...tags.values()];
}

export function normalizeClip(value) {
  const url = webUrl(value?.url);
  if (!url || typeof value.title !== 'string' || typeof value.text !== 'string'
    || typeof value.createdAt !== 'string' || !Number.isFinite(Date.parse(value.createdAt))
    || value.text.length > selectionLimit) return null;

  const tags = Array.isArray(value.tags) ? value.tags : [];
  if (tags.some(tag => typeof tag !== 'string')) return null;
  try {
    return {
      title: value.title.trim() || url.hostname,
      url: url.href,
      text: value.text,
      createdAt: new Date(value.createdAt).toISOString(),
      tags: parseTags(tags.join(',')),
      note: typeof value.note === 'string' ? value.note.slice(0, 4000) : '',
      pinned: value.pinned === true,
    };
  } catch {
    return null;
  }
}

export function backupToJson(clips) {
  return JSON.stringify({ format: backupFormat, version: backupVersion, clips }, null, 2);
}

export function parseBackup(text) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error('文件不是有效的 JSON。');
  }
  if (backup?.format !== backupFormat || backup.version !== backupVersion || !Array.isArray(backup.clips)) {
    throw new Error('请选择网页摘录导出的 JSON 备份。');
  }
  const clips = new Map();
  for (const entry of backup.clips) {
    const clip = normalizeClip(entry);
    if (!clip || typeof entry.key !== 'string' || !clipKey.test(entry.key)) {
      throw new Error('备份含有无效摘录，导入已取消。');
    }
    if (clips.has(entry.key)) throw new Error('备份含有重复编号，导入已取消。');
    clips.set(entry.key, { key: entry.key, ...clip });
  }
  return [...clips.values()];
}

function escapeMarkdown(value) {
  return value.replace(/[\\`*_{}\[\]()#+\-.!|>~<>&]/g, '\\$&');
}

export function markdown(clips) {
  const entries = clips.map(clip => {
    const title = escapeMarkdown(clip.title.replace(/\s+/g, ' '));
    const url = webUrl(clip.url);
    const destination = url?.href.replace(/</g, '%3C').replace(/>/g, '%3E');
    const source = destination ? `[打开原网页](<${destination}>)` : '';
    const date = clip.createdAt.slice(0, 10);
    const quote = clip.text && clip.text.split(/\r\n?|\n/).map(line => '> ' + escapeMarkdown(line)).join('\n');
    const tags = clip.tags?.length ? '标签：' + clip.tags.map(escapeMarkdown).join('、') : '';
    const note = clip.note ? '备注：' + escapeMarkdown(clip.note) : '';
    const star = clip.pinned ? ' · ★' : '';
    return [`## ${title}`, [source, date].filter(Boolean).join(' · ') + star, tags, quote, note].filter(Boolean).join('\n\n');
  });
  return ['# 网页摘录', ...entries].join('\n\n') + '\n';
}

export function downloadText(text, extension, mediaType) {
  const url = URL.createObjectURL(new Blob([text], { type: mediaType + ';charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `clipshelf-${new Date().toISOString().slice(0, 10)}.${extension}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

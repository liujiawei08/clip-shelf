export const clipPrefix = 'clip:';
export const selectionLimit = 20000;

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
  const fields = [clip.title, clip.url, clip.text].join('\n').toLocaleLowerCase();
  return query.trim().toLocaleLowerCase().split(/\s+/).every(word => fields.includes(word));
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
    const quote = clip.text.split(/\r\n?|\n/).map(line => '> ' + escapeMarkdown(line)).join('\n');
    return [`## ${title}`, [source, date].filter(Boolean).join(' · '), quote].join('\n\n');
  });
  return ['# 网页摘录', ...entries].join('\n\n') + '\n';
}

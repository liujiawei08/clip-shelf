import { clipPrefix, markdown, matches, preview, selectionLimit, webUrl } from './clips.mjs';

const capture = document.querySelector('#capture');
const selectionPreview = document.querySelector('#selection-preview');
const status = document.querySelector('#status');
const count = document.querySelector('#count');
const search = document.querySelector('#search');
const exportButton = document.querySelector('#export');
const empty = document.querySelector('#empty');
const list = document.querySelector('#clips');
const template = document.querySelector('#clip-template');
const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' });
let clips = [];
let pendingClip = null;
let refreshVersion = 0;

function report(message, error = false) {
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

function pageSelection(limit) {
  const selectedText = window.getSelection()?.toString().trim() ?? '';
  return {
    title: document.title,
    url: location.href,
    text: selectedText.slice(0, limit + 1),
  };
}

async function readSelection() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id == null || !webUrl(tab.url)) {
      selectionPreview.textContent = '请切换到普通网页，然后选中文字。';
      return;
    }

    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: pageSelection,
      args: [selectionLimit],
    });
    const selected = injection?.result;
    const url = webUrl(selected?.url);
    if (!url) throw new Error('Missing page URL');
    if (!selected.text) {
      selectionPreview.textContent = '先在网页中选中文字，再打开扩展。';
      return;
    }
    if (selected.text.length > selectionLimit) {
      selectionPreview.textContent = '选中的内容过长，请缩短选区后重试。';
      return;
    }
    pendingClip = { title: selected.title.trim() || url.hostname, url: url.href, text: selected.text };
    selectionPreview.textContent = preview(selected.text, 145);
    capture.disabled = false;
  } catch {
    selectionPreview.textContent = '浏览器限制了此页面的访问，无法读取选区。';
  }
}

function renderLibrary() {
  const visible = clips.filter(clip => matches(clip, search.value));
  list.replaceChildren();
  count.textContent = search.value.trim() ? `${visible.length}/${clips.length}` : clips.length;
  exportButton.disabled = clips.length === 0;
  empty.hidden = visible.length > 0;
  empty.textContent = clips.length ? '没有匹配的摘录。' : '保存的摘录会出现在这里。';
  for (const clip of visible) {
    const row = template.content.firstElementChild.cloneNode(true);
    const source = row.querySelector('.source');
    source.textContent = clip.title;
    source.title = clip.url;
    source.href = webUrl(clip.url).href;
    const time = row.querySelector('time');
    time.dateTime = clip.createdAt;
    time.textContent = dateFormat.format(new Date(clip.createdAt));
    row.querySelector('.excerpt').textContent = clip.text;
    row.querySelector('.teaser').textContent = preview(clip.text);
    row.querySelector('.copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(clip.text);
        report('已复制摘录。');
      } catch {
        report('无法写入剪贴板，可以展开摘录后手动复制。', true);
      }
    });
    row.querySelector('.delete').addEventListener('click', async () => {
      if (!window.confirm('删除这条摘录？')) return;
      try {
        await chrome.storage.local.remove(clip.key);
        report('已删除摘录。');
      } catch {
        report('删除失败，请重试。', true);
      }
    });
    list.append(row);
  }
}

async function refreshLibrary() {
  const revision = ++refreshVersion;
  try {
    const stored = await chrome.storage.local.get(null);
    if (revision !== refreshVersion) return;
    clips = Object.entries(stored)
      .filter(([key, clip]) => key.startsWith(clipPrefix) && webUrl(clip?.url)
        && typeof clip.title === 'string' && typeof clip.text === 'string'
        && Number.isFinite(Date.parse(clip.createdAt)))
      .map(([key, clip]) => ({ ...clip, key }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    renderLibrary();
  } catch {
    if (revision === refreshVersion) report('无法读取本地摘录，请重新打开扩展。', true);
  }
}

capture.addEventListener('click', async () => {
  if (!pendingClip || capture.disabled) return;
  capture.disabled = true;
  try {
    const key = clipPrefix + crypto.randomUUID();
    await chrome.storage.local.set({ [key]: { ...pendingClip, createdAt: new Date().toISOString() } });
    pendingClip = null;
    capture.textContent = '已保存';
    report('摘录与出处已保存。');
  } catch {
    capture.disabled = false;
    report('保存失败，请检查浏览器存储空间后重试。', true);
  }
});

search.addEventListener('input', renderLibrary);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some(key => key.startsWith(clipPrefix))) {
    void refreshLibrary();
  }
});

exportButton.addEventListener('click', () => {
  const blob = new Blob([markdown(clips)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const download = document.createElement('a');
  download.href = url;
  download.download = `clipshelf-${new Date().toISOString().slice(0, 10)}.md`;
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
});

void readSelection();
void refreshLibrary();

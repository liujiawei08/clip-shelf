import { downloadText, markdown, matches, preview, selectionLimit, webUrl } from './clips.mjs';
import { readClips, removeClip, saveClip, watchClips } from './storage.mjs';

const capture = document.querySelector('#capture');
const bookmark = document.querySelector('#bookmark');
const openLibrary = document.querySelector('#open-library');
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
let pendingPage = null;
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
    const tabUrl = webUrl(tab?.url);
    if (tab?.id == null || !tabUrl) {
      selectionPreview.textContent = '请切换到普通网页，然后选中文字。';
      return;
    }
    pendingPage = { title: tab.title?.trim() || tabUrl.hostname, url: tabUrl.href, text: '' };

    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: pageSelection,
      args: [selectionLimit],
    });
    const selected = injection?.result;
    const url = webUrl(selected?.url);
    if (!url) throw new Error('Missing page URL');
    pendingPage = { title: selected.title.trim() || url.hostname, url: url.href, text: '' };
    if (!selected.text) {
      selectionPreview.textContent = '先在网页中选中文字，或直接保存当前链接。';
      return;
    }
    if (selected.text.length > selectionLimit) {
      selectionPreview.textContent = '选中的内容过长，请缩短选区后重试。';
      return;
    }
    pendingClip = { ...pendingPage, text: selected.text };
    selectionPreview.textContent = preview(selected.text, 145);
    capture.disabled = false;
  } catch {
    selectionPreview.textContent = '浏览器限制了此页面的访问，无法读取选区。';
  } finally {
    bookmark.disabled = !pendingPage;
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
    row.querySelector('details').hidden = !clip.text;
    row.querySelector('.teaser').textContent = clip.text ? preview(clip.text) : '仅保存网页链接';
    const copy = row.querySelector('.copy');
    copy.textContent = clip.text ? '复制文字' : '复制网址';
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(clip.text || clip.url);
        report(clip.text ? '已复制摘录。' : '已复制网址。');
      } catch {
        report('无法写入剪贴板。', true);
      }
    });
    row.querySelector('.delete').addEventListener('click', async () => {
      if (!window.confirm('删除这条摘录？')) return;
      try {
        await removeClip(clip.key);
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
    const stored = await readClips();
    if (revision !== refreshVersion) return;
    clips = stored;
    renderLibrary();
  } catch {
    if (revision === refreshVersion) report('无法读取本地摘录，请重新打开扩展。', true);
  }
}

async function captureItem(item, button) {
  if (!item || button.disabled) return;
  capture.disabled = true;
  bookmark.disabled = true;
  try {
    await saveClip(item);
    button.textContent = '已保存';
    report(item.text ? '摘录与出处已保存。' : '网页链接已保存。');
  } catch {
    capture.disabled = !pendingClip;
    bookmark.disabled = !pendingPage;
    report('保存失败，请检查浏览器存储空间后重试。', true);
  }
}

capture.addEventListener('click', () => captureItem(pendingClip, capture));
bookmark.addEventListener('click', () => captureItem(pendingPage, bookmark));
openLibrary.addEventListener('click', async () => {
  try {
    await chrome.runtime.openOptionsPage();
  } catch {
    report('无法打开资料库，请重试。', true);
  }
});

search.addEventListener('input', renderLibrary);
watchClips(refreshLibrary);
exportButton.addEventListener('click', () => downloadText(markdown(clips), 'md', 'text/markdown'));

void readSelection();
void refreshLibrary();

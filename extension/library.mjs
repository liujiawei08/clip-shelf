import { backupToJson, downloadText, markdown, matches, parseBackup, parseTags, preview } from './clips.mjs';
import { mergeBackup, readClips, removeClip, updateClip, watchClips } from './storage.mjs';

const query = document.querySelector('#query');
const tagFilter = document.querySelector('#tag');
const sort = document.querySelector('#sort');
const pinned = document.querySelector('#pinned');
const resultCount = document.querySelector('#result-count');
const results = document.querySelector('#results');
const empty = document.querySelector('#empty');
const status = document.querySelector('#status');
const exportButton = document.querySelector('#markdown');
const backupButton = document.querySelector('#backup');
const restoreButton = document.querySelector('#restore');
const backupFile = document.querySelector('#backup-file');
const resultTemplate = document.querySelector('#result-template');
const editor = document.querySelector('#editor');
const editForm = document.querySelector('#edit-form');
const titleInput = document.querySelector('#edit-title');
const tagsInput = document.querySelector('#edit-tags');
const noteInput = document.querySelector('#edit-note');
const editError = document.querySelector('#edit-error');
const saveEdit = document.querySelector('#save-edit');
const clipDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' });
let clips = [];
let visible = [];
let editingKey = null;
let loadVersion = 0;

function report(message, error = false) {
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

function refreshTags() {
  const selected = tagFilter.value;
  const tags = new Map();
  for (const clip of clips) {
    for (const tag of clip.tags) tags.set(tag.toLocaleLowerCase(), tag);
  }
  const options = [...tags].sort(([, a], [, b]) => a.localeCompare(b, 'zh-CN'));
  tagFilter.replaceChildren(new Option('全部标签', ''), ...options.map(([key, label]) => new Option(label, key)));
  if (tags.has(selected)) tagFilter.value = selected;
}

function openEditor(clip) {
  editingKey = clip.key;
  titleInput.value = clip.title;
  tagsInput.value = clip.tags.join('，');
  noteInput.value = clip.note;
  editError.textContent = '';
  editor.showModal();
  titleInput.focus();
}

function makeResult(clip) {
  const row = resultTemplate.content.firstElementChild.cloneNode(true);
  const url = new URL(clip.url);
  const source = row.querySelector('.source');
  source.href = url.href;
  source.textContent = clip.title;
  row.querySelector('.host').textContent = url.hostname;
  const time = row.querySelector('time');
  time.dateTime = clip.createdAt;
  time.textContent = clipDate.format(new Date(clip.createdAt));

  const snippet = preview(clip.text, 260);
  row.querySelector('.snippet').textContent = snippet || '仅保存了网页链接';
  const full = row.querySelector('.full');
  full.hidden = snippet === clip.text;
  full.querySelector('.full-text').textContent = clip.text;
  const note = row.querySelector('.note');
  note.hidden = !clip.note;
  note.textContent = clip.note;
  for (const tag of clip.tags) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = tag;
    button.addEventListener('click', () => {
      tagFilter.value = tag.toLocaleLowerCase();
      render();
    });
    row.querySelector('.tags').append(button);
  }

  const star = row.querySelector('.star');
  star.textContent = clip.pinned ? '★' : '☆';
  star.setAttribute('aria-pressed', String(clip.pinned));
  star.addEventListener('click', async () => {
    star.disabled = true;
    try {
      await updateClip(clip.key, { pinned: !clip.pinned });
      report(clip.pinned ? '已取消星标。' : '已加星标。');
    } catch {
      report('无法更新星标，请重试。', true);
      star.disabled = false;
    }
  });
  row.querySelector('.edit').addEventListener('click', () => openEditor(clip));
  row.querySelector('.copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(clip.text || clip.url);
      report(clip.text ? '已复制摘录。' : '已复制网址。');
    } catch {
      report('无法访问剪贴板。', true);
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
  return row;
}

function render() {
  const tag = tagFilter.value;
  visible = clips.filter(clip => matches(clip, query.value)
    && (!tag || clip.tags.some(value => value.toLocaleLowerCase() === tag))
    && (!pinned.checked || clip.pinned));
  if (sort.value === 'oldest') visible.reverse();
  resultCount.textContent = `显示 ${visible.length} 条，共 ${clips.length} 条`;
  empty.hidden = visible.length > 0;
  empty.textContent = clips.length ? '没有符合条件的摘录。' : '在网页中打开扩展，即可保存选中文字或网页链接。';
  exportButton.disabled = visible.length === 0;
  backupButton.disabled = clips.length === 0;
  results.replaceChildren(...visible.map(makeResult));
}

async function load() {
  const version = ++loadVersion;
  try {
    const records = await readClips();
    if (version !== loadVersion) return;
    clips = records;
    refreshTags();
    render();
  } catch {
    if (version === loadVersion) report('无法读取本地摘录，请重新打开资料库。', true);
  }
}

query.addEventListener('input', render);
for (const filter of [tagFilter, sort, pinned]) filter.addEventListener('change', render);
document.querySelector('#cancel-edit').addEventListener('click', () => editor.close());
editForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (saveEdit.disabled) return;
  saveEdit.disabled = true;
  try {
    const title = titleInput.value.trim();
    if (!title) throw new Error('请输入标题。');
    await updateClip(editingKey, { title, tags: parseTags(tagsInput.value), note: noteInput.value.trim() });
    editor.close();
    report('已更新摘录。');
  } catch (error) {
    editError.textContent = error.message || '无法保存修改。';
  } finally {
    saveEdit.disabled = false;
  }
});

exportButton.addEventListener('click', () => downloadText(markdown(visible), 'md', 'text/markdown'));
backupButton.addEventListener('click', () => downloadText(backupToJson(clips), 'json', 'application/json'));
restoreButton.addEventListener('click', () => backupFile.click());
backupFile.addEventListener('change', async () => {
  const file = backupFile.files[0];
  if (!file) return;
  backupFile.value = '';
  restoreButton.disabled = true;
  try {
    if (file.size > 32 * 1024 * 1024) throw new Error('备份文件超过 32 MB。');
    const imported = parseBackup(await file.text());
    const added = await mergeBackup(imported);
    report(`已导入 ${added} 条，跳过 ${imported.length - added} 条已有摘录。`);
  } catch (error) {
    report(error.message || '无法导入备份。', true);
  } finally {
    restoreButton.disabled = false;
  }
});

watchClips(load);
void load();

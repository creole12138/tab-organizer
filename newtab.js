const $ = selector => document.querySelector(selector);
const cabinet = $('#tab-cabinet');
const appTabUrl = chrome.runtime.getURL('newtab.html');
const colorByGroup = {
  grey: '#787b83', blue: '#5276bd', red: '#bd5155', yellow: '#a47124',
  green: '#42815e', pink: '#bc588d', purple: '#8f68b4', cyan: '#3c8293', orange: '#ad622d'
};
let tabs = [], nativeGroups = [], folders = [], editor = null, ownTabId;
let busy = false, refreshVersion = 0, refreshTimer, toastTimer;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

function host(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname || parsed.protocol.slice(0, -1);
  } catch {
    return '其他';
  }
}

function webUrl(value) {
  const text = value.trim();
  if (!text) throw new Error('请输入网页地址。');
  const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : 'https://' + text);
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
    throw new Error('请输入有效的 HTTP 或 HTTPS 网页地址。');
  }
  return url;
}

function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) {
    const name = key(item);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  return groups;
}

function button(action, label, id = '', classes = '', description = '') {
  return '<button type="button" data-action="' + action + '" data-id="' + escapeHtml(id) +
    '" class="' + classes + '"' + (description ? ' aria-label="' + escapeHtml(description) +
    '" title="' + escapeHtml(description) + '"' : '') + '>' + label + '</button>';
}

function toast(message) {
  clearTimeout(toastTimer);
  $('#tc-toast').textContent = message;
  toastTimer = setTimeout(() => { $('#tc-toast').textContent = ''; }, 4500);
}

const appearance = $('#tc-appearance');

function applyAppearance(value) {
  const theme = value === 'light' || value === 'dark' ? value : 'system';
  document.documentElement.dataset.appearance = theme;
  appearance.value = theme;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.appearance) applyAppearance(changes.appearance.newValue);
});

chrome.storage.local.get('appearance').then(({appearance: saved}) => {
  applyAppearance(saved);
}).catch(() => {
  applyAppearance('system');
}).finally(() => {
  appearance.disabled = false;
});

appearance.addEventListener('change', async () => {
  const previous = document.documentElement.dataset.appearance;
  const next = appearance.value;
  applyAppearance(next);
  try {
    await chrome.storage.local.set({appearance: next});
  } catch {
    if (appearance.value === next) applyAppearance(previous);
    toast('无法保存外观设置。');
  }
});

function form(context, name = '') {
  let fields;
  let submit = '保存';
  if (context === 'save') {
    fields = '<label for="tc-destination">书签分组</label><select id="tc-destination">' +
      folders.map(folder => '<option value="' + escapeHtml(folder.id) + '">' +
        escapeHtml(folder.title) + '</option>').join('') +
      '<option value="new">＋ 新建书签分组…</option></select>' +
      '<label for="tc-name">新分组名称</label><input class="full" id="tc-name" maxlength="80">';
    if (!folders.length) submit = '创建并保存';
  } else if (context === 'add') {
    fields = '<label for="tc-url">网页地址</label><input class="full" id="tc-url" required inputmode="url" placeholder="https://example.com">' +
      '<label for="tc-name">书签名称（选填）</label><input class="full" id="tc-name" maxlength="200" placeholder="留空时尝试使用网页标题">';
    submit = '保存书签';
  } else {
    fields = '<label for="tc-name">分组名称</label><input class="full" id="tc-name" required maxlength="80" value="' + escapeHtml(name) + '">';
    if (context === 'new') submit = '创建';
  }
  return '<form>' + fields + '<button type="submit" class="primary">' + submit + '</button>' +
    button('cancel', '取消') + '<p class="status full" role="status"></p></form>';
}

function pageName(page) {
  const title = page.title?.trim();
  if (title && title !== page.url && !/^(https?|chrome|file):\/\//i.test(title)) return title;
  return page.url ? host(page.url) : '无标题';
}

function titleMarkup(page, live) {
  const name = escapeHtml(pageName(page));
  const domain = host(page.url);
  const initial = escapeHtml(Array.from(domain.replace(/^www\./i, ''))[0]?.toUpperCase() || '•');
  const iconUrl = new URL(chrome.runtime.getURL('/_favicon/'));
  iconUrl.searchParams.set('pageUrl', page.url || '');
  iconUrl.searchParams.set('size', '32');
  const icon = '<span class="page-icon" aria-hidden="true"><span>' + initial + '</span>' +
    (/^https?:\/\//i.test(page.url || '') ? '<img src="' + escapeHtml(iconUrl.href) +
      '" width="18" height="18" alt="" loading="lazy" decoding="async">' : '') + '</span>';
  const label = icon + '<span class="page-name">' + name + '</span>';
  return live
    ? '<button type="button" class="link pagetitle" title="' + name + '" data-action="focus-tab" data-id="' + page.id + '">' + label + '</button>'
    : '<a class="link pagetitle" href="' + escapeHtml(page.url) + '" title="' + name + '">' + label + '</a>';
}

cabinet.addEventListener('error', event => {
  if (event.target.matches?.('.page-icon img')) event.target.hidden = true;
}, true);

function pageRow(pages, live) {
  const [page] = pages;
  const saving = live && editor?.action === 'save' && editor.id === String(page.id);
  const saved = folders.some(folder => folder.children.some(book => book.url === page.url));
  const label = saved ? '已存为书签' : '存为书签';
  const save = live && /^https?:\/\//i.test(page.url || '')
    ? button('save', '<span class="bookmark-mark' + (saved ? ' saved' : '') + '" aria-hidden="true"></span>',
      page.id, 'save', label)
    : '';
  const copies = pages.length - 1;
  const clean = live && pages.length > 1
    ? button('dedupe', '−' + copies, page.id, 'clean', '关闭' + copies + '个重复页面') : '';
  const close = live
    ? button('close-tab', '×', page.id, 'remove', '关闭标签页：' + pageName(page)) : '';
  return '<div class="page" draggable="true" data-organizer-drag="' + (live ? 'tab:' : 'bookmark:') +
    escapeHtml(page.id) + '"><div class="page-line">' + titleMarkup(page, live) +
    '<div class="head-actions">' + clean + save + close + (globalThis.organizer?.pageButton(page, live) || '') +
    '</div></div>' + (saving ? form('save') : '') + '</div>';
}

function websiteCards(pages, live) {
  if (!pages.length) return '';
  const rows = Array.from(groupBy(pages, page => host(page.url)).values(), entries =>
    live ? Array.from(groupBy(entries, page => page.url || page.id).values()) : entries.map(page => [page])
  ).flat();
  return '<div class="page-grid' + (live ? ' live-pages' : '') + '">' +
    rows.map(row => pageRow(row, live)).join('') + '</div>';
}

function render() {
  $('#tc-count').textContent = tabs.length + ' 个标签页';
  $('#tc-tabs').innerHTML = Array.from(groupBy(tabs, tab => tab.groupId), ([id, entries]) => {
    const group = nativeGroups.find(value => value.id === id);
    if (!group) return '<article class="cardbox" data-organizer-drop="group:ungroup">' + websiteCards(entries, true) + '</article>';
    const title = group.title || '未命名分组';
    const edit = editor?.action === 'rename-native' && editor.id === String(id);
    return '<article class="cardbox native" data-organizer-drop="group:' + id + '" style="--group-color:' + (colorByGroup[group.color] || colorByGroup.grey) +
      '"><div class="cardhead"><div class="label"><h3>' + escapeHtml(title) +
      '</h3><p class="meta">Chrome 页签分组</p></div><div class="head-actions group-actions">' +
      (globalThis.organizer?.nativeButtons(group) || '') +
      button('rename-native', '✎', id, 'rename', '编辑分组名称：' + title) + '</div></div>' +
      (edit ? form('rename-native', group.title) : '') + websiteCards(entries, true) + '</article>';
  }).join('') || '<article class="cardbox empty">目前没有其他打开的标签页。</article>';
  $('#tc-book-count').textContent = folders.reduce((sum, folder) => sum + folder.children.length, 0) +
    ' 个书签 · ' + folders.length + ' 个分组';
  $('#tc-create').innerHTML = editor?.action === 'new' ? form('new') : '';
  const visibleFolders = globalThis.organizer?.visibleFolders() || folders;
  $('#tc-books').innerHTML = visibleFolders.map(folder => {
    const edit = editor?.id === folder.id && ['add', 'rename-folder'].includes(editor.action);
    const color = globalThis.organizer?.folderColor(folder.id);
    return '<article class="cardbox' + (color ? ' folder-accent" style="--group-color:' + color : '') +
      '" draggable="true" data-organizer-drag="folder:' + escapeHtml(folder.id) +
      '" data-organizer-drop="folder:' + escapeHtml(folder.id) + '"><div class="cardhead"><div class="label"><h3>' + escapeHtml(folder.title) +
      '</h3></div><div class="head-actions">' + button('add', '＋ 添加书签', folder.id, 'add') +
      (globalThis.organizer?.folderButtons(folder) || '') +
      button('rename-folder', '✎', folder.id, 'rename', '编辑分组名称：' + folder.title) +
      button('delete-folder', '×', folder.id, 'remove', '删除书签分组：' + folder.title) +
      '</div></div>' + (edit ? form(editor.action, folder.title) : '') +
      (globalThis.organizer?.folderDetails(folder) || '') +
      (websiteCards(folder.children, false) || (!edit ? '<p class="empty">分组里还没有书签。</p>' : '')) + '</article>';
  }).join('');
  globalThis.organizer?.afterRender();
  updateDestination();
}

function updateDestination() {
  const select = $('#tc-destination');
  if (!select) return;
  const create = select.value === 'new';
  const field = $('#tc-name');
  field.hidden = field.disabled = !create;
  field.required = create;
  $('[for="tc-name"]').hidden = !create;
  select.form.querySelector('[type="submit"]').textContent = create ? '创建并保存' : '保存';
}

async function shelfId(create = false) {
  const {shelfFolderId} = await chrome.storage.local.get('shelfFolderId');
  if (shelfFolderId) {
    const nodes = await chrome.bookmarks.get(shelfFolderId).catch(() => []);
    if (nodes[0] && !nodes[0].url) return nodes[0].id;
  }
  if (!create) return null;
  const folder = await chrome.bookmarks.create({title: 'tab-organizer'});
  await chrome.storage.local.set({shelfFolderId: folder.id});
  return folder.id;
}

async function readFolders() {
  const shelf = await shelfId();
  if (!shelf) return [];
  const [root] = await chrome.bookmarks.getSubTree(shelf).catch(() => []);
  return (root?.children || []).filter(node => !node.url).map(folder => ({
    ...folder, children: (folder.children || []).filter(book => /^https?:\/\//i.test(book.url || ''))
  }));
}

async function refresh(preserveEditor = false) {
  const version = ++refreshVersion;
  const snapshot = await Promise.all([
    chrome.tabs.query({windowType: 'normal'}),
    chrome.tabGroups.query({}),
    readFolders()
  ]);
  if (version !== refreshVersion || (editor && !preserveEditor) || busy) return;
  const fields = editor ? Array.from(cabinet.querySelectorAll('form input, form select')) : [];
  const draft = fields.map(field => ({id: field.id, value: field.value, focused: field === document.activeElement}));
  tabs = snapshot[0].filter(isOrganizerTabCandidate);
  nativeGroups = snapshot[1];
  folders = snapshot[2];
  render();
  for (const {id, value} of draft) {
    const field = document.getElementById(id);
    if (!field) continue;
    if (field.tagName === 'SELECT' && !Array.from(field.options).some(option => option.value === value)) continue;
    field.value = value;
  }
  updateDestination();
  const focusedField = draft.find(field => field.focused);
  if (focusedField) document.getElementById(focusedField.id)?.focus({preventScroll: true});
}

function isOrganizerTabCandidate(tab) {
  return !tab.incognito && tab.id !== ownTabId &&
    !tab.url?.startsWith(appTabUrl) && !tab.pendingUrl?.startsWith(appTabUrl) && tab.url !== 'chrome://newtab/';
}

function queueRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => refresh().catch(() => toast('暂时无法刷新标签页和书签。')), 120);
}

let litCard;
let lightFrame = 0;
let lightX, lightY;

function clearSpotlight() {
  if (lightFrame) cancelAnimationFrame(lightFrame);
  lightFrame = 0;
  litCard?.removeAttribute('data-spotlight');
  litCard = null;
}

cabinet.addEventListener('pointermove', event => {
  if (event.pointerType !== 'mouse') return;
  const card = event.target.closest('.cardbox');
  if (card !== litCard) clearSpotlight();
  if (!card) return;
  litCard = card;
  lightX = event.clientX;
  lightY = event.clientY;
  if (lightFrame) return;
  lightFrame = requestAnimationFrame(() => {
    lightFrame = 0;
    if (!litCard?.isConnected) return;
    const bounds = litCard.getBoundingClientRect();
    litCard.style.setProperty('--tc-light-x', (lightX - bounds.left) + 'px');
    litCard.style.setProperty('--tc-light-y', (lightY - bounds.top) + 'px');
    litCard.setAttribute('data-spotlight', '');
  });
}, {passive: true});

cabinet.addEventListener('pointerleave', clearSpotlight);
window.addEventListener('blur', clearSpotlight);

async function focusTab(id) {
  const tab = await chrome.tabs.get(Number(id));
  await chrome.tabs.update(tab.id, {active: true});
  await chrome.windows.update(tab.windowId, {focused: true});
}

async function closeTab(id) {
  const selected = tabs.find(tab => String(tab.id) === id);
  const current = await chrome.tabs.get(Number(id)).catch(() => null);
  if (!selected || !current || current.incognito || current.url !== selected.url) {
    throw new Error('标签页已变化，请重试。');
  }
  await chrome.tabs.remove(current.id);
  if (editor?.action === 'save' && editor.id === id) editor = null;
  return '已关闭标签页。';
}

async function deleteFolder(id) {
  return navigator.locks.request('tab-organizer-bookmarks', async () => {
    const shelf = await shelfId();
    const [folder] = await chrome.bookmarks.get(id).catch(() => []);
    if (!shelf || !folder || folder.url || folder.parentId !== shelf) {
      throw new Error('书签分组已变化，请重试。');
    }
    const children = await chrome.bookmarks.getChildren(id);
    if (children.length) {
      if (!window.confirm('删除「' + folder.title + '」及其中的所有书签？')) return '';
      await chrome.bookmarks.removeTree(id);
    } else {
      await chrome.bookmarks.remove(id);
    }
    if (editor?.id === id && ['add', 'rename-folder'].includes(editor.action)) editor = null;
    return '已删除书签分组「' + folder.title + '」。';
  });
}

async function removeDuplicates(id) {
  const selected = tabs.find(tab => String(tab.id) === id);
  if (!selected?.url) return 0;
  const same = tab => tab.url === selected.url && !tab.pendingUrl && !tab.incognito &&
    tab.groupId === selected.groupId;
  const current = (await chrome.tabs.query({windowType: 'normal'})).filter(same);
  current.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
    Number(Boolean(b.active)) - Number(Boolean(a.active)) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const [keep, ...duplicates] = current;
  let closed = 0;
  for (const duplicate of duplicates) {
    const fresh = await Promise.all([keep, duplicate].map(tab => chrome.tabs.get(tab.id).catch(() => null)));
    if (!fresh[0] || !same(fresh[0])) break;
    if (!fresh[1] || !same(fresh[1])) continue;
    try {
      await chrome.tabs.remove(duplicate.id);
      closed++;
    } catch {
      // Chrome can close or move a tab while this action is in progress.
    }
  }
  return closed;
}

function nameOf(field) {
  const name = field.value.trim();
  if (!name) throw new Error('请输入分组名称。');
  return name;
}

async function verifyName(parentId, name, except = '') {
  const children = await chrome.bookmarks.getChildren(parentId);
  if (children.some(node => !node.url && node.title === name && node.id !== except)) {
    throw new Error('已有同名书签分组。');
  }
}

async function saveBookmark(parentId, url, title) {
  const items = await chrome.bookmarks.getChildren(parentId);
  if (items.some(node => node.url === url)) return false;
  await chrome.bookmarks.create({parentId, title, url});
  return true;
}

async function lookupTitle(url) {
  const open = tabs.find(tab => tab.url === url.href);
  if (open?.title) return open.title;
  const previous = folders.flatMap(folder => folder.children).find(book => book.url === url.href);
  if (previous?.title) return previous.title;
  const origins = [url.protocol + '//' + url.hostname + '/*'];
  // Request access only for this site, while the save click is still active.
  const allowed = await chrome.permissions.request({origins}).catch(() => false);
  if (!allowed) return url.hostname;
  try {
    const response = await fetch(url.href, {
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(3500)
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return url.hostname;
    // The title is normally in the head. Read a bounded preview and parse it as plain text.
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let preview = '';
    while (preview.length < 65536) {
      const {value, done} = await reader.read();
      if (done) break;
      preview += decoder.decode(value, {stream: true});
      const match = preview.match(/<title\b[^>]*>([^<]*)<\/title\s*>/i);
      if (match) {
        const title = document.createElement('textarea');
        title.innerHTML = match[1];
        return title.value.replace(/\s+/g, ' ').trim().slice(0, 200) || url.hostname;
      }
      if (/<\/head\s*>/i.test(preview)) break;
    }
    return url.hostname;
  } catch {
    return url.hostname;
  }
}

async function submit(formElement, context) {
  const {action, id} = context;
  const nameField = formElement.querySelector('#tc-name');

  if (action === 'rename-native') {
    await chrome.tabGroups.update(Number(id), {title: nameOf(nameField)});
    return '已更新 Chrome 页签分组名称。';
  }
  if (action === 'add') {
    let url;
    try {
      url = webUrl(formElement.querySelector('#tc-url').value);
    } catch {
      throw new Error('请输入有效的 HTTP 或 HTTPS 网页地址。');
    }
    const title = nameField.value.trim() || await lookupTitle(url);
    const saved = await navigator.locks.request('tab-organizer-bookmarks', () => saveBookmark(id, url.href, title));
    return saved ? '已添加书签。' : '该书签已在此分组中。';
  }

  return navigator.locks.request('tab-organizer-bookmarks', async () => {
    const shelf = await shelfId(true);
    if (action === 'new' || action === 'rename-folder') {
      const name = nameOf(nameField);
      await verifyName(shelf, name, action === 'rename-folder' ? id : '');
      if (action === 'new') await chrome.bookmarks.create({parentId: shelf, title: name});
      else await chrome.bookmarks.update(id, {title: name});
      return action === 'new' ? '已创建书签分组。' : '已更新书签分组名称。';
    }

    const tab = await chrome.tabs.get(Number(id));
    const url = webUrl(tab.url ?? '').href;
    let destination = formElement.querySelector('#tc-destination').value;
    if (destination === 'new') {
      const name = nameOf(nameField);
      await verifyName(shelf, name);
      const folder = await chrome.bookmarks.create({parentId: shelf, title: name});
      try {
        await saveBookmark(folder.id, url, tab.title || host(url));
      } catch (error) {
        const items = await chrome.bookmarks.getChildren(folder.id).catch(() => null);
        if (items && !items.length) await chrome.bookmarks.remove(folder.id).catch(() => {});
        throw error;
      }
      return '已创建「' + name + '」并保存书签。';
    }
    const saved = await saveBookmark(destination, url, tab.title || host(url));
    return saved ? '已存为书签。' : '该书签已在此分组中。';
  });
}

cabinet.addEventListener('click', async event => {
  const control = event.target.closest('[data-action]');
  if (!control || busy) return;
  const {action, id} = control.dataset;
  if (action === 'close-tab' || action === 'delete-folder') {
    busy = true;
    control.disabled = true;
    try {
      const message = await (action === 'close-tab' ? closeTab(id) : deleteFolder(id));
      if (message) toast(message);
    } catch (error) {
      toast(error.message || '操作未完成，请重试。');
    } finally {
      control.disabled = false;
      busy = false;
      await refresh(true).catch(queueRefresh);
    }
    return;
  }
  if (action === 'focus-tab' || action === 'dedupe') {
    busy = true;
    control.disabled = true;
    let closed;
    try {
      if (action === 'focus-tab') await focusTab(id);
      else {
        editor = null;
        closed = await removeDuplicates(id);
      }
    } catch {
      toast('标签页已变化，请刷新后重试。');
    } finally {
      control.disabled = false;
      busy = false;
      if (closed !== undefined) {
        await refresh().catch(queueRefresh);
        toast(closed ? '已关闭' + closed + '个重复页面，保留了 1 个。' : '标签页已变化，没有需要关闭的副本。');
      } else queueRefresh();
    }
    return;
  }
  if (action === 'cancel') {
    editor = null;
    render();
    queueRefresh();
    return;
  }
  editor = {action, id};
  render();
  ($('#tc-destination') || $('#tc-url') || $('#tc-name'))?.focus();
});

cabinet.addEventListener('change', event => {
  if (event.target.id !== 'tc-destination') return;
  updateDestination();
  if (event.target.value === 'new') $('#tc-name').focus();
});

cabinet.addEventListener('submit', async event => {
  if (event.target.closest('#tc-organizer-dialog')) return;
  event.preventDefault();
  if (busy || !editor) return;
  busy = true;
  const formElement = event.target;
  const controls = Array.from(formElement.querySelectorAll('button'));
  const status = formElement.querySelector('.status');
  controls.forEach(control => { control.disabled = true; });
  status.textContent = '';
  try {
    const message = await submit(formElement, editor);
    editor = null;
    toast(message);
  } catch (error) {
    status.textContent = error.message || '暂时无法保存，请重试。';
  } finally {
    busy = false;
    controls.forEach(control => { control.disabled = false; });
    if (!editor) {
      render();
      queueRefresh();
    }
  }
});

for (const event of [
  chrome.tabs.onCreated, chrome.tabs.onRemoved, chrome.tabs.onUpdated,
  chrome.tabs.onAttached, chrome.tabs.onDetached,
  chrome.tabGroups.onCreated, chrome.tabGroups.onUpdated, chrome.tabGroups.onRemoved,
  chrome.bookmarks.onCreated, chrome.bookmarks.onChanged, chrome.bookmarks.onRemoved, chrome.bookmarks.onMoved
]) {
  event.addListener(queueRefresh);
}

chrome.tabs.getCurrent().then(tab => {
  ownTabId = tab?.id;
  return refresh();
}).catch(() => toast('暂时无法读取标签页和书签。'));

(() => {
  const dialog = $('#tc-organizer-dialog');
  const content = $('#tc-dialog-content');
  const status = $('#tc-dialog-status');
  const keys = organizerKeys;
  const defaults = {[keys.sessions]: [], [keys.spaces]: [], [keys.meta]: {}, [keys.next]: [],
    [keys.shortcuts]: [], [keys.view]: {space: '', tag: '', starred: false, sort: 'custom', layout: 'list', compact: false}};
  const colorNames = {grey:'灰色', blue:'蓝色', red:'红色', yellow:'黄色', green:'绿色', pink:'粉色', purple:'紫色', cyan:'青色', orange:'橙色'};
  const ungrouped = -1;
  let state = {...defaults}, screen = '', currentId = '', submitting = false, privacy = false;
  let searchSequence = 0, dragSource = '', dropTarget, dialogOpener;
  const e = escapeHtml;

  function tool(action, label, id = '', description = '', pressed) {
    const aria = description ? ' aria-label="' + e(description) + '" title="' + e(description) + '"' : '';
    const toggle = pressed === undefined ? '' : ' aria-pressed="' + Boolean(pressed) + '"';
    return '<button type="button" data-tool="' + action + '" data-tool-id="' + e(id) + '"' + aria + toggle + '>' + label + '</button>';
  }

  const option = (value, label, selected) => '<option value="' + e(value) + '"' + (String(value) === String(selected) ? ' selected' : '') + '>' + e(label) + '</option>';
  const list = rows => '<div class="tool-list">' + rows.join('') + '</div>';
  const row = (label, details = '', actions = '') => '<div class="tool-row"><span class="tool-label">' + e(label) +
    (details ? '<small>' + e(details) + '</small>' : '') + '</span>' + actions + '</div>';
  const field = (label, control) => '<label class="tool-field"><span>' + e(label) + '</span>' + control + '</label>';
  const form = (body, label = '保存') => '<form>' + body + '<button type="submit" class="primary">' + label + '</button></form>';
  const colorOptions = current => Object.entries(colorNames).map(([id, label]) => option(id, label, current)).join('');
  const meta = id => state[keys.meta][id] || {};
  const bookmark = id => folders.flatMap(folder => folder.children).find(item => item.id === id);
  const folderOf = id => folders.find(folder => folder.id === id);
  const nativeGroup = id => nativeGroups.find(group => String(group.id) === id);
  const editableUrl = url => /^https?:\/\//i.test(url || '');
  const safeWeb = url => editableUrl(restorableUrl(url)) ? restorableUrl(url) : '';
  const liveTab = id => tabs.find(tab => String(tab.id) === id);
  const windowOptions = (selected, withAll = false) => {
    const windows = [...groupBy(tabs, tab => tab.windowId)];
    return (withAll ? option('', '所有窗口', selected) : '') +
      windows.map(([id, items], index) => option(id, '窗口 ' + (index + 1) + ' · ' + items.length + ' 个标签页', selected)).join('');
  };
  const folderOptions = (selected = '', exclude = '') => folders.filter(folder => folder.id !== exclude)
    .map(folder => option(folder.id, folder.title, selected)).join('');

  function setScreen(name, title, markup) {
    screen = name;
    $('#tc-dialog-title').textContent = title;
    content.innerHTML = markup;
    status.textContent = '';
    if (!dialog.open) {
      dialogOpener = document.activeElement;
      dialog.showModal();
    }
    content.querySelector('input:not([type="checkbox"],[type="radio"]), select, textarea')?.focus();
  }

  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    screen = '';
    searchSequence++;
    if (dialogOpener?.isConnected) dialogOpener.focus();
  });

  const filterView = () => ({...defaults[keys.view], ...state[keys.view]});
  function visibleFolders() {
    const view = filterView();
    const displayed = folders.filter(folder => (!view.space || (meta(folder.id).space || '') === view.space) &&
      (!view.tag || (meta(folder.id).tags || []).includes(view.tag)) && (!view.starred || meta(folder.id).starred));
    if (view.sort === 'name') displayed.sort((a,b) => a.title.localeCompare(b.title, 'zh-CN'));
    if (view.sort === 'recent') displayed.sort((a,b) => (b.dateAdded || 0) - (a.dateAdded || 0));
    return displayed;
  }

  function afterRender() {
    const view = filterView();
    $('#tc-books').dataset.layout = view.layout;
    $('#tc-books').dataset.compact = view.compact;
    if (folders.length && !visibleFolders().length) {
      $('#tc-books').innerHTML = '<p class="empty">当前筛选下没有书签分组。</p>';
    }
    $('#tc-tabs').inert = privacy;
    for (const action of ['manage-tabs','save-session']) {
      cabinet.querySelector('.header-actions [data-tool="' + action + '"]').hidden = privacy;
    }
    let notice = $('#tc-privacy-message');
    if (privacy && !notice) {
      notice = document.createElement('p');
      notice.id = 'tc-privacy-message';
      notice.className = 'privacy-message';
      notice.textContent = '打开的标签页已隐藏。';
      $('#tc-tabs').after(notice);
    } else if (!privacy) notice?.remove();
    cabinet.querySelector('[data-tool="privacy"]').setAttribute('aria-pressed', privacy);
  }

  function folderDetails(folder) {
    const info = meta(folder.id);
    const space = state[keys.spaces].find(item => item.id === info.space)?.name;
    const tagLine = [space, ...(info.tags || [])].filter(Boolean).join(' · ');
    const lines = (info.note || '').split('\n');
    const note = lines.filter(line => !/^\s*- \[[ xX]\] /.test(line)).join('\n').trim();
    const tasks = lines.flatMap((line, index) => {
      const task = line.match(/^\s*- \[([ xX])\] (.*)$/);
      return task ? ['<li>' + tool('toggle-note', (task[1] === ' ' ? '☐ ' : '☑ ') + e(task[2]), folder.id + ':' + index, '', task[1] !== ' ') + '</li>'] : [];
    });
    return (tagLine ? '<p class="meta">' + e(tagLine) + '</p>' : '') +
      (note ? '<p class="folder-note">' + e(note) + '</p>' : '') +
      (tasks.length ? '<ul class="folder-checklist">' + tasks.join('') + '</ul>' : '');
  }

  globalThis.organizer = {
    visibleFolders, afterRender, folderDetails,
    folderColor: id => Object.hasOwn(colorByGroup, meta(id).color) ? colorByGroup[meta(id).color] : '',
    pageButton: (page, live) => tool(live ? 'tab-options' : 'bookmark-options', '⋯', page.id, '更多操作'),
    nativeButtons: group => tool('save-group', '保存会话', group.id) + tool('native-options', '⋯', group.id, '管理 Chrome 分组'),
    folderButtons: folder => tool('star-folder', meta(folder.id).starred ? '★' : '☆', folder.id, '星标书签分组', meta(folder.id).starred) +
      tool('folder-options', '⋯', folder.id, '管理书签分组')
  };

  function sessionScreen() {
    const cards = state[keys.sessions].map(item => row(item.title,
      item.tabs.length + ' 个标签页 · ' + new Date(item.created).toLocaleString('zh-CN'),
      tool('restore-session', '恢复到新窗口', item.id) + tool('rename-session', '改名', item.id) +
      tool('delete-session', '删除', item.id)));
    setScreen('sessions','已保存的会话', tool('save-session','＋ 保存会话') + (cards.length ? list(cards) : '<p>还没有已保存的会话。</p>'));
  }

  async function saveSessionScreen(group) {
    const current = await chrome.windows.getCurrent();
    const selected = group?.windowId ?? (tabs.some(tab => tab.windowId === current.id) ? current.id : tabs[0]?.windowId);
    if (!selected) throw Error('没有可保存的窗口。');
    currentId = group ? String(group.id) : '';
    setScreen('save-session', group ? '保存 Chrome 分组' : '保存窗口会话', form(
      field('会话名称', '<input name="title" required maxlength="100" value="' +
        e(group?.title || '会话 ' + new Date().toLocaleString('zh-CN')) + '">') +
      (group ? '<p>' + e(group.title || '未命名分组') + '</p><input type="hidden" name="window" value="' + selected + '">' :
        field('选择窗口', '<select name="window">' + windowOptions(selected) + '</select>')) +
      '<label><input type="checkbox" name="close"> 保存后关闭已保存的非固定标签页</label>', '保存会话'));
  }

  function manageScreen(singleId = '') {
    currentId = singleId;
    const relevant = singleId ? tabs.filter(tab => String(tab.id) === singleId) : tabs;
    const groups = nativeGroups.filter(group => tabs.some(tab => tab.groupId === group.id));
    const cards = [...groupBy(relevant, tab => tab.windowId)].map(([id, entries]) =>
      '<h3>窗口 ' + ([...new Set(tabs.map(tab => tab.windowId))].indexOf(id) + 1) + '</h3>' +
      list(entries.map(tab => '<label class="tool-row"><input type="checkbox" name="tab" value="' + tab.id +
        '"' + (tab.pinned ? ' disabled' : singleId ? ' checked' : '') + '><span class="tool-label">' +
        e(tab.title || tab.url || '未命名') + '<small>' + e(tab.pinned ? '固定标签页' :
          groups.find(group => group.id === tab.groupId)?.title || tab.url) + '</small></span></label>'))).join('');
    setScreen('manage-tabs', singleId ? '整理这个标签页' : '批量整理标签页',
      (singleId && editableUrl(relevant[0]?.url) ? tool('next-tab', '加入待办', singleId) + tool('shortcut-tab', '创建快捷链接', singleId) : '') +
      (!singleId && new Set(tabs.map(tab => tab.windowId)).size > 1 ? tool('merge-windows','合并窗口') : '') +
      (cards ? form(field('目标分组', '<select name="group">' + option('new','新建 Chrome 分组') +
        option('ungroup','移出分组') + groups.map(group => option(group.id, group.title || '未命名分组')).join('') + '</select>') +
        '<div data-new-group class="tool-field">' + field('新分组名称', '<input name="title" maxlength="80">') +
        field('新分组颜色', '<select name="color">' + colorOptions('blue') + '</select>') + '</div>' + cards, '应用到所选标签页') : '<p>暂无标签页。</p>'));
  }

  function nativeOptions(group) {
    if (!group) throw Error('Chrome 分组已关闭。');
    currentId = String(group.id);
    setScreen('native-options', group.title || '未命名分组',
      tool('save-group','保存会话',group.id) + tool('ungroup-native','解散分组',group.id) +
      form(field('Chrome 页签分组颜色', '<select name="color">' + colorOptions(group.color) + '</select>'), '更新颜色'));
  }

  function bookToolsScreen() {
    const view = filterView();
    const tags = [...new Set(folders.flatMap(folder => meta(folder.id).tags || []))].sort();
    setScreen('book-tools','筛选与布局', form(
      field('空间','<select name="space">' + option('','所有空间',view.space) +
        state[keys.spaces].map(item => option(item.id,item.name,view.space)).join('') + '</select>') +
      field('标签','<select name="tag">' + option('','所有标签',view.tag) + tags.map(tag => option(tag,tag,view.tag)).join('') + '</select>') +
      field('排序','<select name="sort">' + option('custom','自定义顺序',view.sort) +
        option('name','名称',view.sort) + option('recent','最近创建',view.sort) + '</select>') +
      field('布局','<select name="layout">' + option('list','列表',view.layout) + option('grid','网格',view.layout) + '</select>') +
      '<label><input type="checkbox" name="starred"' + (view.starred ? ' checked' : '') + '> 仅显示星标分组</label>' +
      '<label><input type="checkbox" name="compact"' + (view.compact ? ' checked' : '') + '> 紧凑显示（隐藏网址）</label>', '应用') +
      tool('spaces','管理空间') + tool('reset-view','清除筛选'));
  }

  function spacesScreen() {
    setScreen('spaces','书签空间',list(state[keys.spaces].map(item => row(item.name,
      folders.filter(folder => meta(folder.id).space === item.id).length + ' 个分组',
      tool('rename-space','改名',item.id) + tool('delete-space','删除',item.id)))) +
      form(field('新空间名称','<input name="title" required maxlength="80">'),'新建空间') +
      tool('book-tools','返回筛选与布局'));
  }

  function folderOptionsScreen(folder) {
    if (!folder) throw Error('书签分组已变化。');
    currentId = folder.id;
    const info = meta(folder.id);
    setScreen('folder-options',folder.title,tool('open-folder','全部打开',folder.id) +
      tool('next-folder','加入待办',folder.id) + tool('shortcut-folder','创建快捷链接',folder.id) +
      tool('merge-folders','合并书签',folder.id) +
      form(field('所属空间','<select name="space">' + option('','未分配',info.space) +
        state[keys.spaces].map(item => option(item.id,item.name,info.space)).join('') + '</select>') +
        field('标签（逗号分隔）','<input name="tags" maxlength="240" value="' + e((info.tags || []).join('，')) + '">') +
        field('集合颜色','<select name="color">' + option('','默认',info.color) + colorOptions(info.color) + '</select>') +
        field('备注与清单','<textarea name="note" maxlength="4000" placeholder="用 - [ ] 添加可勾选的待办">' +
          e(info.note || '') + '</textarea>')));
  }

  function bookmarkOptionsScreen(item) {
    if (!item) throw Error('书签已变化。');
    currentId = item.id;
    setScreen('bookmark-options',item.title || item.url,tool('next-bookmark','加入待办',item.id) +
      tool('shortcut-bookmark','创建快捷链接',item.id) +
      (folders.length > 1 ? form(field('移动到分组','<select name="target">' +
        folderOptions('',item.parentId) + '</select>'),'移动书签') : '') +
      tool('edit-bookmark','编辑书签',item.id));
  }

  function duplicateScreen() {
    const groups = [...groupBy(folders.flatMap(folder => folder.children), book => bookmarkDuplicateKey(book.url))]
      .filter(([, entries]) => entries.length > 1);
    setScreen('bookmark-duplicates','已保存书签去重', groups.length ?
      '<p>检查所有书签分组。选择保留项，再勾选要删除的副本。</p>' +
      list(groups.map(([key, entries]) => row(key, entries.map(book => folderOf(book.parentId)?.title).join(' · '),
        tool('duplicate-review','查看 ' + entries.length + ' 条',key)))) : '<p>没有找到重复书签。</p>');
  }

  function reviewDuplicates(key) {
    const entries = folders.flatMap(folder => folder.children).filter(book => bookmarkDuplicateKey(book.url) === key);
    if (entries.length < 2) return duplicateScreen();
    currentId = key;
    setScreen('duplicate-review','选择要保留的书签',
      form(field('保留','<select name="keep">' + entries.map(book => option(book.id,
        (folderOf(book.parentId)?.title || '书签') + ' / ' + (book.title || book.url))).join('') + '</select>') +
        list(entries.map(book => '<label class="tool-row"><input type="checkbox" name="remove" value="' + e(book.id) +
          '"><span class="tool-label">' + e(book.title || book.url) + '<small>' +
          e((folderOf(book.parentId)?.title || '书签') + ' · ' + book.url) + '</small></span></label>')), '删除所选副本'));
    enforceKeepSelection();
  }

  function enforceKeepSelection() {
    const keep = content.querySelector('[name="keep"]')?.value;
    for (const checkbox of content.querySelectorAll('[name="remove"]')) {
      checkbox.disabled = checkbox.value === keep;
      if (checkbox.disabled) checkbox.checked = false;
    }
  }

  function nextScreen() {
    const tasks = state[keys.next];
    setScreen('next','待办',tasks.length ? list(tasks.map(item => row(
      (item.done ? '已完成 · ' : '') + item.title, item.items.length + ' 个网页',
      tool('open-next','打开',item.id) + tool('toggle-next',item.done ? '标为待办' : '完成',item.id) +
      tool('delete-next','移除',item.id)))) : '<p>从标签页或书签旁的「⋯」将网页加入待办。</p>');
  }

  function shortcutScreen() {
    const shortcuts = state[keys.shortcuts];
    setScreen('shortcuts','快捷链接',
      '<p>在 Chrome 地址栏输入 <kbd>to</kbd>，按 Tab 或空格，再输入短名并回车。</p>' +
      list(shortcuts.map(item => row(item.name, item.url || folderOf(item.folderId)?.title || '书签分组',
        tool('open-shortcut','打开',item.name) + tool('delete-shortcut','删除',item.name)))) +
      form(field('短名','<input name="alias" required maxlength="32" placeholder="docs">') +
        field('网页地址','<input name="url" required placeholder="https://example.com">'),'创建快捷链接'));
  }

  function shortcutFrom(kind,id) {
    const item = kind === 'tab' ? liveTab(id) : kind === 'bookmark' ? bookmark(id) : folderOf(id);
    if (!item) throw Error('目标已变化。');
    currentId = kind === 'folder' ? item.id : item.url;
    setScreen(kind === 'folder' ? 'shortcut-folder' : 'shortcut-url','创建快捷链接',
      '<p>' + e(item.title || item.url) + '</p>' +
      form(field('短名','<input name="alias" required maxlength="32" placeholder="docs">'),'创建快捷链接'));
  }

  async function searchResults() {
    const sequence = ++searchSequence;
    const input = $('#tc-global-search');
    const results = $('#tc-search-results');
    if (!input || !results) return;
    const search = input.value.trim();
    if (!search) { results.textContent = ''; return; }
    const match = (...values) => search.toLowerCase().split(/\s+/).every(word =>
      values.some(value => String(value || '').toLowerCase().includes(word)));
    const display = [];
    if (!privacy) {
      for (const tab of tabs) if (match(tab.title, tab.url, nativeGroup(String(tab.groupId))?.title)) {
        display.push(row(tab.title || '标签页', '打开的标签页 · ' + (tab.url || ''), tool('search-tab','切换',tab.id)));
      }
    }
    for (const folder of folders) {
      if (match(folder.title, meta(folder.id).note, (meta(folder.id).tags || []).join(' '))) {
        display.push(row(folder.title,'书签分组',tool('folder-options','查看',folder.id)));
      }
      for (const item of folder.children) if (match(item.title,item.url)) {
        display.push(row(item.title || item.url, folder.title + ' · ' + item.url, openLink(item.url)));
      }
    }
    for (const session of state[keys.sessions]) if (match(session.title,...session.tabs.flatMap(tab => [tab.title,tab.url]))) {
      display.push(row(session.title,'已保存的会话',tool('restore-session','恢复',session.id)));
    }
    for (const space of state[keys.spaces]) if (match(space.name)) {
      display.push(row(space.name,'书签空间',tool('open-space','筛选',space.id)));
    }
    for (const link of state[keys.shortcuts]) if (match(link.name,link.url,folderOf(link.folderId)?.title)) {
      display.push(row(link.name,'快捷链接',tool('open-shortcut','打开',link.name)));
    }
    results.innerHTML = display.length ? list(display.slice(0,60)) : '<p>没有匹配项。</p>';
    if (privacy || !$('#tc-search-history')?.checked) return;
    try {
      const history = await chrome.history.search({text: search, maxResults: 15, startTime: 0});
      if (screen !== 'search' || sequence !== searchSequence) return;
      const links = history.filter(item => safeWeb(item.url));
      if (links.length) results.insertAdjacentHTML('beforeend', '<h3>浏览历史</h3>' +
        list(links.map(item => row(item.title || item.url, item.url, openLink(item.url)))));
    } catch {
      if (screen === 'search' && sequence === searchSequence) status.textContent = '无法读取浏览历史。';
    }
  }

  function openLink(url) {
    const href = safeWeb(url);
    return href ? '<a href="' + e(href) + '" target="_blank" rel="noopener noreferrer">打开</a>' : '';
  }

  async function searchScreen() {
    const permitted = await chrome.permissions.contains({permissions: ['history']});
    setScreen('search','搜索标签页和书签',field('标题、网址、标签或备注',
      '<input type="search" id="tc-global-search" autocomplete="off">') +
      (privacy ? '<p>隐私遮罩开启，已隐藏打开的标签页和浏览历史。</p>' : permitted ?
        '<label><input type="checkbox" id="tc-search-history"> 同时搜索浏览历史</label>' :
        tool('enable-history','启用浏览历史搜索')) + '<div id="tc-search-results" aria-live="polite"></div>');
  }

  async function change(key, fn, fallback = defaults[key]) {
    state[key] = await updateOrganizer(key, fallback, fn);
  }

  async function changeMeta(id, fn) {
    await change(keys.meta, all => ({...all,[id]:fn(all[id] || {})}));
  }

  async function openItems(items, title = '', color = '') {
    if (items.length === 1 && !title) {
      await chrome.tabs.create({url: items[0].url});
      return '';
    }
    const tabList = items.map(item => ({...item, groupId: title ? 0 : ungrouped}));
    return restoreOrganizerSession({tabs: tabList, groups: title && tabList.length ? [{id:0,title,color:color || 'grey'}] : []});
  }

  async function addNext(item, items = [item]) {
    if (!item || !items.length) throw Error('没有可加入待办的网页。');
    const urls = items.map(page => ({url:safeWeb(page.url),title:page.title || page.url})).filter(page => page.url);
    if (!urls.length) throw Error('只支持把网页加入待办。');
    const key = urls.map(page => page.url).join('\n');
    await change(keys.next, entries => entries.some(entry => entry.key === key && !entry.done) ? entries :
      [{id:crypto.randomUUID(),key,title:item.title || item.url,items:urls,done:false},...entries]);
    return '已加入待办。';
  }

  async function saveShortcut(alias, url, folderId) {
    const name = alias.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(name)) throw Error('短名仅支持字母、数字、下划线和连字符。');
    if (folderId && !folderOf(folderId)) throw Error('该书签分组已变化。');
    await change(keys.shortcuts, entries => {
      if (entries.some(item => item.name === name)) throw Error('这个短名已经在使用。');
      return [...entries,{name,...(folderId ? {folderId} : {url:webUrl(url).href})}];
    });
    return '已创建快捷链接 to ' + name + '。';
  }

  async function handleTool(action, id) {
    switch (action) {
      case 'dismiss': dialog.close(); return;
      case 'privacy': privacy = !privacy; afterRender(); return;
      case 'search': return searchScreen();
      case 'sessions': return sessionScreen();
      case 'save-session': return saveSessionScreen();
      case 'save-group': {
        const group = nativeGroup(id);
        if (!group) throw Error('Chrome 分组已变化。');
        return saveSessionScreen(group);
      }
      case 'restore-session': {
        const session = state[keys.sessions].find(item => item.id === id);
        if (!session) throw Error('会话已删除。');
        return restoreOrganizerSession(session);
      }
      case 'rename-session': {
        const item = state[keys.sessions].find(entry => entry.id === id);
        if (!item) throw Error('会话已删除。');
        currentId = id;
        return setScreen(action,'编辑会话名称',form(field('名称','<input name="title" required maxlength="100" value="' + e(item.title) + '">')));
      }
      case 'delete-session':
        if (!confirm('删除这条会话记录？')) return;
        await change(keys.sessions, items => items.filter(item => item.id !== id));
        return sessionScreen();
      case 'manage-tabs': return manageScreen();
      case 'tab-options': return manageScreen(id);
      case 'merge-windows': {
        const current = await chrome.windows.getCurrent();
        return setScreen(action,'合并浏览器窗口', '<p>将其他普通窗口的标签页移动到目标窗口。</p>' +
          form(field('目标窗口','<select name="window">' + windowOptions(current.id) + '</select>'),'合并窗口'));
      }
      case 'native-options': return nativeOptions(nativeGroup(id));
      case 'ungroup-native': {
        const group = nativeGroup(id);
        if (!group) throw Error('Chrome 分组已变化。');
        const ids = (await chrome.tabs.query({groupId:group.id})).filter(isOrganizerTabCandidate).map(tab => tab.id);
        const message = await assignNativeTabs(ids,'ungroup');
        dialog.close();
        return message;
      }
      case 'book-tools': return bookToolsScreen();
      case 'reset-view':
        await change(keys.view, () => defaults[keys.view]);
        return bookToolsScreen();
      case 'spaces': return spacesScreen();
      case 'open-space':
        await change(keys.view, () => ({...defaults[keys.view],space:id}));
        dialog.close();
        return '已显示该空间的书签分组。';
      case 'rename-space': {
        const item = state[keys.spaces].find(entry => entry.id === id);
        if (!item) throw Error('该空间已删除。');
        currentId = id;
        return setScreen(action,'编辑空间名称',form(field('名称','<input name="title" required maxlength="80" value="' + e(item.name) + '">')));
      }
      case 'delete-space':
        if (!confirm('删除空间？其中的书签分组会保留，并移到未分配空间。')) return;
        await change(keys.meta, all => Object.fromEntries(Object.entries(all).map(([key,value]) =>
          [key, value.space === id ? {...value,space:''} : value])));
        await change(keys.spaces, items => items.filter(item => item.id !== id));
        await change(keys.view, view => view.space === id ? {...view,space:''} : view);
        return spacesScreen();
      case 'folder-options': return folderOptionsScreen(folderOf(id));
      case 'star-folder':
        await changeMeta(id, info => ({...info,starred:!info.starred}));
        return;
      case 'toggle-note': {
        const [folderId, index] = id.split(':');
        await changeMeta(folderId, info => {
          const lines = (info.note || '').split('\n');
          lines[index] = (lines[index] || '').replace(/^(\s*- \[)([ xX])(\] )/, (_,start,mark,end) => start + (mark === ' ' ? 'x' : ' ') + end);
          return {...info,note:lines.join('\n')};
        });
        return;
      }
      case 'open-folder': {
        const folder = folderOf(id);
        if (!folder?.children.length) throw Error('此分组没有可打开的书签。');
        return openItems(folder.children, folder.title, meta(id).color);
      }
      case 'merge-folders': {
        if (folders.length < 2) throw Error('至少需要两个书签分组。');
        currentId = id;
        return setScreen(action,'合并书签分组','<p>把当前分组的书签移入目标。重复网址、原分组和备注会保留。</p>' +
          form(field('目标分组','<select name="target">' + folderOptions('',id) + '</select>'),'移动书签'));
      }
      case 'bookmark-options': return bookmarkOptionsScreen(bookmark(id));
      case 'edit-bookmark': {
        const item = bookmark(id);
        if (!item) throw Error('该书签已变化。');
        currentId = id;
        return setScreen(action,'编辑书签',form(field('书签名称','<input name="title" required maxlength="200" value="' + e(item.title || item.url) + '">') +
          field('网页地址','<input name="url" required value="' + e(item.url) + '">')));
      }
      case 'bookmark-duplicates': return duplicateScreen();
      case 'duplicate-review': return reviewDuplicates(id);
      case 'next': return nextScreen();
      case 'next-tab': return addNext(liveTab(id));
      case 'next-bookmark': return addNext(bookmark(id));
      case 'next-folder': return addNext(folderOf(id),folderOf(id)?.children || []);
      case 'open-next': {
        const item = state[keys.next].find(entry => entry.id === id);
        if (!item) throw Error('待办已移除。');
        return openItems(item.items,item.items.length > 1 ? item.title : '');
      }
      case 'toggle-next':
        await change(keys.next, items => items.map(item => item.id === id ? {...item,done:!item.done} : item));
        return nextScreen();
      case 'delete-next':
        await change(keys.next, items => items.filter(item => item.id !== id));
        return nextScreen();
      case 'search-tab':
        dialog.close();
        await focusTab(id);
        return;
      case 'enable-history': {
        const query = $('#tc-global-search')?.value || '';
        if (!await chrome.permissions.request({permissions:['history']})) return '未开启浏览历史搜索。';
        await searchScreen();
        $('#tc-global-search').value = query;
        $('#tc-search-history').checked = true;
        await searchResults();
        return;
      }
      case 'shortcuts': return shortcutScreen();
      case 'shortcut-tab': return shortcutFrom('tab',id);
      case 'shortcut-bookmark': return shortcutFrom('bookmark',id);
      case 'shortcut-folder': return shortcutFrom('folder',id);
      case 'delete-shortcut':
        await change(keys.shortcuts, items => items.filter(item => item.name !== id));
        return shortcutScreen();
      case 'open-shortcut': {
        const link = state[keys.shortcuts].find(item => item.name === id);
        if (!link) throw Error('找不到这个快捷链接。');
        if (link.folderId) return handleTool('open-folder',link.folderId);
        const url = safeWeb(link.url);
        if (!url) throw Error('该快捷链接地址已失效。');
        return openItems([{url}]);
      }
    }
  }

  async function submitTool(data) {
    const title = String(data.get('title') || '').trim();
    if (data.has('title') && !title && screen !== 'manage-tabs') throw Error('请输入名称。');
    switch (screen) {
      case 'save-session':
        return saveOrganizerSession(title,Number(data.get('window')),currentId ? Number(currentId) : null,data.has('close'));
      case 'rename-session':
        await change(keys.sessions, items => items.map(item => item.id === currentId ? {...item,title} : item));
        return '会话已改名。';
      case 'manage-tabs':
        return assignNativeTabs(data.getAll('tab').map(Number),data.get('group'),title,data.get('color'));
      case 'merge-windows':
        return mergeOrganizerWindows(Number(data.get('window')));
      case 'native-options':
        await chrome.tabGroups.update(Number(currentId),{color:data.get('color')});
        return '已修改 Chrome 分组颜色。';
      case 'book-tools':
        await change(keys.view, () => ({space:data.get('space'),tag:data.get('tag'),sort:data.get('sort'),
          layout:data.get('layout'),starred:data.has('starred'),compact:data.has('compact')}));
        return '已应用筛选与布局。';
      case 'spaces':
      case 'rename-space': {
        const edit = screen === 'rename-space';
        const id = edit ? currentId : crypto.randomUUID();
        await change(keys.spaces, items => {
          if (items.some(item => item.id !== id && item.name === title)) throw Error('已有同名空间。');
          return edit ? items.map(item => item.id === id ? {...item,name:title} : item) : [...items,{id,name:title}];
        });
        spacesScreen();
        return '空间已保存。';
      }
      case 'folder-options': {
        const tags = [...new Set(data.get('tags').split(/[,，]/).map(tag => tag.trim()).filter(Boolean))];
        await changeMeta(currentId, info => ({...info,tags,space:data.get('space'),color:data.get('color'),note:data.get('note')}));
        return '已保存分组设置。';
      }
      case 'merge-folders':
        return mergeOrganizerFolders(currentId,data.get('target'));
      case 'bookmark-options':
        return moveOrganizerBookmark(currentId,data.get('target'));
      case 'edit-bookmark': {
        await navigator.locks.request('tab-organizer-bookmarks', async () => {
          const url = webUrl(data.get('url')).href;
          const all = (await readFolders()).flatMap(folder => folder.children);
          const item = all.find(entry => entry.id === currentId);
          if (!item) throw Error('该书签已变化。');
          if (all.some(entry => entry.id !== item.id && entry.parentId === item.parentId && entry.url === url)) {
            throw Error('该分组里已经有这个网址。');
          }
          await chrome.bookmarks.update(item.id,{title,url});
        });
        return '书签已更新。';
      }
      case 'duplicate-review': {
        const selection = data.getAll('remove');
        if (!selection.length) throw Error('请勾选要删除的副本。');
        return removeOrganizerBookmarkDuplicates(currentId,data.get('keep'),selection);
      }
      case 'shortcuts':
        return saveShortcut(data.get('alias'),data.get('url'));
      case 'shortcut-url':
        return saveShortcut(data.get('alias'),currentId);
      case 'shortcut-folder':
        return saveShortcut(data.get('alias'),'',currentId);
    }
  }

  function report(message) {
    if (!message) return;
    if (dialog.open) status.textContent = message;
    else toast(message);
  }

  cabinet.addEventListener('click', async event => {
    const control = event.target.closest('button[data-tool]');
    if (!control || submitting || busy) return;
    const {tool:action,toolId:id} = control.dataset;
    submitting = true;
    try {
      report(await handleTool(action,id));
      if (['star-folder','toggle-note','open-space','reset-view','delete-space','ungroup-native'].includes(action)) {
        await refresh(true);
      }
    } catch (error) {
      report(error.message || '操作未完成。');
    } finally {
      submitting = false;
    }
  });

  dialog.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting || busy) return;
    submitting = true;
    const submitted = screen;
    const submitButton = event.submitter;
    if (submitButton) submitButton.disabled = true;
    status.textContent = '';
    try {
      const message = await submitTool(new FormData(event.target));
      await refresh(true);
      if (submitted === 'duplicate-review') duplicateScreen();
      else if (!['spaces','rename-space','shortcuts'].includes(submitted)) dialog.close();
      else if (submitted === 'shortcuts') shortcutScreen();
      report(message);
    } catch (error) {
      report(error.message || '操作未完成。');
    } finally {
      if (submitButton) submitButton.disabled = false;
      submitting = false;
    }
  });

  dialog.addEventListener('cancel', event => {
    if (submitting) event.preventDefault();
  });
  dialog.addEventListener('input', event => {
    if (event.target.id === 'tc-global-search') searchResults();
  });
  dialog.addEventListener('change', event => {
    if (event.target.id === 'tc-search-history') searchResults();
    if (event.target.name === 'keep') enforceKeepSelection();
    if (screen === 'manage-tabs' && event.target.name === 'group') $('#tc-dialog-content [data-new-group]').hidden = event.target.value !== 'new';
  });
  document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || dialog.open ||
        event.target.closest?.('input,textarea,select,[contenteditable]')) return;
    event.preventDefault();
    if (!submitting && !busy) searchScreen().catch(error => report(error.message));
  });

  function dropAllowed(source, target) {
    if (!source || !target || source === target) return false;
    const [type] = source.split(':');
    const [destination] = target.split(':');
    return (type === 'tab' && ['group','folder'].includes(destination)) ||
      (['bookmark','folder'].includes(type) && (destination === 'folder' || (type === 'bookmark' && destination === 'bookmark')));
  }

  async function dropItem(source, target) {
    const [type,id] = source.split(':');
    const [destination,to] = target.split(':');
    if (type === 'tab' && destination === 'group') return assignNativeTabs([Number(id)],to);
    if (type === 'tab') {
      const tab = await chrome.tabs.get(Number(id));
      if (!isOrganizerTabCandidate(tab) || !safeWeb(tab.url)) throw Error('此标签页不可存为书签。');
      const added = await navigator.locks.request('tab-organizer-bookmarks', async () => {
        if (!(await readFolders()).some(folder => folder.id === to)) throw Error('目标书签分组已变化。');
        return saveBookmark(to,tab.url,tab.title || host(tab.url));
      });
      return added ? '已存入书签分组。' : '该分组已包含这个网址。';
    }
    if (type === 'bookmark' && destination === 'folder') return moveOrganizerBookmark(id,to);
    return navigator.locks.request('tab-organizer-bookmarks',async () => {
      const all = await readFolders();
      if (type === 'folder') {
        if (filterView().sort !== 'custom') throw Error('切换到自定义排序后再拖动分组。');
        const first = all.find(folder => folder.id === id);
        const second = all.find(folder => folder.id === to);
        if (!first || !second) throw Error('书签分组已变化。');
        await chrome.bookmarks.move(id,{index:second.index});
        return '已调整书签分组顺序。';
      }
      const items = all.flatMap(folder => folder.children);
      const first = items.find(book => book.id === id);
      const second = items.find(book => book.id === to);
      if (!first || !second) throw Error('书签已变化。');
      if (first.parentId !== second.parentId && items.some(book => book.parentId === second.parentId && book.url === first.url)) {
        throw Error('目标分组已包含这个网址。');
      }
      await chrome.bookmarks.move(id,{parentId:second.parentId,index:second.index});
      return '已移动书签。';
    });
  }

  function clearDropTarget() {
    dropTarget?.closest('.cardbox')?.removeAttribute('data-drop-active');
    dropTarget = null;
  }

  cabinet.addEventListener('dragstart', event => {
    if (event.target.closest('input,select,textarea,button')) { event.preventDefault(); return; }
    const source = event.target.closest('[data-organizer-drag]');
    if (!source || privacy && source.dataset.organizerDrag.startsWith('tab:')) return;
    dragSource = source.dataset.organizerDrag;
    event.dataTransfer.setData('application/x-tab-organizer',dragSource);
    event.dataTransfer.effectAllowed = dragSource.startsWith('tab:') ? 'copyMove' : 'move';
  });
  cabinet.addEventListener('dragover', event => {
    const target = (dragSource.startsWith('bookmark:') && event.target.closest('[data-organizer-drag^="bookmark:"]')) ||
      event.target.closest('[data-organizer-drop]');
    const targetId = target?.dataset.organizerDrop || target?.dataset.organizerDrag;
    if (target !== dropTarget) clearDropTarget();
    if (!dropAllowed(dragSource,targetId)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = dragSource.startsWith('tab:') && targetId.startsWith('folder:') ? 'copy' : 'move';
    dropTarget = target;
    target.closest('.cardbox')?.setAttribute('data-drop-active','');
  });
  cabinet.addEventListener('dragleave', event => {
    if (dropTarget && !dropTarget.contains(event.relatedTarget)) clearDropTarget();
  });
  cabinet.addEventListener('dragend', () => { dragSource = ''; clearDropTarget(); });
  cabinet.addEventListener('drop', async event => {
    const target = dropTarget?.dataset.organizerDrop || dropTarget?.dataset.organizerDrag;
    const source = event.dataTransfer.getData('application/x-tab-organizer');
    clearDropTarget();
    if (!dropAllowed(source,target) || source !== dragSource || submitting || busy) return;
    event.preventDefault();
    submitting = true;
    try {
      report(await dropItem(source,target));
      await refresh(true);
    } catch (error) {
      report(error.message || '拖动操作未完成。');
    } finally {
      submitting = false;
      dragSource = '';
    }
  });

  chrome.storage.onChanged.addListener((changes,area) => {
    if (area !== 'local') return;
    const updating = Object.entries(changes).filter(([key]) => Object.hasOwn(defaults,key));
    if (!updating.length) return;
    for (const [key,{newValue}] of updating) state[key] = newValue ?? defaults[key];
    if (updating.some(([key]) => [keys.meta,keys.spaces,keys.view].includes(key))) refresh(true).catch(queueRefresh);
  });

  chrome.storage.local.get(defaults).then(saved => {
    state = saved;
    render();
    if (new URL(location.href).searchParams.get('tool') === 'shortcuts') shortcutScreen();
  }).catch(() => report('无法读取整理工具设置。'));
})();

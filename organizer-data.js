const organizerKeys = {
  sessions: 'organizerSessions', spaces: 'organizerSpaces', meta: 'organizerFolderMeta',
  next: 'organizerNext', shortcuts: 'organizerShortcuts', view: 'organizerBookmarkView'
};

async function updateOrganizer(key, fallback, update) {
  return navigator.locks.request('tab-organizer-' + key, async () => {
    const data = await chrome.storage.local.get({[key]: fallback});
    const value = update(data[key]);
    await chrome.storage.local.set({[key]: value});
    return value;
  });
}

function restorableUrl(value) {
  try {
    const url = new URL(value);
    if (url.username || url.password) return '';
    if (['http:', 'https:', 'file:'].includes(url.protocol)) return url.href;
    if (url.protocol === 'chrome:' && ['bookmarks', 'downloads', 'extensions', 'history', 'settings'].includes(url.hostname)) return url.href;
    if (url.href === 'about:blank') return url.href;
  } catch {}
  return '';
}

async function saveOrganizerSession(title, windowId, groupId, close) {
  const [open, groups] = await Promise.all([
    chrome.tabs.query({windowId}), chrome.tabGroups.query({windowId})
  ]);
  const selected = open.filter(tab => isOrganizerTabCandidate(tab) &&
    (groupId === null || tab.groupId === groupId) && restorableUrl(tab.url));
  if (!selected.length) throw Error('没有可保存的标签页。');
  const session = {
    id: crypto.randomUUID(), title, created: Date.now(),
    tabs: selected.sort((a, b) => a.index - b.index).map(tab => ({
      url: tab.url, title: tab.title || tab.url, pinned: Boolean(tab.pinned),
      groupId: tab.groupId, active: Boolean(tab.active)
    })),
    groups: groups.filter(group => selected.some(tab => tab.groupId === group.id))
      .map(({id, title, color, collapsed}) => ({id, title, color, collapsed}))
  };
  await updateOrganizer(organizerKeys.sessions, [], items => [session, ...items]);
  let closed = 0;
  if (close) {
    for (const item of selected) {
      const tab = await chrome.tabs.get(item.id).catch(() => null);
      if (!tab || tab.pinned || tab.pendingUrl || tab.url !== item.url ||
          tab.windowId !== windowId || (groupId !== null && tab.groupId !== groupId)) continue;
      if (await chrome.tabs.remove(tab.id).then(() => true, () => false)) closed++;
    }
  }
  return '已保存 ' + selected.length + ' 个标签页' + (close ? '，关闭了 ' + closed + ' 个标签页。' : '。');
}

async function restoreOrganizerSession(session) {
  const target = await chrome.windows.create({url: 'about:blank', focused: true});
  const placeholder = target.tabs?.[0]?.id;
  const reopened = [];
  let groupsRestored = 0;
  for (const item of session.tabs) {
    const url = restorableUrl(item.url);
    if (!url) continue;
    try {
      const tab = await chrome.tabs.create({windowId: target.id, url, pinned: Boolean(item.pinned), active: false});
      reopened.push({id: tab.id, item});
    } catch {}
  }
  if (!reopened.length) {
    await chrome.windows.remove(target.id).catch(() => {});
    throw Error('没有可恢复的标签页，会话仍已保存。');
  }
  for (const group of session.groups) {
    const ids = reopened.filter(({item}) => !item.pinned && item.groupId === group.id).map(tab => tab.id);
    if (!ids.length) continue;
    try {
      const groupId = await chrome.tabs.group({tabIds: ids, createProperties: {windowId: target.id}});
      await chrome.tabGroups.update(groupId, {title: group.title || '', color: group.color, collapsed: Boolean(group.collapsed)});
      groupsRestored++;
    } catch {}
  }
  const active = reopened.find(tab => tab.item.active) || reopened[0];
  await chrome.tabs.update(active.id, {active: true}).catch(() => {});
  if (placeholder !== undefined) await chrome.tabs.remove(placeholder).catch(() => {});
  const skipped = session.tabs.length - reopened.length;
  return '已在新窗口恢复 ' + reopened.length + ' 个标签页、' + groupsRestored + ' 个分组。' +
    (skipped ? ' 有 ' + skipped + ' 个页面未能打开。' : '') +
    (groupsRestored < session.groups.length ? ' 部分分组未能还原。' : '');
}

async function assignNativeTabs(ids, destination, title, color) {
  if (!ids.length) throw Error('请先选择标签页。');
  const selection = (await Promise.all(ids.map(id => chrome.tabs.get(id).catch(() => null))))
    .filter(tab => tab && !tab.pinned && isOrganizerTabCandidate(tab));
  if (!selection.length) throw Error('没有可移动的标签页。固定标签页保持原位。');
  if (destination === 'ungroup') {
    const grouped = selection.filter(tab => tab.groupId >= 0).map(tab => tab.id);
    if (grouped.length) await chrome.tabs.ungroup(grouped);
    return '已将 ' + grouped.length + ' 个标签页移出分组。';
  }
  let group;
  if (destination !== 'new') {
    group = await chrome.tabGroups.get(Number(destination));
    if ((await chrome.windows.get(group.windowId)).incognito) throw Error('无法整理该窗口。');
  }
  const target = group?.windowId ?? selection[0].windowId;
  let moved = 0;
  const eligible = [];
  for (const tab of selection) {
    try {
      if (tab.windowId !== target) {
        await chrome.tabs.move(tab.id, {windowId: target, index: -1});
        moved++;
      }
      eligible.push(tab.id);
    } catch {}
  }
  if (!eligible.length) throw Error('所选标签页已变化，请重试。');
  const options = group ? {tabIds: eligible, groupId: group.id} :
    {tabIds: eligible, createProperties: {windowId: target}};
  try {
    const groupId = await chrome.tabs.group(options);
    if (!group) await chrome.tabGroups.update(groupId, {title, color});
  } catch (error) {
    if (moved) throw Error('有 ' + moved + ' 个标签页已移动到目标窗口，但分组未完成。');
    throw error;
  }
  return '已将 ' + eligible.length + ' 个标签页放入分组。' +
    (eligible.length < ids.length ? ' 部分标签页不可移动。' : '');
}

async function mergeOrganizerWindows(targetId) {
  const windows = await chrome.windows.getAll({populate: true, windowTypes: ['normal']});
  const target = windows.find(item => !item.incognito && item.id === targetId);
  if (!target) throw Error('找不到目标窗口。');
  let moved = 0, skipped = 0;
  for (const window of windows) {
    if (window.id === targetId || window.incognito) continue;
    const open = (window.tabs || []).filter(isOrganizerTabCandidate);
    for (const [groupId, entries] of groupBy(open, tab => tab.groupId)) {
      if (groupId >= 0) {
        if ((window.tabs || []).filter(tab => tab.groupId === groupId).length !== entries.length) {
          skipped += entries.length;
          continue;
        }
        try {
          await chrome.tabGroups.move(groupId, {windowId: targetId, index: -1});
          moved += entries.length;
        } catch {
          skipped += entries.length;
        }
        continue;
      }
      for (const tab of entries) {
        try {
          const index = tab.pinned ? (await chrome.tabs.query({windowId: targetId, pinned: true})).length : -1;
          await chrome.tabs.move(tab.id, {windowId: targetId, index});
          moved++;
        } catch {
          skipped++;
        }
      }
    }
  }
  return '已合并 ' + moved + ' 个标签页到目标窗口。' + (skipped ? ' 有 ' + skipped + ' 个未能移动。' : '');
}

function bookmarkDuplicateKey(value) {
  const url = new URL(value);
  // Ignore known campaign identifiers and keep the rest of the query and fragment.
  for (const name of [...url.searchParams.keys()]) {
    if (/^(utm_[a-z0-9_]+|gclid|fbclid|msclkid|dclid)$/i.test(name)) url.searchParams.delete(name);
  }
  return url.href;
}

async function moveOrganizerBookmark(id, target) {
  return navigator.locks.request('tab-organizer-bookmarks', async () => {
    const current = await readFolders();
    const destination = current.find(folder => folder.id === target);
    const existing = current.flatMap(folder => folder.children).find(book => book.id === id);
    if (!destination || !existing) throw Error('书签或分组已变化。');
    if (existing.parentId === target) return '书签已在该分组。';
    if (destination.children.some(book => book.url === existing.url)) throw Error('目标分组已包含这个网址。');
    await chrome.bookmarks.move(id, {parentId: target});
    return '已移动书签。';
  });
}

async function mergeOrganizerFolders(sourceId, targetId) {
  return navigator.locks.request('tab-organizer-bookmarks', async () => {
    const current = await readFolders();
    const source = current.find(folder => folder.id === sourceId);
    const target = current.find(folder => folder.id === targetId);
    if (!source || !target || sourceId === targetId) throw Error('请选择不同的书签分组。');
    const urls = new Set(target.children.map(book => book.url));
    let moved = 0, skipped = 0;
    for (const book of source.children) {
      if (urls.has(book.url)) { skipped++; continue; }
      try {
        await chrome.bookmarks.move(book.id, {parentId: targetId});
        urls.add(book.url);
        moved++;
      } catch {
        skipped++;
      }
    }
    return '已移入 ' + moved + ' 个书签。' + (skipped ? ' 余下 ' + skipped + ' 个保留在原分组。' : ' 原分组及备注仍保留。');
  });
}

async function removeOrganizerBookmarkDuplicates(key, keep, selection) {
  return navigator.locks.request('tab-organizer-bookmarks', async () => {
    const all = (await readFolders()).flatMap(folder => folder.children);
    const matches = all.filter(book => bookmarkDuplicateKey(book.url) === key);
    const original = matches.find(book => book.id === keep);
    if (!original) throw Error('要保留的书签已变化，请重新选择。');
    let count = 0, skipped = 0;
    for (const book of matches) {
      if (book.id === keep || !selection.includes(book.id)) continue;
      const [retained] = await chrome.bookmarks.get(keep).catch(() => []);
      const [current] = await chrome.bookmarks.get(book.id).catch(() => []);
      if (!retained || retained.url !== original.url || retained.parentId !== original.parentId ||
          !current || current.url !== book.url || current.parentId !== book.parentId) {
        skipped++;
        continue;
      }
      if (await chrome.bookmarks.remove(book.id).then(() => true, () => false)) count++;
      else skipped++;
    }
    return '已删除 ' + count + ' 条书签副本。' + (skipped ? ' 有 ' + skipped + ' 条书签已变化。' : '');
  });
}

chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(console.warn);

function safeShortcutUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

chrome.omnibox.setDefaultSuggestion({description: '输入 tab-organizer 快捷链接的短名'});

async function openShortcut(text, disposition) {
  const name = text.trim().toLowerCase().replace(/^to\//, '');
  const {organizerShortcuts: shortcuts = [], shelfFolderId, organizerFolderMeta: metadata = {}} =
    await chrome.storage.local.get(['organizerShortcuts','shelfFolderId','organizerFolderMeta']);
  const item = shortcuts.find(shortcut => shortcut.name === name);
  if (item?.folderId && shelfFolderId) {
    const [folder] = await chrome.bookmarks.getSubTree(item.folderId).catch(() => []);
    const urls = folder?.children?.map(book => safeShortcutUrl(book.url)).filter(Boolean);
    if (folder?.parentId === shelfFolderId && urls?.length) {
      const opened = await chrome.windows.create({url: urls, focused: disposition !== 'newBackgroundTab'});
      const ids = opened.tabs?.map(tab => tab.id) || [];
      if (ids.length) {
        const groupId = await chrome.tabs.group({tabIds: ids, createProperties: {windowId: opened.id}});
        const color = metadata[item.folderId]?.color;
        await chrome.tabGroups.update(groupId, {title: folder.title, ...(color ? {color} : {})});
      }
      return;
    }
  }
  const url = safeShortcutUrl(item?.url);
  if (!url) {
    if (disposition === 'currentTab') await chrome.tabs.update({url: chrome.runtime.getURL('newtab.html?tool=shortcuts')});
    else await chrome.tabs.create({url: chrome.runtime.getURL('newtab.html?tool=shortcuts'), active: disposition !== 'newBackgroundTab'});
  } else if (disposition === 'currentTab') {
    await chrome.tabs.update({url});
  } else {
    await chrome.tabs.create({url, active: disposition !== 'newBackgroundTab'});
  }
}

chrome.omnibox.onInputEntered.addListener((text, disposition) => {
  openShortcut(text, disposition).catch(console.warn);
});

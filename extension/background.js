// Sassy Sidekick service worker: opens the popup and wires up the right-click menu.

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'ss-remix',
      title: 'Sassy Sidekick: Decode this',
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: 'ss-argue',
      title: 'Sassy Sidekick: Argue with this',
      contexts: ['selection'],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab) return;
  // Open the popup right away, inside the user gesture. (Chrome 127+)
  chrome.action.openPopup().catch(console.error);

  const action = info.menuItemId === 'ss-remix' ? 'remix' : 'argue';
  chrome.storage.session.set({
    pending: {
      action,
      text: (info.selectionText || '').slice(0, 6000),
      tabId: tab.id,
      title: tab.title || '',
      url: tab.url || '',
      ts: Date.now(),
    },
  });
});

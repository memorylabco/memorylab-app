// Chrome gives no access to the tab when it opens the panel itself, a setting of v1's that it keeps after the update.
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });

chrome.action.onClicked.addListener((tab) => {
  void chrome.sidePanel.open({ windowId: tab.windowId });
});

import { openedOn } from './following/opened';
import { saveFromPages } from './saving/worker';
import { answerSignInPage } from './session/signIn';
import { welcomeOnInstall } from './welcome/practice';

// Chrome gives no access to the tab when it opens the panel itself, a setting of v1's that it keeps after the update.
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });

// A script the extension runs in someone's page could otherwise read the session.
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

chrome.action.onClicked.addListener((tab) => {
  void chrome.sidePanel.open({ windowId: tab.windowId });
  void openedOn(tab);
});

answerSignInPage();
saveFromPages();
welcomeOnInstall();

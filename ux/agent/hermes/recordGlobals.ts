// The entry record.mjs runs in a Release build of the app, to record the globals the phone gives it.
const { registerRootComponent } = require('expo') as { registerRootComponent(component: () => null): void };

const { describeGlobals } = require('./globals') as typeof import('./globals');

const globals = describeGlobals();
void fetch('http://127.0.0.1:47620', { method: 'POST', body: JSON.stringify(globals) });

// Without a screen to show, the app stops before the request is sent.
registerRootComponent(() => null);

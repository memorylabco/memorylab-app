// Another checkout's server on the same port would be reused, and tested in place of this one.
export const webAppPort = Number(process.env.BROWSER_TEST_PORT ?? 4327);
export const contentApiPort = webAppPort + 1;
export const firebasePort = webAppPort + 2;

export const webAppUrl = `http://localhost:${webAppPort}`;
export const contentApiUrl = `http://localhost:${contentApiPort}/api`;

// The web app calls localhost:7072 whenever it is served from localhost. Playwright's own routing misses the first
// requests of a tab that an extension opens, which would then reach the real servers.
export const hostRules = [
  `MAP localhost:7072 127.0.0.1:${contentApiPort}`,
  `MAP *.googleapis.com 127.0.0.1:${firebasePort}`,
].join(', ');

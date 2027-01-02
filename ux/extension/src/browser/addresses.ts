// Another checkout's server on the same port would be reused, and tested in place of this one.
export const webAppPort = Number(process.env.BROWSER_TEST_PORT ?? 4327);
export const contentApiPort = webAppPort + 1;

export const webAppUrl = `http://localhost:${webAppPort}`;
export const contentApiUrl = `http://localhost:${contentApiPort}/api`;

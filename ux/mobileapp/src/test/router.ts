import * as testingLibrary from 'expo-router/testing-library';

export * from 'expo-router/testing-library';

const app = './src/app';

// Jest times each test but not a file's imports, and the first render would otherwise load every screen.
const screens = testingLibrary.getMockContext(app);
for (const key of screens.keys()) screens(key);

const running = new Set<Promise<unknown>>();

function track<T>(work: Promise<T>): Promise<T> {
  running.add(work);
  work.then(
    () => running.delete(work),
    () => running.delete(work),
  );
  return work;
}

export const renderRouter: typeof testingLibrary.renderRouter = (context, options) =>
  track(testingLibrary.renderRouter(context, options));

// React ends an act scope each time its thenable's then is called, so it is called once, here.
export const act: typeof testingLibrary.act = (callback) => track(Promise.resolve(testingLibrary.act(callback)));

// A test that times out leaves its act running, and React then folds the next test's renders into it.
afterEach(async () => {
  await Promise.allSettled(running);
  await testingLibrary.cleanup();
});

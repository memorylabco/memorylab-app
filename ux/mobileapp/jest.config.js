const path = require('node:path');

const react = path.join(__dirname, 'node_modules/react');
const preset = require('jest-expo/jest-preset');
const [expoPackages, ...otherIgnored] = preset.transformIgnorePatterns;
const scripts = '\\.[jt]sx?$';
const [babelJest, babel] = preset.transform[scripts];

module.exports = {
  preset: 'jest-expo',
  setupFilesAfterEnv: ['<rootDir>/src/test/setup.ts'],
  // The sync API tests need the sync test host; jest.api.config.js runs them.
  testPathIgnorePatterns: ['/node_modules/', '\\.api\\.test\\.ts$'],
  // npm nests some of Expo's own packages, such as expo-modules-core, inside expo here.
  modulePaths: [path.join(__dirname, 'node_modules/expo/node_modules')],
  // 10tap publishes its TypeScript source for React Native.
  transformIgnorePatterns: [expoPackages.replace('(?!(', '(?!(@10play|'), ...otherIgnored],
  // The app build runs the React Compiler, which babel-preset-expo turns on only for a caller that asks, as Metro does.
  transform: { [scripts]: [babelJest, { ...babel, caller: { ...babel.caller, supportsReactCompiler: true } }] },
  // The web apps' React 18 sits at the repository root, where hoisted packages such as react-freeze would find it.
  moduleNameMapper: {
    '^react$': react,
    '^react/(.*)$': `${react}/$1`,
    '^\\./driver$': path.join(__dirname, 'src/storage/nodeDriver.ts'),
  },
};

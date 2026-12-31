const path = require('node:path');

const react = path.join(__dirname, 'node_modules/react');
const preset = require('jest-expo/jest-preset');
const [expoPackages, ...otherIgnored] = preset.transformIgnorePatterns;
const scripts = '\\.[jt]sx?$';
const [babelJest, babel] = preset.transform[scripts];

module.exports = {
  preset: 'jest-expo',
  testEnvironment: '<rootDir>/src/test/environment.js',
  setupFilesAfterEnv: ['<rootDir>/src/test/setup.ts'],
  resolver: '<rootDir>/jest.resolver.js',
  // npm nests some of Expo's own packages, such as expo-modules-core, inside expo here.
  modulePaths: [path.join(__dirname, 'node_modules/expo/node_modules')],
  // 10tap publishes its TypeScript source for React Native, and d3's packages and marked only ES modules.
  transformIgnorePatterns: [expoPackages.replace('(?!(', '(?!(@10play|d3-|marked/|'), ...otherIgnored],
  transform: {
    // The app build runs the React Compiler, which babel-preset-expo turns on only for a caller that asks, as Metro does.
    [scripts]: [babelJest, { ...babel, caller: { ...babel.caller, supportsReactCompiler: true } }],
    '\\.mjs$': [babelJest, babel],
  },
  // A React 18 sits at the repository root, where hoisted packages such as react-freeze would find it.
  moduleNameMapper: {
    '^react$': react,
    '^react/(.*)$': `${react}/$1`,
    '^\\./driver$': path.join(__dirname, 'src/storage/nodeDriver.ts'),
    // jest-expo would map tsconfig.json's drizzle-orm paths to its folders, skipping its exports.
    '^drizzle-orm$': 'drizzle-orm',
    '^drizzle-orm/(.*)$': 'drizzle-orm/$1',
  },
};

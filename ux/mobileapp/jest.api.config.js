const path = require('node:path');

// Runs the phone's sync on Node against the sync test host, with Node's own fetch and none of Expo's runtime.
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.api.test.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^\\./driver$': path.join(__dirname, 'src/storage/nodeDriver.ts'),
  },
};

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo/ios',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts?(x)'],
  // Watchman isn't needed for a project this size, and isn't available in every sandbox.
  watchman: false,
};

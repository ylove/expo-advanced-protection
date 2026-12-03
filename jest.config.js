/** @type {import('jest').Config} */
module.exports = {
  // Watchman isn't needed for a project this size, and isn't available in every sandbox.
  watchman: false,
  projects: [
    {
      // The JavaScript API and hook, in a React Native environment. Tests choose Platform.OS themselves.
      displayName: 'module',
      preset: 'jest-expo/ios',
      roots: ['<rootDir>/src'],
      testMatch: ['**/__tests__/**/*.test.ts?(x)'],
    },
    {
      // The config plugin runs in Node during `expo prebuild`.
      displayName: 'plugin',
      preset: 'jest-expo/node',
      roots: ['<rootDir>/plugin/src'],
      testMatch: ['**/__tests__/**/*.test.ts'],
    },
  ],
};

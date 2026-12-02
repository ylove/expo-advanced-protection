// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// Let Metro read files in the parent folder. Metro finds the module itself through the tsconfig.json
// "paths" entry, so the example runs the module's TypeScript source in ../src (the published build is
// tested separately, from the npm pack tarball: npm run test:consumer).
// `experiments.autolinkingModuleResolution` in app.json makes react, react-native and expo resolve
// to this app's copies, never to the ones the module installs in ../node_modules.
config.watchFolders = [path.resolve(__dirname, '..')];

module.exports = config;

// Runs against the packed tarball installed under node_modules (see scripts/consumer-smoke.sh).
const api = require('@ylove/expo-advanced-protection');

test('an app test can load the package without extra Jest configuration', () => {
  expect(Object.keys(api).sort()).toEqual([
    'addListener',
    'getStatus',
    'getStatusAsync',
    'isEnabled',
    'isSupported',
    'useAdvancedProtection',
  ]);
  // Jest has no native module, so this is the Expo Go path.
  expect(api.getStatus()).toEqual({
    supported: false,
    enabled: false,
    permissionGranted: false,
    apiLevel: null,
    reason: 'native_module_unavailable',
  });
});

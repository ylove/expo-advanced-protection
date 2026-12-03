// Runs against the packed tarball installed under node_modules (see scripts/consumer-smoke.sh).
const { AndroidConfig, withStaticPlugin } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

// scripts/consumer-smoke.sh runs Jest from the stand-in app's folder.
const projectRoot = process.cwd();
const packageDir = path.join(projectRoot, 'node_modules', '@ylove', 'expo-advanced-protection');

function filesIn(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(prefix, entry.name);
    return entry.isDirectory() ? filesIn(path.join(dir, entry.name), relative) : [relative];
  });
}

test('the tarball has everything an app loads, and no tests', () => {
  const files = filesIn(packageDir);
  for (const required of [
    'package.json',
    'app.plugin.js',
    'plugin/build/index.js',
    'build/index.js',
    'build/index.d.ts',
    'expo-module.config.json',
    'android/build.gradle',
    'android/consumer-rules.pro',
    'ios/YloveAdvancedProtection.podspec',
  ]) {
    expect(files).toContain(required);
  }
  expect(files.filter((file) => file.includes('__tests__'))).toEqual([]);
});

test("apps' release builds get the R8 rules that keep Android 16 classes isolated", () => {
  const gradle = fs.readFileSync(path.join(packageDir, 'android', 'build.gradle'), 'utf8');
  const named = [...gradle.matchAll(/^\s*consumerProguardFiles\s+'([^']+)'/gm)].map((m) => m[1]);
  expect(named).toEqual(['consumer-rules.pro']);
  const rules = fs.readFileSync(path.join(packageDir, 'android', named[0]), 'utf8');
  const keeps = rules.split('\n').filter((line) => line.startsWith('-keep'));
  expect(keeps).toEqual([
    '-keep,allowobfuscation class dev.yitzjordan.advancedprotection.PlatformProtectionService { *; }',
    '-keep,allowobfuscation class dev.yitzjordan.advancedprotection.PlatformProtectionService$* { *; }',
  ]);
});

test('the Android library carries the same version as the npm package', () => {
  const { version } = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
  const gradle = fs.readFileSync(path.join(packageDir, 'android', 'build.gradle'), 'utf8');
  expect([...gradle.matchAll(/^version = '([^']+)'$/gm)].map((m) => m[1])).toEqual([version]);
  expect([...gradle.matchAll(/^\s*versionName "([^"]+)"$/gm)].map((m) => m[1])).toEqual([version]);
});

test('Expo resolves the config plugin from the installed package, and it adds the permission', async () => {
  const config = withStaticPlugin(
    { name: 'consumer', slug: 'consumer' },
    { plugin: '@ylove/expo-advanced-protection', projectRoot }
  );
  const manifest = { manifest: { $: {}, 'uses-permission': [] } };
  const result = await config.mods.android.manifest({
    ...config,
    modResults: manifest,
    modRequest: {
      platform: 'android',
      modName: 'manifest',
      projectRoot,
      platformProjectRoot: path.join(projectRoot, 'android'),
      introspect: false,
      ignoreExistingNativeFiles: false,
    },
  });
  expect(AndroidConfig.Permissions.getPermissions(result.modResults)).toEqual([
    'android.permission.QUERY_ADVANCED_PROTECTION_MODE',
  ]);
});

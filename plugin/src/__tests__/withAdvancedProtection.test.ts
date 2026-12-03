import type { ExpoConfig } from 'expo/config';
import {
  AndroidConfig,
  type ExportedConfig,
  type ExportedConfigWithProps,
} from 'expo/config-plugins';

import withAdvancedProtection, {
  addQueryPermission,
  QUERY_ADVANCED_PROTECTION_MODE,
} from '../index';

type Manifest = AndroidConfig.Manifest.AndroidManifest;

/** A manifest like the one `expo prebuild` generates, with a permission already present. */
function prebuildManifest(): Manifest {
  return {
    manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      'uses-permission': [{ $: { 'android:name': 'android.permission.INTERNET' } }],
      application: [{ $: { 'android:name': '.MainApplication' } }],
    },
  } as Manifest;
}

function baseConfig(): ExpoConfig {
  return { name: 'test-app', slug: 'test-app' };
}

/** Runs the Android manifest mod the plugin registered, the way `expo prebuild` would. */
async function runManifestMod(config: ExpoConfig, manifest: Manifest): Promise<Manifest> {
  const mod = (config as ExportedConfig).mods?.android?.manifest;
  if (!mod) return manifest;
  const result = (await mod({
    ...config,
    modResults: manifest,
    modRequest: {
      platform: 'android',
      modName: 'manifest',
      projectRoot: '/project',
      platformProjectRoot: '/project/android',
      introspect: false,
      ignoreExistingNativeFiles: false,
    },
  } as unknown as ExportedConfigWithProps<Manifest>)) as ExportedConfigWithProps<Manifest>;
  return result.modResults;
}

function permissionsOf(manifest: Manifest): string[] {
  return AndroidConfig.Permissions.getPermissions(manifest);
}

describe('withAdvancedProtection', () => {
  it('adds QUERY_ADVANCED_PROTECTION_MODE and keeps existing permissions', async () => {
    const manifest = await runManifestMod(withAdvancedProtection(baseConfig()), prebuildManifest());
    expect(permissionsOf(manifest)).toEqual([
      'android.permission.INTERNET',
      QUERY_ADVANCED_PROTECTION_MODE,
    ]);
    // The exact element: a name and nothing else (no tools:node, no maxSdkVersion).
    expect(manifest.manifest['uses-permission']).toEqual([
      { $: { 'android:name': 'android.permission.INTERNET' } },
      { $: { 'android:name': QUERY_ADVANCED_PROTECTION_MODE } },
    ]);
  });

  it('adds it exactly once when the mod runs twice', async () => {
    const config = withAdvancedProtection(baseConfig());
    const once = await runManifestMod(config, prebuildManifest());
    const twice = await runManifestMod(config, once);
    expect(permissionsOf(twice).filter((p) => p === QUERY_ADVANCED_PROTECTION_MODE)).toHaveLength(
      1
    );
  });

  it('runs once even if the plugin is listed twice', () => {
    const config = withAdvancedProtection(baseConfig()) as ExportedConfig;
    const manifestMod = config.mods?.android?.manifest;
    expect(manifestMod).toBeDefined();
    // A second application would chain a new manifest mod; the run-once wrapper skips it.
    const again = withAdvancedProtection(config) as ExportedConfig;
    expect(again.mods?.android?.manifest).toBe(manifestMod);
  });

  it('does nothing to the manifest when injectPermission is false', async () => {
    const config = withAdvancedProtection(baseConfig(), { injectPermission: false });
    expect((config as ExportedConfig).mods?.android?.manifest).toBeUndefined();
    const manifest = await runManifestMod(config, prebuildManifest());
    expect(permissionsOf(manifest)).toEqual(['android.permission.INTERNET']);
  });

  it('changes nothing in the manifest except adding the permission', async () => {
    const before = prebuildManifest();
    const after = await runManifestMod(withAdvancedProtection(baseConfig()), prebuildManifest());
    const { 'uses-permission': _beforePermissions, ...beforeRest } = before.manifest;
    const { 'uses-permission': _afterPermissions, ...afterRest } = after.manifest;
    expect(afterRest).toEqual(beforeRest);
  });

  it('accepts injectPermission: true and no options', async () => {
    for (const config of [
      withAdvancedProtection(baseConfig(), { injectPermission: true }),
      withAdvancedProtection(baseConfig(), undefined),
    ]) {
      const manifest = await runManifestMod(config, prebuildManifest());
      expect(permissionsOf(manifest)).toContain(QUERY_ADVANCED_PROTECTION_MODE);
    }
  });

  it.each([
    ['a string', 'false'],
    ['an array', [false]],
    ['a non-boolean injectPermission', { injectPermission: 'no' }],
    ['a misspelled option', { injectPermissions: false }],
    ['a differently capitalized option', { InjectPermission: false }],
  ])('rejects %s as options with a clear error', (_label, options) => {
    expect(() => withAdvancedProtection(baseConfig(), options as never)).toThrow(
      /@ylove\/expo-advanced-protection/
    );
  });

  it('names the unknown option in the error', () => {
    expect(() =>
      withAdvancedProtection(baseConfig(), { injectPermissions: false } as never)
    ).toThrow(/Unknown plugin option "injectPermissions"/);
  });

  it('rejects a second listing with different options instead of ignoring it', () => {
    // For example: `npx expo install` added a bare entry, and a configured one was added below it.
    const first = withAdvancedProtection(baseConfig());
    expect(() => withAdvancedProtection(first, { injectPermission: false })).toThrow(
      /listed more than once/
    );
  });

  it('validates a second listing even though it would not run', () => {
    const first = withAdvancedProtection(baseConfig());
    expect(() => withAdvancedProtection(first, { injectPermission: 'nope' } as never)).toThrow(
      /must be true or false/
    );
  });

  it('accepts a second listing with the same options', () => {
    const first = withAdvancedProtection(baseConfig(), { injectPermission: true });
    expect(() => withAdvancedProtection(first)).not.toThrow();
  });
});

describe('addQueryPermission', () => {
  it('adds the permission to a manifest without any', () => {
    const manifest = { manifest: { $: {} } } as Manifest;
    expect(permissionsOf(addQueryPermission(manifest))).toEqual([QUERY_ADVANCED_PROTECTION_MODE]);
  });

  it('leaves an existing declaration alone', () => {
    const manifest = prebuildManifest();
    manifest.manifest['uses-permission']?.push({
      $: { 'android:name': QUERY_ADVANCED_PROTECTION_MODE },
    });
    const before = JSON.stringify(manifest);
    addQueryPermission(manifest);
    expect(JSON.stringify(manifest)).toBe(before);
  });
});

import {
  AndroidConfig,
  type ConfigPlugin,
  createRunOncePlugin,
  withAndroidManifest,
} from 'expo/config-plugins';

// Resolved from plugin/build/index.js at run time: the package's own package.json.
const pkg = require('../../package.json') as { name: string; version: string };

export const QUERY_ADVANCED_PROTECTION_MODE = 'android.permission.QUERY_ADVANCED_PROTECTION_MODE';

export interface AdvancedProtectionPluginOptions {
  /** Set false to skip adding the Android manifest permission (default: true). */
  injectPermission?: boolean;
}

function readOptions(
  options: AdvancedProtectionPluginOptions | void
): Required<AdvancedProtectionPluginOptions> {
  if (options === undefined || options === null) return { injectPermission: true };
  if (typeof options !== 'object' || Array.isArray(options)) {
    throw new Error(
      `[${pkg.name}] Plugin options must be an object, for example { "injectPermission": false }.`
    );
  }
  const { injectPermission = true } = options;
  if (typeof injectPermission !== 'boolean') {
    throw new Error(`[${pkg.name}] "injectPermission" must be true or false.`);
  }
  return { injectPermission };
}

/**
 * Adds `<uses-permission android:name="android.permission.QUERY_ADVANCED_PROTECTION_MODE" />` to
 * the manifest unless it is already there. Returns the same manifest object. Running it twice
 * changes nothing the second time.
 */
export function addQueryPermission(
  manifest: AndroidConfig.Manifest.AndroidManifest
): AndroidConfig.Manifest.AndroidManifest {
  AndroidConfig.Permissions.ensurePermission(manifest, QUERY_ADVANCED_PROTECTION_MODE);
  return manifest;
}

/**
 * Expo config plugin: during `expo prebuild`, adds the one permission Android requires before an
 * app may read the Advanced Protection state. It adds nothing else.
 */
const withAdvancedProtection: ConfigPlugin<AdvancedProtectionPluginOptions | void> = (
  config,
  options
) => {
  const { injectPermission } = readOptions(options);
  if (!injectPermission) return config;
  return withAndroidManifest(config, (modConfig) => {
    addQueryPermission(modConfig.modResults);
    return modConfig;
  });
};

export default createRunOncePlugin(withAdvancedProtection, pkg.name, pkg.version);

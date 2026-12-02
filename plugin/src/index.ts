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
  /**
   * Set false to skip adding the Android manifest permission (default: true). The plugin only ever
   * adds the permission, never removes one, so after changing this run `npx expo prebuild --clean`.
   */
  injectPermission?: boolean;
}

const SUPPORTED_OPTIONS: readonly string[] = ['injectPermission'];

// Where the resolved options of the first listing are remembered, to catch a second listing that
// asks for something different (createRunOncePlugin would otherwise skip it without a word).
const OPTIONS_KEY = `${pkg.name}:injectPermission`;

function readOptions(
  options: AdvancedProtectionPluginOptions | void
): Required<AdvancedProtectionPluginOptions> {
  if (options === undefined || options === null) return { injectPermission: true };
  if (typeof options !== 'object' || Array.isArray(options)) {
    throw new Error(
      `[${pkg.name}] Plugin options must be an object, for example { "injectPermission": false }.`
    );
  }
  const unknown = Object.keys(options).filter((key) => !SUPPORTED_OPTIONS.includes(key));
  if (unknown.length > 0) {
    // A typo such as "injectPermissions" must not silently do the opposite of what was meant.
    throw new Error(
      `[${pkg.name}] Unknown plugin option ${unknown.map((key) => JSON.stringify(key)).join(', ')}. ` +
        `The only option is "injectPermission".`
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

const withAdvancedProtectionOnce = createRunOncePlugin<Required<AdvancedProtectionPluginOptions>>(
  (config, { injectPermission }) => {
    if (!injectPermission) return config;
    return withAndroidManifest(config, (modConfig) => {
      addQueryPermission(modConfig.modResults);
      return modConfig;
    });
  },
  pkg.name,
  pkg.version
);

/**
 * Expo config plugin: during `expo prebuild`, adds the one permission Android requires before an
 * app may read the Advanced Protection state. It adds nothing else, and never removes anything.
 *
 * Every listing's options are checked, including a second listing that the run-once guard skips.
 * Two listings that ask for different things are an error: keep one entry in "plugins".
 */
const withAdvancedProtection: ConfigPlugin<AdvancedProtectionPluginOptions | void> = (
  config,
  options
) => {
  const { injectPermission } = readOptions(options);
  const previous: unknown = config._internal?.[OPTIONS_KEY];
  if (previous !== undefined && previous !== injectPermission) {
    throw new Error(
      `[${pkg.name}] The plugin is listed more than once in "plugins", with different options. ` +
        `Keep a single entry.`
    );
  }
  const remembered = {
    ...config,
    _internal: { ...config._internal, [OPTIONS_KEY]: injectPermission },
  };
  return withAdvancedProtectionOnce(remembered, { injectPermission });
};

export default withAdvancedProtection;

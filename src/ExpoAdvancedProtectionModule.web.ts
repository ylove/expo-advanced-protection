import type { AdvancedProtectionNativeModule } from './ExpoAdvancedProtectionModule';

/**
 * There is no Advanced Protection API on the web, so there is no module to load. `index.ts` reports
 * `unsupported_platform` for web (and iOS) before it would ever look at the native module, and this
 * file keeps native-module code out of web bundles.
 */
const nativeModule: AdvancedProtectionNativeModule | null = null;

export default nativeModule;

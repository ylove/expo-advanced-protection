import { requireOptionalNativeModule } from 'expo';

/**
 * The native module's raw interface. Return values are typed `unknown` on purpose: everything that
 * crosses the native boundary is validated in `normalize.ts` before app code sees it.
 */
export interface AdvancedProtectionNativeModule {
  getStatus(): unknown;
  getStatusAsync(): Promise<unknown>;
  addListener(eventName: 'onChange', listener: (event: unknown) => void): { remove(): void };
}

/**
 * `requireOptionalNativeModule` returns null (instead of throwing at import time) when the app was
 * built without this module's native code, for example in Expo Go.
 */
const nativeModule: AdvancedProtectionNativeModule | null =
  requireOptionalNativeModule<AdvancedProtectionNativeModule>('YloveAdvancedProtection');

export default nativeModule;

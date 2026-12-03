import { Platform } from 'react-native';

import type {
  AdvancedProtectionListener,
  AdvancedProtectionStatus,
  AdvancedProtectionSubscription,
} from './ExpoAdvancedProtection.types';
import nativeModule from './ExpoAdvancedProtectionModule';
import { fallbackStatus, normalizeEvent, normalizeStatus } from './normalize';

const LOG_PREFIX = '[@ylove/expo-advanced-protection]';

/**
 * Logging must never break this package's promises ("never throws", "never rejects"). Some test
 * setups and loggers throw from console methods on purpose; that error is dropped here.
 */
function log(level: 'warn' | 'error', ...args: unknown[]): void {
  try {
    console[level](...args);
  } catch {
    // Dropped: see above.
  }
}

let warnedMissingModule = false;

function warnMissingModuleOnce(): void {
  if (warnedMissingModule || typeof __DEV__ === 'undefined' || !__DEV__) return;
  warnedMissingModule = true;
  log(
    'warn',
    `${LOG_PREFIX} The native module isn't in this build (Expo Go doesn't include it), so Advanced ` +
      `Protection is reported as "native_module_unavailable". Make a development build to test it: ` +
      `npx expo run:android`
  );
}

/**
 * Resolves the platform policy before touching native code:
 * iOS and web never support Advanced Protection, so they get `unsupported_platform` even when no
 * native module is present (Expo Go on iOS). On Android, a missing module is reported as such.
 */
function androidModuleOrFallback() {
  if (Platform.OS !== 'android') {
    return { module: null, fallback: fallbackStatus('unsupported_platform') } as const;
  }
  if (!nativeModule) {
    warnMissingModuleOnce();
    return { module: null, fallback: fallbackStatus('native_module_unavailable') } as const;
  }
  return { module: nativeModule, fallback: null } as const;
}

/**
 * Returns the current Advanced Protection status. Synchronous, never throws, and safe on every
 * platform: anything that can't be read becomes `enabled: false` with a `reason`.
 */
export function getStatus(): AdvancedProtectionStatus {
  const { module, fallback } = androidModuleOrFallback();
  if (!module) return fallback;
  try {
    return normalizeStatus(module.getStatus());
  } catch {
    return fallbackStatus('service_unavailable');
  }
}

/** The same as `getStatus()`, but asks the native module off the JavaScript thread. Never rejects. */
export async function getStatusAsync(): Promise<AdvancedProtectionStatus> {
  const { module, fallback } = androidModuleOrFallback();
  if (!module) return fallback;
  try {
    return normalizeStatus(await module.getStatusAsync());
  } catch {
    return fallbackStatus('service_unavailable');
  }
}

/** True on Android 16+ (API 36+) when the Advanced Protection service is present. */
export function isSupported(): boolean {
  return getStatus().supported;
}

/** True when Android reports Advanced Protection Mode as on. False everywhere it can't be read. */
export function isEnabled(): boolean {
  return getStatus().enabled;
}

const noopSubscription = (): AdvancedProtectionSubscription => ({ remove() {} });

/**
 * Calls `listener` whenever Advanced Protection is turned on or off (including Android 17's
 * temporary pause, where Android reports it). Android also calls it once, with the current state,
 * when the first listener subscribes.
 *
 * Returns a subscription; call `remove()` to stop. On platforms without Advanced Protection this
 * returns a subscription that does nothing. An exception thrown by `listener` is logged and does
 * not stop other listeners from being called.
 */
export function addListener(listener: AdvancedProtectionListener): AdvancedProtectionSubscription {
  if (typeof listener !== 'function') {
    throw new TypeError(`${LOG_PREFIX} addListener expects a function.`);
  }
  const { module } = androidModuleOrFallback();
  if (!module) return noopSubscription();

  // Declared before subscribing: a native side that emits during addListener must see it.
  let removed = false;
  let nativeSubscription: { remove(): void };
  try {
    nativeSubscription = module.addListener('onChange', (raw: unknown) => {
      // Expo's emitter copies its listener list before dispatching, so a listener removed by an
      // earlier listener in the same dispatch would still be called once. remove() means stop.
      if (removed) return;
      try {
        const event = normalizeEvent(raw);
        if (!event) return;
        listener(event);
      } catch (error) {
        log('error', `${LOG_PREFIX} An Advanced Protection listener threw:`, error);
      }
    });
  } catch {
    return noopSubscription();
  }

  return {
    remove() {
      if (removed) return;
      removed = true;
      try {
        nativeSubscription.remove();
      } catch {
        // Nothing useful to do: the subscription is gone either way.
      }
    },
  };
}

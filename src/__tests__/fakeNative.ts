import type { AdvancedProtectionNativeModule } from '../ExpoAdvancedProtectionModule';

/** A stand-in for the Android native module: holds a status and lets tests emit onChange events. */
export function createFakeNative(initialStatus: unknown) {
  let status: unknown = initialStatus;
  const listeners = new Set<(event: unknown) => void>();

  const module = {
    getStatus: jest.fn(() => status),
    getStatusAsync: jest.fn(async () => status),
    addListener: jest.fn((_eventName: 'onChange', listener: (event: unknown) => void) => {
      listeners.add(listener);
      return { remove: jest.fn(() => listeners.delete(listener)) };
    }),
  } satisfies AdvancedProtectionNativeModule;

  return {
    module,
    setStatus(next: unknown) {
      status = next;
    },
    emit(event: unknown) {
      for (const listener of [...listeners]) listener(event);
    },
    listenerCount: () => listeners.size,
  };
}

export const ANDROID_37_ON = {
  supported: true,
  enabled: true,
  permissionGranted: true,
  apiLevel: 37,
  reason: 'ok',
} as const;

export const ANDROID_37_OFF = { ...ANDROID_37_ON, enabled: false } as const;

export const ANDROID_37_NO_PERMISSION = {
  supported: true,
  enabled: false,
  permissionGranted: false,
  apiLevel: 37,
  reason: 'missing_permission',
} as const;

export const ANDROID_35 = {
  supported: false,
  enabled: false,
  permissionGranted: false,
  apiLevel: 35,
  reason: 'unsupported_os_version',
} as const;

type Api = typeof import('../index');

/**
 * Loads a fresh copy of the package with the given platform and native module, so module-level
 * state (the one-time warning) starts clean in every test.
 *
 * Uses resetModules rather than isolateModules: react-native resolves `Platform` lazily, and a lazy
 * require that runs after isolateModules returns would get a different copy of Platform.
 */
export function loadApi(os: 'android' | 'ios' | 'web', nativeModule: unknown): Api {
  jest.resetModules();
  jest.doMock('../ExpoAdvancedProtectionModule', () => ({
    __esModule: true,
    default: nativeModule,
  }));
  const { Platform } = require('react-native') as typeof import('react-native');
  jest.replaceProperty(Platform, 'OS', os);
  return require('../index') as Api;
}

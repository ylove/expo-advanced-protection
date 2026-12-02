/**
 * Why `enabled` or `supported` has the value it has.
 *
 * - `ok`: Android answered; `enabled` is the real state.
 * - `unsupported_platform`: iOS or web. There is no Advanced Protection API to ask.
 * - `unsupported_os_version`: Android 15 (API 35) or older. Advanced Protection arrived in Android 16 (API 36).
 * - `missing_permission`: the app doesn't declare `android.permission.QUERY_ADVANCED_PROTECTION_MODE`.
 *   The config plugin adds it; bare React Native apps add it by hand.
 * - `service_unavailable`: Android 16+, but the system service is missing or returned something unexpected.
 * - `native_module_unavailable`: the app was built without this module's native code (for example Expo Go).
 */
export type AdvancedProtectionReason =
  | 'ok'
  | 'unsupported_platform'
  | 'unsupported_os_version'
  | 'missing_permission'
  | 'service_unavailable'
  | 'native_module_unavailable';

export interface AdvancedProtectionStatus {
  /** True only on Android API 36+ when the Advanced Protection service is present. */
  supported: boolean;
  /**
   * True when Android reports Advanced Protection Mode as on. False when it's off, and also whenever
   * the state can't be read (see `reason`). Use it only to *add* protections: see THREAT_MODEL.md.
   */
  enabled: boolean;
  /** True when `android.permission.QUERY_ADVANCED_PROTECTION_MODE` is declared and granted. */
  permissionGranted: boolean;
  /** Android API level (`Build.VERSION.SDK_INT`) on Android; null on iOS and web, and when unknown. */
  apiLevel: number | null;
  /** Why `supported` / `enabled` have these values. */
  reason: AdvancedProtectionReason;
}

export interface AdvancedProtectionChangeEvent {
  /** The new state of Advanced Protection Mode. */
  enabled: boolean;
  /** When the native callback fired, in milliseconds since the epoch. */
  timestamp: number;
}

export interface AdvancedProtectionHookState extends AdvancedProtectionStatus {
  /**
   * When `enabled` last changed while this hook was mounted (milliseconds since the epoch), or null
   * if it hasn't changed yet. Taken from the change event, or from the clock when a re-check found the change.
   */
  lastChangedAt: number | null;
  /** Re-read the state now. The hook also does this when the app returns to the foreground. */
  refresh: () => void;
}

export type AdvancedProtectionListener = (event: AdvancedProtectionChangeEvent) => void;

/** Returned by `addListener`. Call `remove()` to stop listening; calling it again does nothing. */
export interface AdvancedProtectionSubscription {
  remove(): void;
}

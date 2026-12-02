import type {
  AdvancedProtectionChangeEvent,
  AdvancedProtectionReason,
  AdvancedProtectionStatus,
} from './ExpoAdvancedProtection.types';

const REASONS: readonly AdvancedProtectionReason[] = [
  'ok',
  'unsupported_platform',
  'unsupported_os_version',
  'missing_permission',
  'service_unavailable',
  'native_module_unavailable',
];

function isReason(value: unknown): value is AdvancedProtectionReason {
  return typeof value === 'string' && (REASONS as readonly string[]).includes(value);
}

function isApiLevel(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 10_000;
}

/** Advanced Protection arrived in Android 16. A real answer from Android can't come from older versions. */
const FIRST_API_LEVEL = 36;

/** The largest millisecond value a JavaScript `Date` can hold. */
const MAX_DATE_MS = 8.64e15;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** A status that says "not on", with the reason why. Always a fresh object. */
export function fallbackStatus(
  reason: Exclude<AdvancedProtectionReason, 'ok'>,
  apiLevel: number | null = null
): AdvancedProtectionStatus {
  return { supported: false, enabled: false, permissionGranted: false, apiLevel, reason };
}

/**
 * Turns whatever the native module returned into a well-formed status.
 *
 * Anything malformed or self-contradictory becomes `service_unavailable` with `enabled: false`.
 * Apps only add protections when `enabled` is true, so failing toward false never weakens them.
 * In particular, `enabled: true` is only passed through together with `supported: true`,
 * `permissionGranted: true` and `reason: 'ok'`, exactly as the Android module reports a real "on".
 */
export function normalizeStatus(raw: unknown): AdvancedProtectionStatus {
  if (!isRecord(raw)) return fallbackStatus('service_unavailable');

  const { supported, enabled, permissionGranted, apiLevel, reason } = raw;
  const level = isApiLevel(apiLevel) ? apiLevel : null;

  if (
    typeof supported !== 'boolean' ||
    typeof enabled !== 'boolean' ||
    typeof permissionGranted !== 'boolean' ||
    !isReason(reason) ||
    (apiLevel !== null && level === null)
  ) {
    return fallbackStatus('service_unavailable', level);
  }

  const isOk = reason === 'ok';
  // "ok" means Android answered, which needs the service, the permission and Android 16 or later.
  if (isOk && !(supported && permissionGranted && level !== null && level >= FIRST_API_LEVEL))
    return fallbackStatus('service_unavailable', level);
  // "enabled" can only be true when Android answered.
  if (enabled && !isOk) return fallbackStatus('service_unavailable', level);

  return { supported, enabled, permissionGranted, apiLevel: level, reason };
}

/** Validates a native `onChange` payload. Returns null for anything malformed (the event is dropped). */
export function normalizeEvent(raw: unknown): AdvancedProtectionChangeEvent | null {
  if (!isRecord(raw)) return null;
  // Read each field exactly once, then validate and return the copies: a value that changes between
  // reads (a getter or Proxy) can't pass the check with one value and be returned with another.
  const { enabled, timestamp } = raw;
  if (typeof enabled !== 'boolean') return null;
  return {
    enabled,
    timestamp:
      typeof timestamp === 'number' &&
      Number.isFinite(timestamp) &&
      timestamp > 0 &&
      timestamp <= MAX_DATE_MS
        ? timestamp
        : Date.now(),
  };
}

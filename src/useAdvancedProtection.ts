import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import type {
  AdvancedProtectionChangeEvent,
  AdvancedProtectionHookState,
  AdvancedProtectionStatus,
} from './ExpoAdvancedProtection.types';
// From './api', not './index', so index.ts and this file don't import each other.
import { addListener, getStatus } from './api';

interface HookInternalState {
  status: AdvancedProtectionStatus;
  lastChangedAt: number | null;
}

function sameStatus(a: AdvancedProtectionStatus, b: AdvancedProtectionStatus): boolean {
  return (
    a.supported === b.supported &&
    a.enabled === b.enabled &&
    a.permissionGranted === b.permissionGranted &&
    a.apiLevel === b.apiLevel &&
    a.reason === b.reason
  );
}

/**
 * Applies a newly read status. Returns `prev` itself when nothing changed, so React skips the render.
 *
 * A re-read that fails (`service_unavailable`) after Android has answered (`ok`) keeps Android's last
 * answer. Turning a known "on" into "off" because one read failed would silently drop an app's extra
 * protections, while the registered callback still delivers every real change.
 */
function withStatus(
  prev: HookInternalState,
  next: AdvancedProtectionStatus,
  changedAt: number
): HookInternalState {
  if (sameStatus(prev.status, next)) return prev;
  if (prev.status.reason === 'ok' && next.reason === 'service_unavailable') return prev;
  return {
    status: next,
    lastChangedAt: next.enabled !== prev.status.enabled ? changedAt : prev.lastChangedAt,
  };
}

/** Advanced Protection arrived in Android 16 (API 36). */
const FIRST_API_LEVEL = 36;

/** True when a failed read still says enough to rule out a real event: old Android, or no permission. */
function rulesOutEvents(status: AdvancedProtectionStatus): boolean {
  return (
    status.apiLevel !== null && (status.apiLevel < FIRST_API_LEVEL || !status.permissionGranted)
  );
}

/**
 * The status after an `onChange` event. An event is Android's answer too:
 *
 * - While the status is "ok", the event carries everything that changed.
 * - Otherwise the read taken when the event arrived (`fresh`) decides, with one exception. A read
 *   that works is at least as new as the event and has every field. A read that says Android can't
 *   be asked (missing permission, old Android, no native module) stands: no real event arrives then.
 * - The exception: that read failed (`service_unavailable`), and neither it nor the status before
 *   it says the device is too old or the permission is missing. The event is then still Android
 *   answering, and Android only delivers events to an app that has the service and the
 *   permission. Dropping it would leave the hook "off" while Android says "on". `apiLevel` is
 *   whatever the reads knew: null when the native call itself threw.
 */
function afterEvent(
  prev: AdvancedProtectionStatus,
  event: AdvancedProtectionChangeEvent,
  fresh: AdvancedProtectionStatus
): AdvancedProtectionStatus {
  if (prev.reason === 'ok') return { ...prev, enabled: event.enabled };
  if (fresh.reason !== 'service_unavailable') return fresh;
  if (rulesOutEvents(prev) || rulesOutEvents(fresh)) return fresh;
  return {
    supported: true,
    enabled: event.enabled,
    permissionGranted: true,
    apiLevel: fresh.apiLevel ?? prev.apiLevel,
    reason: 'ok',
  };
}

/**
 * React hook with the live Advanced Protection status.
 *
 * - Reads the state synchronously on first render, so there is no "loading" phase.
 * - Updates when Android reports a change, and re-checks when the app returns to the foreground,
 *   in case a change while the app was in the background didn't arrive as an event.
 * - Once Android has answered, a failed re-read keeps that answer (see `withStatus`).
 * - An event counts as Android's answer even when the reads so far have failed (see `afterEvent`).
 * - `lastChangedAt` only moves when `enabled` actually changes. Android repeats the current state
 *   once when a callback is registered; that repeat is not a change.
 * - Unsubscribes on unmount.
 */
export function useAdvancedProtection(): AdvancedProtectionHookState {
  const [state, setState] = useState<HookInternalState>(() => ({
    status: getStatus(),
    lastChangedAt: null,
  }));

  const refresh = useCallback(() => {
    const next = getStatus();
    setState((prev) => withStatus(prev, next, Date.now()));
  }, []);

  useEffect(() => {
    const subscription = addListener((event) => {
      // Read before setState: state updaters must be pure (StrictMode calls them twice).
      const fresh = getStatus();
      const now = Date.now();
      setState((prev) => {
        const next = afterEvent(prev.status, event, fresh);
        // The event's time when the event is what changed the value; the clock when the read did
        // (the read can be newer than the event, so the event's time would be too early).
        return withStatus(prev, next, next.enabled === event.enabled ? event.timestamp : now);
      });
    });

    // Re-read once subscribed. If another listener already registered the native callback, Android
    // won't repeat the current state for us, so this closes the gap since the first render. This is
    // the subscribe-then-read step useSyncExternalStore also performs; it only re-renders if the
    // state really changed in that gap (withStatus returns the previous state otherwise).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();

    const appStateSubscription = AppState.addEventListener('change', (appState) => {
      if (appState === 'active') refresh();
    });

    return () => {
      subscription.remove();
      appStateSubscription.remove();
    };
  }, [refresh]);

  return useMemo(
    () => ({ ...state.status, lastChangedAt: state.lastChangedAt, refresh }),
    [state, refresh]
  );
}

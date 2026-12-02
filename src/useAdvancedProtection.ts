import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import type {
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

/**
 * React hook with the live Advanced Protection status.
 *
 * - Reads the state synchronously on first render, so there is no "loading" phase.
 * - Updates when Android reports a change, and re-checks when the app returns to the foreground,
 *   in case a change while the app was in the background didn't arrive as an event.
 * - Once Android has answered, a failed re-read keeps that answer (see `withStatus`).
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
      setState((prev) => {
        if (event.enabled === prev.status.enabled) return prev; // registration repeat or duplicate
        // While the status is "ok", the event carries everything that changed. Otherwise (for
        // example the first event after the permission appeared) use the full status read above.
        const next: AdvancedProtectionStatus =
          prev.status.reason === 'ok' ? { ...prev.status, enabled: event.enabled } : fresh;
        return withStatus(prev, next, event.timestamp);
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

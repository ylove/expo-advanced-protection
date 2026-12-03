import { act, renderHook } from '@testing-library/react-native';
import { StrictMode } from 'react';
import { AppState, Platform } from 'react-native';
import type { AppStateStatus } from 'react-native';

import { useAdvancedProtection } from '../index';
import {
  ANDROID_37_NO_PERMISSION,
  ANDROID_37_OFF,
  ANDROID_37_ON,
  createFakeNative,
} from './fakeNative';

// The hook reads the native module through api.ts; each test installs its own fake here.
let mockNative: ReturnType<typeof createFakeNative>['module'] | null = null;
jest.mock('../ExpoAdvancedProtectionModule', () => ({
  __esModule: true,
  get default() {
    return mockNative;
  },
}));

let fake: ReturnType<typeof createFakeNative>;
let appStateHandler: ((state: AppStateStatus) => void) | undefined;
let appStateRemove: jest.Mock;

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  fake = createFakeNative(ANDROID_37_OFF);
  mockNative = fake.module;
  appStateHandler = undefined;
  appStateRemove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appStateHandler = handler as (state: AppStateStatus) => void;
    return { remove: appStateRemove } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  jest.spyOn(Date, 'now').mockReturnValue(1_000);
});

afterEach(() => {
  jest.restoreAllMocks();
});

function status(result: { current: ReturnType<typeof useAdvancedProtection> | null }) {
  if (!result.current) throw new Error('hook has not rendered');
  const { refresh: _refresh, ...rest } = result.current;
  return rest;
}

it('reads the status synchronously on the first render', async () => {
  fake.setStatus(ANDROID_37_ON);
  const { result } = await renderHook(() => useAdvancedProtection());
  expect(status(result)).toEqual({ ...ANDROID_37_ON, lastChangedAt: null });
  expect(typeof result.current.refresh).toBe('function');
});

it('follows on -> off -> on, as with Android 17 pausing and re-enabling', async () => {
  const { result } = await renderHook(() => useAdvancedProtection());
  expect(result.current.enabled).toBe(false);

  await act(() => {
    fake.setStatus(ANDROID_37_ON);
    fake.emit({ enabled: true, timestamp: 10_000 });
  });
  expect(status(result)).toEqual({ ...ANDROID_37_ON, lastChangedAt: 10_000 });

  await act(() => {
    fake.setStatus(ANDROID_37_OFF); // paused
    fake.emit({ enabled: false, timestamp: 20_000 });
  });
  expect(status(result)).toEqual({ ...ANDROID_37_OFF, lastChangedAt: 20_000 });

  await act(() => {
    fake.setStatus(ANDROID_37_ON); // re-enabled automatically 3 hours later
    fake.emit({ enabled: true, timestamp: 10_820_000 });
  });
  expect(status(result)).toEqual({ ...ANDROID_37_ON, lastChangedAt: 10_820_000 });
});

it("believes an event when every read has failed: an event is Android's answer too", async () => {
  // The first read, the read after subscribing and the read at event time all fail.
  fake.module.getStatus.mockImplementation(() => {
    throw new Error('binder error');
  });
  const { result } = await renderHook(() => useAdvancedProtection());
  expect(status(result)).toMatchObject({ enabled: false, reason: 'service_unavailable' });

  await act(() => fake.emit({ enabled: true, timestamp: 10_000 }));
  expect(status(result)).toEqual({
    supported: true,
    enabled: true,
    permissionGranted: true,
    apiLevel: null, // no read has worked yet, so the API level isn't known
    reason: 'ok',
    lastChangedAt: 10_000,
  });

  // A foreground re-check that still fails keeps Android's answer.
  await act(() => appStateHandler?.('active'));
  expect(status(result)).toMatchObject({ enabled: true, reason: 'ok', lastChangedAt: 10_000 });

  // Once reads work again, the full status replaces the one built from the event.
  fake.module.getStatus.mockImplementation(() => ANDROID_37_ON);
  await act(() => appStateHandler?.('active'));
  expect(status(result)).toEqual({ ...ANDROID_37_ON, lastChangedAt: 10_000 });
});

it("doesn't believe an event while a read says Android can't be asked", async () => {
  // Without the permission Android never delivers events, so an event here isn't Android's.
  fake.setStatus(ANDROID_37_NO_PERMISSION);
  const { result } = await renderHook(() => useAdvancedProtection());
  await act(() => fake.emit({ enabled: true, timestamp: 10_000 }));
  expect(status(result)).toEqual({ ...ANDROID_37_NO_PERMISSION, lastChangedAt: null });

  // Nor once a later read fails outright: the hook already knows the permission is missing.
  fake.module.getStatus.mockImplementation(() => {
    throw new Error('binder error');
  });
  await act(() => fake.emit({ enabled: true, timestamp: 20_000 }));
  expect(status(result)).toMatchObject({ enabled: false });
});

it.each([
  ['the service and the permission are both missing', { apiLevel: 37, permissionGranted: false }],
  ['the device is older than Android 16', { apiLevel: 35, permissionGranted: true }],
])("doesn't believe an event when a failed read says %s", async (_name, fields) => {
  fake.setStatus({ supported: false, enabled: false, reason: 'service_unavailable', ...fields });
  const { result } = await renderHook(() => useAdvancedProtection());
  await act(() => fake.emit({ enabled: true, timestamp: 10_000 }));
  expect(status(result)).toMatchObject({ enabled: false, reason: 'service_unavailable' });
});

it('believes an event after failed reads shaped the way the Android module reports them', async () => {
  // A binder error inside the native module: the API level and the permission are known.
  fake.setStatus({
    supported: false,
    enabled: false,
    permissionGranted: true,
    apiLevel: 37,
    reason: 'service_unavailable',
  });
  const { result } = await renderHook(() => useAdvancedProtection());
  await act(() => fake.emit({ enabled: true, timestamp: 10_000 }));
  expect(status(result)).toEqual({ ...ANDROID_37_ON, lastChangedAt: 10_000 });
});

it('dates a change by the clock when a newer read, not the event, is what changed the value', async () => {
  // Reads fail at mount. Android's repeat ("off", at 1,000) is still queued when the user turns
  // protection on and reads recover; the repeat then arrives with the newer read saying "on".
  fake.module.getStatus.mockImplementation(() => {
    throw new Error('binder error');
  });
  const { result } = await renderHook(() => useAdvancedProtection());
  fake.module.getStatus.mockImplementation(() => ANDROID_37_ON);
  jest.spyOn(Date, 'now').mockReturnValue(9_000);
  await act(() => fake.emit({ enabled: false, timestamp: 1_000 }));
  expect(status(result)).toEqual({ ...ANDROID_37_ON, lastChangedAt: 9_000 });
});

it('ignores the repeat Android sends when the callback is registered', async () => {
  const { result } = await renderHook(() => useAdvancedProtection());
  const before = result.current;
  await act(() => {
    fake.emit({ enabled: false, timestamp: 5_000 });
  });
  expect(result.current).toBe(before);
  expect(result.current.lastChangedAt).toBeNull();
});

it('refresh() re-reads the status and records a change', async () => {
  const { result } = await renderHook(() => useAdvancedProtection());
  jest.spyOn(Date, 'now').mockReturnValue(7_000);
  fake.setStatus(ANDROID_37_ON);
  await act(() => result.current.refresh());
  expect(status(result)).toEqual({ ...ANDROID_37_ON, lastChangedAt: 7_000 });

  // Refreshing without a change keeps the old timestamp.
  jest.spyOn(Date, 'now').mockReturnValue(8_000);
  await act(() => result.current.refresh());
  expect(result.current.lastChangedAt).toBe(7_000);
});

it('re-checks when the app returns to the foreground, and only then', async () => {
  const { result } = await renderHook(() => useAdvancedProtection());
  expect(appStateHandler).toBeDefined();
  const callsAfterMount = fake.module.getStatus.mock.calls.length;

  fake.setStatus(ANDROID_37_ON);
  await act(() => appStateHandler?.('background'));
  expect(fake.module.getStatus.mock.calls.length).toBe(callsAfterMount);
  expect(result.current.enabled).toBe(false);

  await act(() => appStateHandler?.('active'));
  expect(result.current.enabled).toBe(true);
  expect(result.current.lastChangedAt).toBe(1_000);
});

it('re-reads after subscribing, to catch a change since the first render', async () => {
  fake.module.getStatus.mockReturnValueOnce(ANDROID_37_OFF); // first render
  fake.setStatus(ANDROID_37_ON); // changed before the effect ran
  const { result } = await renderHook(() => useAdvancedProtection());
  expect(status(result)).toEqual({ ...ANDROID_37_ON, lastChangedAt: 1_000 });
});

it('re-reads the full status when an event arrives while the status is not "ok"', async () => {
  fake.setStatus(ANDROID_37_NO_PERMISSION);
  const { result } = await renderHook(() => useAdvancedProtection());
  expect(result.current.reason).toBe('missing_permission');

  await act(() => {
    fake.setStatus(ANDROID_37_ON);
    fake.emit({ enabled: true, timestamp: 3_000 });
  });
  expect(status(result)).toEqual({ ...ANDROID_37_ON, lastChangedAt: 3_000 });
});

it('stops listening on unmount', async () => {
  const { unmount } = await renderHook(() => useAdvancedProtection());
  expect(fake.listenerCount()).toBe(1);
  await unmount();
  expect(fake.listenerCount()).toBe(0);
  expect(appStateRemove).toHaveBeenCalledTimes(1);
});

it('keeps refresh() stable across renders', async () => {
  const { result } = await renderHook(() => useAdvancedProtection());
  const first = result.current.refresh;
  await act(() => {
    fake.setStatus(ANDROID_37_ON);
    fake.emit({ enabled: true, timestamp: 2_000 });
  });
  expect(result.current.refresh).toBe(first);
});

it('reports unsupported_platform on iOS and never subscribes natively', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  fake.setStatus(ANDROID_37_ON);
  const { result, unmount } = await renderHook(() => useAdvancedProtection());
  expect(status(result)).toEqual({
    supported: false,
    enabled: false,
    permissionGranted: false,
    apiLevel: null,
    reason: 'unsupported_platform',
    lastChangedAt: null,
  });
  expect(fake.module.addListener).not.toHaveBeenCalled();
  await unmount();
});

it('does not re-render when a re-check finds nothing new', async () => {
  const { result } = await renderHook(() => useAdvancedProtection());
  const before = result.current;
  await act(() => result.current?.refresh());
  await act(() => appStateHandler?.('active'));
  expect(result.current).toBe(before);
});

it("keeps Android's last answer when a re-check fails, and records no change", async () => {
  fake.setStatus(ANDROID_37_ON);
  const { result } = await renderHook(() => useAdvancedProtection());
  const before = result.current;

  fake.module.getStatus.mockImplementation(() => {
    throw new Error('binder died');
  });
  await act(() => result.current.refresh());
  await act(() => appStateHandler?.('active'));
  expect(result.current).toBe(before);
  expect(status(result)).toEqual({ ...ANDROID_37_ON, lastChangedAt: null });

  // Real changes still arrive through the callback while reads are failing.
  await act(() => {
    fake.emit({ enabled: false, timestamp: 9_000 });
  });
  expect(status(result)).toEqual({ ...ANDROID_37_OFF, lastChangedAt: 9_000 });
});

it('reads the native status outside the state updater (StrictMode runs updaters twice)', async () => {
  fake.setStatus(ANDROID_37_NO_PERMISSION);
  const { result } = await renderHook(() => useAdvancedProtection(), { wrapper: StrictMode });
  const callsBefore = fake.module.getStatus.mock.calls.length;
  await act(() => {
    fake.setStatus(ANDROID_37_ON);
    fake.emit({ enabled: true, timestamp: 3_000 });
  });
  // One read per event, even though StrictMode runs the state updater twice.
  expect(fake.module.getStatus.mock.calls.length).toBe(callsBefore + 1);
  expect(result.current.enabled).toBe(true);
});

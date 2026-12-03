import { act, renderHook } from '@testing-library/react-native';
import { AppState, Platform } from 'react-native';
import type { AppStateStatus } from 'react-native';

import type { AdvancedProtectionNativeModule } from '../ExpoAdvancedProtectionModule';
import { useAdvancedProtection } from '../index';

// A model check of the hook: every short sequence of things that can happen to it, against a
// simulated Android. The other hook tests each pin one scenario; this one looks for the scenario
// nobody thought of.
//
// What it leaves out: it mounts one hook, failed reads are a thrown native call, and it doesn't
// check lastChangedAt. A second hook that mounts while reads fail gets no event of its own (Android
// repeats the state for the first listener only); that case is a known limitation, not modelled.

let mockNative: AdvancedProtectionNativeModule | null = null;
jest.mock('../ExpoAdvancedProtectionModule', () => ({
  __esModule: true,
  get default() {
    return mockNative;
  },
}));

const ACTIONS = [
  'flip', // the user turns Advanced Protection on or off: Android queues an event
  'deliver', // the oldest queued event reaches JavaScript
  'foreground', // the app returns to the foreground: the hook re-reads
  'readsFail', // status reads start failing (a binder error)
  'readsWork', // status reads work again
] as const;
type Action = (typeof ACTIONS)[number];

function* sequences(length: number): Generator<Action[]> {
  if (length === 0) {
    yield [];
    return;
  }
  for (const rest of sequences(length - 1)) for (const action of ACTIONS) yield [...rest, action];
}

const MAX_LENGTH = 4;

afterEach(() => {
  jest.restoreAllMocks();
});

it('agrees with Android during and after every sequence of changes, events, re-reads and failed reads', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  let appStateHandler: ((state: AppStateStatus) => void) | undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appStateHandler = handler as (state: AppStateStatus) => void;
    return { remove() {} } as unknown as ReturnType<typeof AppState.addEventListener>;
  });

  const wrong: string[] = [];
  let runs = 0;

  for (const startsOn of [true, false]) {
    for (const startsFailing of [true, false]) {
      for (let length = 0; length <= MAX_LENGTH; length++) {
        for (const sequence of sequences(length)) {
          runs++;
          let truth = startsOn;
          let readsFail = startsFailing;
          const queued: boolean[] = [];
          const listeners = new Set<(event: unknown) => void>();
          // True once Android's current answer has reached JavaScript: a read that worked, or
          // the newest event, since the last change.
          let answered = false;

          mockNative = {
            getStatus: () => {
              if (readsFail) throw new Error('binder error');
              answered = true;
              return {
                supported: true,
                enabled: truth,
                permissionGranted: true,
                apiLevel: 37,
                reason: 'ok',
              };
            },
            getStatusAsync: async () => null,
            addListener: (_eventName, listener) => {
              // Expo registers the Android callback for the first listener only, and Android
              // repeats the current state when a callback registers.
              if (listeners.size === 0) queued.push(truth);
              listeners.add(listener);
              return { remove: () => listeners.delete(listener) };
            },
          };

          const { result, unmount } = await renderHook(() => useAdvancedProtection());

          const deliver = async () => {
            const enabled = queued.shift();
            if (enabled === undefined) return;
            if (queued.length === 0) answered = true;
            await act(() => {
              for (const listener of [...listeners]) listener({ enabled, timestamp: 5_000 });
            });
          };

          const check = (steps: Action[]) => {
            const { reason, enabled } = result.current;
            const outcome =
              `starts ${startsOn ? 'on' : 'off'}, reads ${startsFailing ? 'failing' : 'working'}, ` +
              `[${steps.join(', ')}]: Android says ${truth ? 'on' : 'off'}, ` +
              `the hook says ${reason} / ${enabled ? 'on' : 'off'}`;
            // Checked whenever no event is on its way. While one is, the hook follows events in
            // the order Android sent them, so an older event can briefly override a newer read
            // until the newest event lands.
            if (queued.length > 0) return;
            // The hook never claims an answer from Android that differs from Android's.
            if (reason === 'ok' && enabled !== truth) wrong.push(`wrong answer: ${outcome}`);
            // Once Android's current answer has arrived, by either route, the hook has it.
            if (answered && enabled !== truth) wrong.push(`missed: ${outcome}`);
          };

          check([]);
          for (const [index, action] of sequence.entries()) {
            if (action === 'flip') {
              truth = !truth;
              answered = false;
              queued.push(truth);
            } else if (action === 'deliver') {
              await deliver();
            } else if (action === 'foreground') {
              await act(() => appStateHandler?.('active'));
            } else {
              readsFail = action === 'readsFail';
            }
            check(sequence.slice(0, index + 1));
          }
          // Every event Android sent arrives in the end.
          while (queued.length > 0) await deliver();
          check([...sequence, 'deliver']);

          await unmount();
        }
      }
    }
  }

  expect(wrong).toEqual([]);
  // 4 starting points x (1 + 5 + 25 + 125 + 625) sequences.
  expect(runs).toBe(3124);
}, 120_000);

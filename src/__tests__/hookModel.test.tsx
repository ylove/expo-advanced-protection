import { act, renderHook } from '@testing-library/react-native';
import { AppState, Platform } from 'react-native';
import type { AppStateStatus } from 'react-native';

import type { AdvancedProtectionNativeModule } from '../ExpoAdvancedProtectionModule';
import { useAdvancedProtection } from '../index';

// A model check of the hook: every short sequence of things that can happen to it, against a
// simulated Android. The other hook tests each pin one scenario; this one looks for the scenario
// nobody thought of.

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

it('ends up agreeing with Android after every sequence of changes, events, re-reads and failed reads', async () => {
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
              listeners.add(listener);
              queued.push(truth); // Android repeats the current state when a callback registers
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

          for (const action of sequence) {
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
          }
          // Every event Android sent arrives in the end.
          while (queued.length > 0) await deliver();

          const { reason, enabled } = result.current;
          const outcome =
            `starts ${startsOn ? 'on' : 'off'}, reads ${startsFailing ? 'failing' : 'working'}, ` +
            `[${sequence.join(', ')}]: Android says ${truth ? 'on' : 'off'}, ` +
            `the hook says ${reason} / ${enabled ? 'on' : 'off'}`;
          // Never claim an answer from Android that differs from Android's.
          if (reason === 'ok' && enabled !== truth) wrong.push(`wrong answer: ${outcome}`);
          // Once Android's answer has arrived, by either route, the hook has it.
          if (answered && enabled !== truth) wrong.push(`missed: ${outcome}`);

          await unmount();
        }
      }
    }
  }

  expect(wrong).toEqual([]);
  // 4 starting points x (1 + 5 + 25 + 125 + 625) sequences.
  expect(runs).toBe(3124);
}, 120_000);

import {
  ANDROID_35,
  ANDROID_37_NO_PERMISSION,
  ANDROID_37_OFF,
  ANDROID_37_ON,
  createFakeNative,
  loadApi,
} from './fakeNative';

const UNSUPPORTED_PLATFORM = {
  supported: false,
  enabled: false,
  permissionGranted: false,
  apiLevel: null,
  reason: 'unsupported_platform',
};

const NATIVE_MODULE_UNAVAILABLE = { ...UNSUPPORTED_PLATFORM, reason: 'native_module_unavailable' };
const SERVICE_UNAVAILABLE = { ...UNSUPPORTED_PLATFORM, reason: 'service_unavailable' };

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Android, API 37', () => {
  it('reports Advanced Protection on', async () => {
    const api = loadApi('android', createFakeNative(ANDROID_37_ON).module);
    expect(api.getStatus()).toEqual(ANDROID_37_ON);
    expect(await api.getStatusAsync()).toEqual(ANDROID_37_ON);
    expect(api.isSupported()).toBe(true);
    expect(api.isEnabled()).toBe(true);
  });

  it('reports Advanced Protection off (or paused)', async () => {
    const api = loadApi('android', createFakeNative(ANDROID_37_OFF).module);
    expect(api.getStatus()).toEqual(ANDROID_37_OFF);
    expect(await api.getStatusAsync()).toEqual(ANDROID_37_OFF);
    expect(api.isSupported()).toBe(true);
    expect(api.isEnabled()).toBe(false);
  });

  it('reports a missing permission', () => {
    const api = loadApi('android', createFakeNative(ANDROID_37_NO_PERMISSION).module);
    expect(api.getStatus()).toEqual(ANDROID_37_NO_PERMISSION);
    expect(api.isSupported()).toBe(true);
    expect(api.isEnabled()).toBe(false);
  });
});

describe('Android, API 35', () => {
  it('reports the OS version as unsupported', async () => {
    const api = loadApi('android', createFakeNative(ANDROID_35).module);
    expect(api.getStatus()).toEqual(ANDROID_35);
    expect(await api.getStatusAsync()).toEqual(ANDROID_35);
    expect(api.isSupported()).toBe(false);
    expect(api.isEnabled()).toBe(false);
  });
});

describe.each(['ios', 'web'] as const)('%s', (os) => {
  it('reports unsupported_platform without touching the native module', async () => {
    // Even a module that claims "on" must be ignored: there is no Advanced Protection on this platform.
    const fake = createFakeNative(ANDROID_37_ON);
    const api = loadApi(os, fake.module);
    expect(api.getStatus()).toEqual(UNSUPPORTED_PLATFORM);
    expect(await api.getStatusAsync()).toEqual(UNSUPPORTED_PLATFORM);
    expect(api.isSupported()).toBe(false);
    expect(api.isEnabled()).toBe(false);
    expect(fake.module.getStatus).not.toHaveBeenCalled();
  });

  it('reports unsupported_platform when there is no native module (Expo Go)', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const api = loadApi(os, null);
    expect(api.getStatus()).toEqual(UNSUPPORTED_PLATFORM);
    expect(warn).not.toHaveBeenCalled();
  });

  it('returns a subscription that does nothing', () => {
    const fake = createFakeNative(ANDROID_37_ON);
    const api = loadApi(os, fake.module);
    const subscription = api.addListener(() => {});
    expect(fake.module.addListener).not.toHaveBeenCalled();
    expect(() => {
      subscription.remove();
      subscription.remove();
    }).not.toThrow();
  });
});

describe('Android without the native module (Expo Go)', () => {
  it('reports native_module_unavailable and warns once in development', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const api = loadApi('android', null);
    expect(api.getStatus()).toEqual(NATIVE_MODULE_UNAVAILABLE);
    expect(await api.getStatusAsync()).toEqual(NATIVE_MODULE_UNAVAILABLE);
    expect(api.isSupported()).toBe(false);
    expect(api.isEnabled()).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('npx expo run:android');
  });

  it('returns a subscription that does nothing', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const api = loadApi('android', null);
    expect(() => api.addListener(() => {}).remove()).not.toThrow();
  });
});

describe('untrusted native data', () => {
  it.each([
    ['null', null],
    ['a string', 'enabled'],
    ['missing fields', { enabled: true }],
    ['enabled as a string', { ...ANDROID_37_ON, enabled: 'true' }],
    ['an unknown reason', { ...ANDROID_37_ON, reason: 'trust_me' }],
    ['enabled without the permission', { ...ANDROID_37_ON, permissionGranted: false }],
    ['enabled while unsupported', { ...ANDROID_37_ON, supported: false }],
    ['enabled with a non-ok reason', { ...ANDROID_37_ON, reason: 'missing_permission' }],
    ['a fractional apiLevel', { ...ANDROID_37_ON, apiLevel: 36.5 }],
    ['an apiLevel string', { ...ANDROID_37_ON, apiLevel: '37' }],
  ])('turns %s into service_unavailable with enabled: false', async (_label, raw) => {
    const api = loadApi('android', createFakeNative(raw).module);
    const status = api.getStatus();
    expect(status.enabled).toBe(false);
    expect(status.supported).toBe(false);
    expect(status.reason).toBe('service_unavailable');
    expect((await api.getStatusAsync()).enabled).toBe(false);
  });

  it('keeps a valid apiLevel when the rest is contradictory', () => {
    const api = loadApi('android', createFakeNative({ ...ANDROID_37_ON, supported: false }).module);
    expect(api.getStatus()).toEqual({ ...SERVICE_UNAVAILABLE, apiLevel: 37 });
  });

  it('drops extra fields from native data', () => {
    const api = loadApi('android', createFakeNative({ ...ANDROID_37_ON, debug: 'x' }).module);
    expect(api.getStatus()).toEqual(ANDROID_37_ON);
  });

  it('returns a fresh object on every call', () => {
    const api = loadApi('android', null);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const first = api.getStatus();
    first.enabled = true;
    expect(api.getStatus().enabled).toBe(false);
  });

  it('turns a throwing getStatus into service_unavailable', () => {
    const fake = createFakeNative(ANDROID_37_ON);
    fake.module.getStatus.mockImplementation(() => {
      throw new Error('binder died');
    });
    const api = loadApi('android', fake.module);
    expect(api.getStatus()).toEqual(SERVICE_UNAVAILABLE);
    expect(api.isEnabled()).toBe(false);
  });

  it('turns a rejected getStatusAsync into service_unavailable', async () => {
    const fake = createFakeNative(ANDROID_37_ON);
    fake.module.getStatusAsync.mockRejectedValue(new Error('binder died'));
    const api = loadApi('android', fake.module);
    await expect(api.getStatusAsync()).resolves.toEqual(SERVICE_UNAVAILABLE);
  });
});

describe('addListener on Android', () => {
  it('delivers onChange events and stops after remove()', () => {
    const fake = createFakeNative(ANDROID_37_OFF);
    const api = loadApi('android', fake.module);
    const listener = jest.fn();
    const subscription = api.addListener(listener);

    expect(fake.module.addListener).toHaveBeenCalledWith('onChange', expect.any(Function));
    fake.emit({ enabled: true, timestamp: 1_000 });
    fake.emit({ enabled: false, timestamp: 2_000 });
    expect(listener.mock.calls).toEqual([
      [{ enabled: true, timestamp: 1_000 }],
      [{ enabled: false, timestamp: 2_000 }],
    ]);

    subscription.remove();
    subscription.remove(); // idempotent
    expect(fake.listenerCount()).toBe(0);
    fake.emit({ enabled: true, timestamp: 3_000 });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('drops malformed events', () => {
    const fake = createFakeNative(ANDROID_37_OFF);
    const api = loadApi('android', fake.module);
    const listener = jest.fn();
    api.addListener(listener);
    fake.emit(null);
    fake.emit({ enabled: 'yes' });
    fake.emit({ timestamp: 5 });
    expect(listener).not.toHaveBeenCalled();
  });

  it('fills in a missing or invalid timestamp', () => {
    jest.spyOn(Date, 'now').mockReturnValue(42_000);
    const fake = createFakeNative(ANDROID_37_OFF);
    const api = loadApi('android', fake.module);
    const listener = jest.fn();
    api.addListener(listener);
    fake.emit({ enabled: true });
    fake.emit({ enabled: true, timestamp: Number.NaN });
    fake.emit({ enabled: true, timestamp: -1 });
    expect(listener.mock.calls).toEqual([
      [{ enabled: true, timestamp: 42_000 }],
      [{ enabled: true, timestamp: 42_000 }],
      [{ enabled: true, timestamp: 42_000 }],
    ]);
  });

  it('keeps calling other listeners when one throws, and logs the error', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const fake = createFakeNative(ANDROID_37_OFF);
    const api = loadApi('android', fake.module);
    const second = jest.fn();
    api.addListener(() => {
      throw new Error('listener bug');
    });
    api.addListener(second);
    fake.emit({ enabled: true, timestamp: 1 });
    expect(second).toHaveBeenCalledWith({ enabled: true, timestamp: 1 });
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('returns a no-op subscription if the native addListener throws', () => {
    const fake = createFakeNative(ANDROID_37_OFF);
    fake.module.addListener.mockImplementation(() => {
      throw new Error('no emitter');
    });
    const api = loadApi('android', fake.module);
    expect(() => api.addListener(() => {}).remove()).not.toThrow();
  });

  it('survives a native remove() that throws', () => {
    const fake = createFakeNative(ANDROID_37_OFF);
    fake.module.addListener.mockImplementation(() => ({
      remove: jest.fn(() => {
        throw new Error('already gone');
      }),
    }));
    const api = loadApi('android', fake.module);
    expect(() => api.addListener(() => {}).remove()).not.toThrow();
  });

  it('rejects a listener that is not a function', () => {
    const api = loadApi('android', createFakeNative(ANDROID_37_OFF).module);
    expect(() => api.addListener('nope' as never)).toThrow(TypeError);
  });
});

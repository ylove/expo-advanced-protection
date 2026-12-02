# expo-advanced-protection

[![CI](https://github.com/ylove/expo-advanced-protection/actions/workflows/ci.yml/badge.svg)](https://github.com/ylove/expo-advanced-protection/actions/workflows/ci.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ylove/expo-advanced-protection/badge)](https://scorecard.dev/viewer/?uri=github.com/ylove/expo-advanced-protection)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Know whether the user turned on **Android Advanced Protection Mode**, and react **live** when it's switched on, paused or turned back on, from any Expo or React Native app, with no crashes and no `Platform.OS` checks.

```tsx
const { enabled } = useAdvancedProtection();
```

> **Status: release candidate (`0.1.0-rc.1`), not on npm yet.** It's being security-tested before the first npm release. Until then, install the tarball from the [GitHub pre-release](https://github.com/ylove/expo-advanced-protection/releases) (see [Install](#install)).
>
> **Community package, not an official Expo module.** It is not affiliated with or endorsed by Expo or Google. If Expo ships an official module for Advanced Protection, this package will be deprecated in its favour, with a migration note here and on npm. Its scoped name and its own native names (`YloveAdvancedProtection`) let both be installed side by side while you migrate.

## Why

Android 16 added **Advanced Protection Mode** (AAPM): one switch that puts a phone into its most locked-down state. It blocks sideloading, turns off 2G, and more. People turn it on when they believe they're a target: journalists, activists, executives, people being stalked or scammed.

Google asks apps that hold sensitive data to **add their own protections while it's on**: stricter sign-in, no screenshots of sensitive screens, fewer risky features. This module tells your app when that's the case.

On Android 17, Google added a way to **pause Advanced Protection for three hours**, after which it turns itself back on. Checking once at startup isn't enough any more: `useAdvancedProtection()` follows changes live.

## Install

> Requires a **development build** (`npx expo run:android`, or EAS Build). Expo Go doesn't include this module's native code; there it reports `reason: "native_module_unavailable"`.

Once it's on npm:

```sh
npx expo install @ylove/expo-advanced-protection
```

Until then, install the release candidate's tarball from the [pre-release](https://github.com/ylove/expo-advanced-protection/releases):

```sh
npm install https://github.com/ylove/expo-advanced-protection/releases/download/v0.1.0-rc.1/ylove-expo-advanced-protection-0.1.0-rc.1.tgz
```

Then add the config plugin and make sure the app compiles against Android 16 or later (37, Android 17, is recommended) in `app.json`:

```json
{
  "expo": {
    "plugins": [
      "@ylove/expo-advanced-protection",
      ["expo-build-properties", { "android": { "compileSdkVersion": 37 } }]
    ]
  }
}
```

The plugin adds one line to your Android manifest, `<uses-permission android:name="android.permission.QUERY_ADVANCED_PROTECTION_MODE" />`, which Android requires before an app may read the state. It's a normal permission: granted at install, with no prompt. To manage the manifest yourself, use `["@ylove/expo-advanced-protection", { "injectPermission": false }]`.

Rebuild the app (`npx expo prebuild` / `npx expo run:android`) after adding the plugin.

## Use it

```tsx
import { useAdvancedProtection } from '@ylove/expo-advanced-protection';

export function SecurityBanner() {
  const { enabled } = useAdvancedProtection();
  return enabled ? <Text>Advanced Protection is on: extra safeguards active.</Text> : null;
}
```

That's it. The hook reads the state on the first render (no loading phase), updates when Android reports a change, re-checks when the app returns to the foreground, and cleans up on unmount.

## A real hardening recipe

Switch protections **on** while Advanced Protection is on. This example blocks screenshots and screen recording of a sensitive screen ([`expo-screen-capture`](https://docs.expo.dev/versions/latest/sdk/screen-capture/) sets Android's `FLAG_SECURE`) and refuses the weakest sign-in method:

```tsx
import { useAdvancedProtection } from '@ylove/expo-advanced-protection';
import { usePreventScreenCapture } from 'expo-screen-capture';

// Hooks can't be called conditionally, so the screen-capture block lives in its own component.
function BlockScreenCapture() {
  usePreventScreenCapture();
  return null;
}

export function AccountScreen() {
  const { enabled: hardened } = useAdvancedProtection();

  return (
    <>
      {hardened && <BlockScreenCapture />}
      {/* SignInOptions is your own component: here it drops SMS codes while hardened. */}
      <SignInOptions allowSmsCodes={!hardened} requirePasskeyOrBiometrics={hardened} />
      {/* ... */}
    </>
  );
}
```

Three rules (details in [THREAT_MODEL.md](THREAT_MODEL.md)):

1. **Only add protections when `enabled` is true. Never remove a default because it's false.** `false` also means "couldn't tell" (old Android, iOS, missing permission, Expo Go).
2. **It isn't attestation.** On a rooted or compromised device, the answer can be faked. For "is this device and app genuine?", use [Play Integrity](https://developer.android.com/google/play/integrity) and check the verdict on your server.
3. **Enforce server-side rules on the server.** If sign-in policy depends on it, have the app send it as a hint, and decide on the server what you trust.

## API

```ts
import {
  useAdvancedProtection,
  getStatus,
  getStatusAsync,
  isSupported,
  isEnabled,
  addListener,
} from '@ylove/expo-advanced-protection';
```

| Export | Returns | What it does |
|---|---|---|
| `useAdvancedProtection()` | `AdvancedProtectionHookState` | React hook: the status below, plus `lastChangedAt` and `refresh()`. Live. |
| `getStatus()` | `AdvancedProtectionStatus` | Current status, synchronously. Never throws. |
| `getStatusAsync()` | `Promise<AdvancedProtectionStatus>` | The same, queried off the JavaScript thread. Never rejects. |
| `isSupported()` | `boolean` | `getStatus().supported` |
| `isEnabled()` | `boolean` | `getStatus().enabled` |
| `addListener(listener)` | `{ remove(): void }` | Calls `listener({ enabled, timestamp })` on every change. Android also calls it once with the current state when the first listener subscribes. A no-op subscription where there's nothing to listen to. |

```ts
interface AdvancedProtectionStatus {
  supported: boolean;         // Android 16+ with the Advanced Protection service
  enabled: boolean;           // Android reports it on (false whenever it can't be read)
  permissionGranted: boolean; // QUERY_ADVANCED_PROTECTION_MODE is declared
  apiLevel: number | null;    // Android API level; null on iOS and web
  reason: AdvancedProtectionReason;
}

interface AdvancedProtectionHookState extends AdvancedProtectionStatus {
  lastChangedAt: number | null; // ms since epoch of the last real change while mounted
  refresh: () => void;          // re-read now
}
```

| `reason` | Meaning | `enabled` |
|---|---|---|
| `ok` | Android answered. | the real state |
| `unsupported_platform` | iOS or web. | `false` |
| `unsupported_os_version` | Android 15 (API 35) or older. | `false` |
| `missing_permission` | The app's manifest doesn't declare `QUERY_ADVANCED_PROTECTION_MODE` (plugin not added, or `injectPermission: false`). | `false` |
| `service_unavailable` | Android 16+, but the system service is missing or answered something unexpected. | `false` |
| `native_module_unavailable` | Android app built without this module's native code (Expo Go). | `false` |

## Platform support

| Platform | Result |
|---|---|
| **Android 16 / 17 (API 36+)** | Full support: current state plus live changes. |
| **Android 7 to 15 (API 24 to 35)** | `supported: false`, `reason: "unsupported_os_version"`. The Android 16 classes are never loaded, so there's no crash. |
| **iOS** | `supported: false`, `reason: "unsupported_platform"`. Apple's Lockdown Mode has **no public API** that apps can query, so this module doesn't guess or use private APIs. |
| **Web** | `supported: false`, `reason: "unsupported_platform"`. |
| **Expo Go** | `reason: "native_module_unavailable"` on Android (with a one-time development warning), `unsupported_platform` on iOS. |

Built and tested with **Expo SDK 58** (React Native 0.88). The peer dependency allows SDK 57, which has the same Expo Modules APIs, but CI only tests 58.

## Why live callbacks matter on Android 17

From December 2026, Android 17 lets users **pause** Advanced Protection for three hours; it then turns back on automatically. An app that checks once at startup gets this wrong both ways. Started before a pause, it stays hardened through the pause (harmless). Started during a pause, it never notices protection coming back (not harmless).

`useAdvancedProtection()` and `addListener()` follow Android's change callback, and the hook also re-checks whenever the app returns to the foreground.

**What's verified and what isn't:**

- **Verified** on an Android 16 (API 36) emulator: turning Advanced Protection on and off delivers `onChange` events live, and the status follows. A build without the permission reports `missing_permission` and receives no events.
- **Expected, not yet verified on a device:** what Android 17 reports **during the pause**. Google hasn't documented it. The most likely behaviour is that `isAdvancedProtectionEnabled()` returns `false` and the callback fires, as with turning it off; Android 17's SDK adds no separate "paused" API. If the callback didn't fire, the foreground re-check would still pick up the change. Results from real Android 17 devices are very welcome in an issue.
- **Not exposed:** the individual Android 17 "expert features" (USB protection, Wi-Fi protection, intrusion logging). Android's public API (API 36 and 37) only reports whether Advanced Protection as a whole is on.

## Bare React Native (without Expo's prebuild)

1. Make sure the app can use Expo modules: `npx install-expo-modules@latest`.
2. Install the package (see [Install](#install)).
3. Add the permission to `android/app/src/main/AndroidManifest.xml`:
   ```xml
   <uses-permission android:name="android.permission.QUERY_ADVANCED_PROTECTION_MODE" />
   ```
4. Compile with Android 16 or later: in `android/build.gradle`, `compileSdkVersion = 36` or higher (37 recommended). Below 36 the build fails early with a message saying exactly that.

## Testing on Android 16 / 17

From a clone of this repo:

```sh
npm ci && npm run build
cd example && npm ci
npx expo prebuild --clean
npx expo run:android      # with an Android 16 (API 36) or 17 (API 37) emulator or device connected
```

1. Check the permission is in the generated manifest: `grep QUERY_ADVANCED_PROTECTION_MODE android/app/src/main/AndroidManifest.xml`.
2. The app should show `Supported: yes`, `Reason: ok`, and an `OFF / PAUSED` pill.
3. Turn Advanced Protection on.
   - **Emulator:** `adb shell cmd advanced_protection set-protection-enabled true` (and `false` to turn it off).
   - **Device:** Settings → Security & privacy → Advanced Protection. The exact location varies by device.

   The pill should switch to `ON` and the event log should show the change, without restarting the app. `adb logcat -s ReactNativeJS` shows each event too.
4. **On Android 17:** pause Advanced Protection from Settings and watch the app switch to `OFF / PAUSED`. (Please report what you see: see the section above.)
5. On an Android 15 (API 35) or older emulator, the app should show `Supported: no` and `Reason: unsupported_os_version`.

The example's **[UI Preview Only]** switch changes only the demo screen, for previewing the hardened UI on devices without Advanced Protection. The library itself has no way to fake the state.

## Development

```sh
npm ci
npm run lint        # ESLint + Prettier
npm run typecheck   # module and config plugin
npm run build
npm test            # Jest: API, hook, config plugin
```

The Android unit tests and the native builds run through the example app; see `.github/workflows/ci.yml` and [CONTRIBUTING.md](CONTRIBUTING.md). How it's built and why: [docs/DESIGN.md](docs/DESIGN.md).

## Security

Report vulnerabilities privately: see [SECURITY.md](SECURITY.md). What the signal can and can't be trusted for: [THREAT_MODEL.md](THREAT_MODEL.md). The package has no runtime dependencies, makes no network calls, collects nothing, and only reads one system value.

## License

[MIT](LICENSE). Made by Yitz Jordan ([@ylove](https://github.com/ylove)).

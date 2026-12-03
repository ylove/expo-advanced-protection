# expo-advanced-protection

[![CI](https://github.com/ylove/expo-advanced-protection/actions/workflows/ci.yml/badge.svg)](https://github.com/ylove/expo-advanced-protection/actions/workflows/ci.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ylove/expo-advanced-protection/badge)](https://scorecard.dev/viewer/?uri=github.com/ylove/expo-advanced-protection)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Know whether the user turned on **Android Advanced Protection Mode**, and react **live** when it's switched on or off, from any Expo or React Native app, with no crashes and no `Platform.OS` checks. (Android 17's temporary pause is expected to look like "off", but that isn't verified yet: see [what's verified](#why-live-callbacks-matter-on-android-17).)

```tsx
const { enabled } = useAdvancedProtection();
```

> **Status: `1.0.0`, not on npm yet.** Install it from the [GitHub release](https://github.com/ylove/expo-advanced-protection/releases/tag/v1.0.0) for now (see [Install](#install)). It went through two release candidates and a security test first: see the [changelog](CHANGELOG.md).
>
> **Community package, not an official Expo module.** It is not affiliated with or endorsed by Expo or Google. If Expo ships an official module for Advanced Protection, this package will be deprecated in its favour, with a migration note here and on npm. Its scoped name and its own native names (`YloveAdvancedProtection`) let both be installed side by side while you migrate.

## Why

Android 16 added **Advanced Protection Mode** (AAPM): one switch that puts a phone into its most locked-down state. It blocks sideloading, turns off 2G, and more. People turn it on when they believe they're a target: journalists, activists, executives, people being stalked or scammed.

Google asks apps that hold sensitive data to **add their own protections while it's on**: stricter sign-in, no screenshots of sensitive screens, fewer risky features. This module tells your app when that's the case.

On Android 17, Google added a way to **pause Advanced Protection for three hours**, after which it turns itself back on ([Google's help page](https://support.google.com/android/answer/16339980), [BleepingComputer](https://www.bleepingcomputer.com/news/google/google-upgrades-android-security-and-scam-protection-features/)). Checking once at startup isn't enough any more: `useAdvancedProtection()` follows changes live.

## Install

> Requires a **development build** (`npx expo run:android`, or EAS Build). Expo Go doesn't include this module's native code; there it reports `reason: "native_module_unavailable"` on Android (and `unsupported_platform` on iOS, like every iOS build).

Install the release's tarball straight from GitHub:

```sh
npm install https://github.com/ylove/expo-advanced-protection/releases/download/v1.0.0/ylove-expo-advanced-protection-1.0.0.tgz
```

npm records the tarball's hash in your lockfile, so later installs fail if the file ever differs. The release itself is immutable: its files and tag can't be changed after publishing. To check the file before you install it, download it and ask GitHub (with the [GitHub CLI](https://cli.github.com/)), or compare its SHA-256 with the one in the release notes:

```sh
curl -fLO https://github.com/ylove/expo-advanced-protection/releases/download/v1.0.0/ylove-expo-advanced-protection-1.0.0.tgz
gh release verify-asset v1.0.0 ylove-expo-advanced-protection-1.0.0.tgz -R ylove/expo-advanced-protection
shasum -a 256 ylove-expo-advanced-protection-1.0.0.tgz   # must match the release notes
npm install ./ylove-expo-advanced-protection-1.0.0.tgz
```

Once it's on npm, this will be enough:

```sh
npx expo install @ylove/expo-advanced-protection
```

Then add the config plugin in `app.json` (`npx expo install` may already have added it; keep a single entry):

```json
{
  "expo": {
    "plugins": ["@ylove/expo-advanced-protection"]
  }
}
```

The plugin adds one line to your Android manifest, `<uses-permission android:name="android.permission.QUERY_ADVANCED_PROTECTION_MODE" />`, which Android requires before an app may read the state. It's a normal permission: granted at install, with no prompt. To manage the manifest yourself, use `["@ylove/expo-advanced-protection", { "injectPermission": false }]`. The plugin only ever adds the permission, so after changing that option run `npx expo prebuild --clean`.

The app must compile against Android 16 (API 36) or later. Expo SDK 58 already compiles against API 37, so most apps need nothing else. If your app sets a lower `compileSdkVersion` (for example through `expo-build-properties`), raise it to 36 or more; below 36, the Android build stops with a message saying so.

Rebuild the app (`npx expo prebuild` / `npx expo run:android`) after adding the plugin.

## Use it

```tsx
import { useAdvancedProtection } from '@ylove/expo-advanced-protection';
import { Text } from 'react-native';

export function SecurityBanner() {
  const { enabled } = useAdvancedProtection();
  return enabled ? <Text>Advanced Protection is on: extra safeguards active.</Text> : null;
}
```

That's it. The hook reads the state on the first render (no loading phase), updates when Android reports a change, re-checks when the app returns to the foreground, and cleans up on unmount. Once Android has answered, a re-check that fails keeps Android's answer rather than dropping to "off".

## A real hardening recipe

Switch protections **on** while Advanced Protection is on. This example blocks screenshots and screen recording of the whole app while a sensitive screen is mounted ([`expo-screen-capture`](https://docs.expo.dev/versions/latest/sdk/screen-capture/) sets Android's `FLAG_SECURE`) and refuses the weakest sign-in method:

```tsx
import { useAdvancedProtection } from '@ylove/expo-advanced-protection';
import { usePreventScreenCapture } from 'expo-screen-capture';

// Hooks can't be called conditionally, so the screen-capture block lives in its own component.
// It has its own key: with the default key, unmounting it would also lift any screen-capture
// block your app sets elsewhere with usePreventScreenCapture().
function BlockScreenCapture() {
  usePreventScreenCapture('advanced-protection');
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

Five rules (details in [THREAT_MODEL.md](THREAT_MODEL.md)):

1. **Only add protections when `enabled` is true. Never remove a default because it's false.** `false` also means "couldn't tell" (old Android, iOS, missing permission, Expo Go).
2. **It isn't attestation.** On a rooted or compromised device, the answer can be faked. For "is this device and app genuine?", use [Play Integrity](https://developer.android.com/google/play/integrity) and check the verdict on your server.
3. **Enforce server-side rules on the server.** If sign-in policy depends on it, have the app send it as a hint, and decide on the server what you trust.
4. **Decide what "off" should undo.** Following the state live means that whoever turns Advanced Protection off, or pauses it, also switches off what your app added, at that moment. That includes someone holding the unlocked phone. If a protection should outlast that, keep it on once you've seen `enabled: true` (see below).
5. **Treat the value as sensitive.** "Advanced Protection is on" marks someone who believes they're a target. Keep it out of analytics, crash reports and logs. If your server needs it (rule 3), keep it only as long as the decision needs.

For rule 4, a protection that stays on from the first time Advanced Protection is seen until the component unmounts (for example, for the rest of a signed-in session):

```tsx
import { useAdvancedProtection } from '@ylove/expo-advanced-protection';
import { useState } from 'react';

function useSeenAdvancedProtection(): boolean {
  const { enabled } = useAdvancedProtection();
  const [seen, setSeen] = useState(enabled);
  if (enabled && !seen) setSeen(true); // React renders again at once with the new value
  return seen || enabled;
}
```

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
| `addListener(listener)` | `{ remove(): void }` | Calls `listener({ enabled, timestamp })` on every change. Android also calls it once with the current state when the first listener subscribes. A no-op subscription where there's nothing to listen to. Throws a `TypeError` if `listener` isn't a function (the only export that can throw). An error thrown inside `listener` is logged and doesn't stop other listeners. |

```ts
interface AdvancedProtectionStatus {
  supported: boolean;         // Android 16+ with the Advanced Protection service
  enabled: boolean;           // Android reports it on (false whenever it can't be read)
  permissionGranted: boolean; // the permission is declared and granted (always false below Android 16, on iOS and web)
  apiLevel: number | null;    // Android API level; null on iOS, web and Expo Go, or if it couldn't be read
  reason: AdvancedProtectionReason;
}

interface AdvancedProtectionHookState extends AdvancedProtectionStatus {
  lastChangedAt: number | null; // ms since epoch when `enabled` last changed while mounted; null until then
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
| **Android 7 to 15 (API 24 to 35)** | `supported: false`, `reason: "unsupported_os_version"`. The module never creates its Android 16 classes there. CI checks the example app's minified release build for Android 16 references outside them, then runs that build on Android 7 and Android 15 emulators. |
| **iOS** | `supported: false`, `reason: "unsupported_platform"`. Apple's Lockdown Mode has **no public API** that apps can query, so this module doesn't guess or use private APIs. |
| **Web** | `supported: false`, `reason: "unsupported_platform"`. |
| **Expo Go** | `reason: "native_module_unavailable"` on Android (with a one-time development warning), `unsupported_platform` on iOS. |

Built and tested with **Expo SDK 58** (React Native 0.88), the only SDK CI tests. The peer dependency is `expo >= 58`; newer SDKs are expected to work but haven't been tested.

## Why live callbacks matter on Android 17

From December 2026, Android 17 lets users **pause** Advanced Protection for three hours; it then turns back on automatically. If Android reports the pause as "off" (expected; see below), an app that checks once at startup gets this wrong both ways. Started before a pause, it stays hardened through the pause (harmless, and sometimes what you want: see rule 4 above). Started during a pause, it never notices protection coming back (not harmless).

`useAdvancedProtection()` and `addListener()` follow Android's change callback, and the hook also re-checks whenever the app returns to the foreground.

**What's verified and what isn't:**

- **Verified in CI on every change**, on Android 16 (API 36) and Android 17 (API 37) emulators, with the example's minified release build: the app reports `ok`. Switching Advanced Protection on and off with `adb shell cmd advanced_protection` delivers exactly one `onChange` event per switch, live, and the status ends up right. A re-check while it's on (the app goes to the background and returns) keeps it on.
- **Verified in CI on every change**, on Android 7 (API 24) and Android 15 (API 35) emulators, with the same build: the app starts, survives going to the background and back, and reports `unsupported_os_version`, with no events and nothing logged by the module. API 25 to 34 (Android 7.1 to 14) aren't run.
- **Verified by hand** on an Android 16 emulator: a build without the permission reports `missing_permission` and receives no events.
- **Expected, not yet verified on a device:** what Android 17 reports **during the pause**. Google hasn't documented it, and the Android 17 emulator's shell has no pause command, so CI can't check it. The most likely behaviour is that `isAdvancedProtectionEnabled()` returns `false` and the callback fires, as with turning it off; Android 17's SDK adds no separate "paused" API. If the callback didn't fire, the hook's foreground re-check would still catch the pause when the user comes back from Settings. It would not catch the automatic re-enable three hours later if your app is open at that moment: nothing would notice until the app next returns to the foreground or you call `refresh()`. `addListener()` on its own does no re-check. Results from real Android 17 devices are very welcome in an issue.
- **Not exposed:** the individual features Android 17 groups as opt-in "expert features" (USB protection, Wi-Fi protection, intrusion logging). Android's public API (API 36 and 37) only reports whether Advanced Protection as a whole is on.

## Bare React Native (without Expo's prebuild)

1. Make sure the app can use Expo modules: `npx install-expo-modules@latest`.
2. Install the package (see [Install](#install)).
3. Add the permission to `android/app/src/main/AndroidManifest.xml`:
   ```xml
   <uses-permission android:name="android.permission.QUERY_ADVANCED_PROTECTION_MODE" />
   ```
4. Compile with Android 16 or later: in `android/build.gradle`, `compileSdkVersion = 36` or higher. Below 36 the build fails early with a message saying exactly that.
5. iOS: run `npx pod-install`. The iOS module only reports `unsupported_platform`, but autolinking still adds its pod.

## Testing on Android 16 / 17

From a clone of this repo:

```sh
npm ci --ignore-scripts && npm run build
cd example && npm ci --ignore-scripts
npx expo prebuild --clean
npx expo run:android      # with an Android 16 (API 36) or 17 (API 37) emulator or device connected
```

1. Check the permission is in the generated manifest: `grep QUERY_ADVANCED_PROTECTION_MODE android/app/src/main/AndroidManifest.xml`.
2. The app should show `Supported: yes`, `Reason: ok`, and an `OFF / PAUSED` pill.
3. Turn Advanced Protection on.
   - **Emulator:** `adb shell cmd advanced_protection set-protection-enabled true` (and `false` to turn it off).
   - **Device:** Settings → Security & privacy → Advanced Protection. The exact location varies by device.

   The pill should switch to `ON` and the event log should show the change, without restarting the app. `adb logcat -s ReactNativeJS` shows each event too.
4. **On Android 17:** pause Advanced Protection from Settings, return to the app, and note whether the pill switches to `OFF / PAUSED` and whether the event log shows an event. Then leave the app open until the pause ends, and note whether it switches back to `ON` by itself. Please report what you see in an issue (see the section above).
5. On an Android 15 (API 35) or older emulator, the app should show an `UNAVAILABLE` pill, `Supported: no` and `Reason: unsupported_os_version`.

CI does the equivalent of steps 2, 3 and 5 on emulators with `scripts/emulator-smoke.sh <app-release.apk>`. It checks the status and events the example logs, not what's on screen. You can run it against any connected emulator; it refuses to run on a real device, because it switches Advanced Protection off and on.

The example's **[UI Preview Only]** switch changes only the demo screen, for previewing the hardened UI on devices without Advanced Protection. The library itself has no API to fake the state.

## Development

```sh
npm ci --ignore-scripts
npm run lint            # ESLint + Prettier
npm run typecheck       # module and config plugin
npm run build
npm test                # Jest: API, hook, config plugin
npm run test:consumer   # loads the npm pack tarball the way an app's Jest and Expo's plugin resolver do
```

Android unit tests (need the Android SDK and JDK 17+):

```sh
cd example && npm ci --ignore-scripts && npx expo prebuild --platform android --no-install
cd android && ./gradlew :ylove-expo-advanced-protection:testDebugUnitTest
```

The native builds CI runs are in `.github/workflows/ci.yml`; see also [CONTRIBUTING.md](CONTRIBUTING.md). How it's built and why: [docs/DESIGN.md](docs/DESIGN.md).

## Security

Report vulnerabilities privately: see [SECURITY.md](SECURITY.md). What the signal can and can't be trusted for: [THREAT_MODEL.md](THREAT_MODEL.md). The package has no runtime dependencies, makes no network calls, collects nothing, and only reads the Advanced Protection state (plus the Android version and its own permission) and listens for changes.

## License

[MIT](LICENSE). Made by Yitz Jordan ([@ylove](https://github.com/ylove)).

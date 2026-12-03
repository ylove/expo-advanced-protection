# Design

## The problem

Android 16 (API 36) added **Advanced Protection Mode** (AAPM) and a system service, `android.security.advancedprotection.AdvancedProtectionManager`, that apps can ask "is it on?" and "tell me when it changes". In December 2026 Google expanded it on Android 17: optional "expert features" (USB protection, Wi-Fi protection, intrusion logging), enforcement on managed devices, and a way for users to **pause it for three hours**, after which it turns itself back on.

Apps that hold sensitive data (banking, messaging, health, admin tools, password managers) can switch on their own extra protections while AAPM is on. React Native and Expo apps have no wrapper for this API yet. This package is that wrapper.

## What the Android API gives us (API 36)

Checked against the API 36 `android.jar`:

```java
public final class AdvancedProtectionManager {
  public boolean isAdvancedProtectionEnabled();
  public void registerAdvancedProtectionCallback(Executor executor, Callback callback);
  public void unregisterAdvancedProtectionCallback(Callback callback);
  public interface Callback { void onAdvancedProtectionChanged(boolean enabled); }
}
```

- All three methods need `android.permission.QUERY_ADVANCED_PROTECTION_MODE` declared in the manifest.
- Android's docs say the callback is called "when the state changes, as well as once on initial registration", and that callbacks are removed when the app's process ends.

## Public API (JavaScript)

```ts
isSupported(): boolean
isEnabled(): boolean
getStatus(): AdvancedProtectionStatus            // synchronous snapshot
getStatusAsync(): Promise<AdvancedProtectionStatus>
addListener(listener): AdvancedProtectionSubscription  // live changes; .remove() to stop
useAdvancedProtection(): AdvancedProtectionHookState  // React hook
```

`AdvancedProtectionStatus` is `{ supported, enabled, permissionGranted, apiLevel, reason }`, where `reason` is one of `ok`, `unsupported_platform`, `unsupported_os_version`, `missing_permission`, `service_unavailable`, `native_module_unavailable`.

| Where | `supported` | `enabled` | `reason` |
|---|---|---|---|
| Android 16+ with the permission | `true` | live value | `ok` |
| Android 16+ without the permission | `true` | `false` | `missing_permission` |
| Android 16+ but the service is missing | `false` | `false` | `service_unavailable` |
| Android 15 and older | `false` | `false` | `unsupported_os_version` |
| iOS, web | `false` | `false` | `unsupported_platform` |
| Android app without the native code (Expo Go) | `false` | `false` | `native_module_unavailable` |

## Pieces

| Piece | Files | Job |
|---|---|---|
| TypeScript API | `src/` | Loads the native module if it's there, validates everything it returns, provides the fallbacks and the hook. |
| Android module | `android/` | Reads the state and forwards the system callback as an `onChange` event. |
| iOS module | `ios/` | Returns the "unsupported" status, so the API behaves the same in every build. |
| Config plugin | `plugin/`, `app.plugin.js` | Adds the permission to `AndroidManifest.xml` during `expo prebuild`. |
| Example app | `example/` | A demo screen for testing on emulators and devices, and for recording. |

## Decisions

### 1. Names that can live next to an official module

The npm package is `@ylove/expo-advanced-protection`. The native module and CocoaPod are `YloveAdvancedProtection`, and the Kotlin package is `dev.yitzjordan.advancedprotection`.

Expo names its own modules `expo-*`, with native names like `ExpoSomething` and Kotlin packages under `expo.modules.*`. If an official Advanced Protection module ships, it will most likely use those names. Using them here would cause duplicate-class and duplicate-pod build errors, and a native module name clash, in exactly the situation where an app has both installed: during the migration. Distinct names avoid that, and leave the obvious names free for Expo.

### 2. Android 16 classes live in one class that older Android never loads

Android 7 to 15 don't have `AdvancedProtectionManager`. If a class that mentions it gets loaded on those versions, ART can fail with `NoClassDefFoundError` or `VerifyError` and crash the app.

So exactly one file, `PlatformProtectionService.kt`, mentions `AdvancedProtectionManager`. It's marked `@RequiresApi(36)` and only created after a `Build.VERSION.SDK_INT >= 36` check. Everything else talks to it through a small internal interface, `ProtectionService`.

The source alone doesn't guarantee this in the build apps ship. Expo's release builds run R8, which inlines small methods and merges classes. The release-candidate audit found that R8 had inlined the adapter into `YloveAdvancedProtectionModule` and one of its lambdas, which load on every Android version, leaving `AdvancedProtectionManager` references there. ART treats an unresolvable class in those places as a soft verification failure (the class is verified again at runtime and runs slower), not a crash, and an Android 15 emulator ran that build normally. But it undid the isolation this decision depends on. So:

- The library ships `android/consumer-rules.pro`, which apps' release builds apply automatically. It keeps the adapter and its nested classes whole: R8 can't inline their methods elsewhere or merge the classes, though it still optimizes the code inside them and can shorten their names.
- The callback and the registration are named nested classes rather than lambdas, so the rules match them.
- CI checks the artifact, not the source, and then runs it: the same APK is launched on Android 7 and Android 15 emulators (see Testing). `scripts/check-api36-isolation.sh` reads the minified example APK, maps class names back through R8's mapping, and fails if any class other than the adapter (or R8's API outlines of it) references `android.security.advancedprotection`. One exception: R8 adds its own copy of `AdvancedProtectionManager.Callback` (an "API stub") because the adapter's callback class implements it, so that class still verifies on older Android. The stub is marked synthetic and has no members; its only code is a static initializer that throws `NoClassDefFoundError` if anything ever initializes it. Android 16+ always loads the framework's own class first. The check accepts a framework-package class only when it has exactly that shape.

That interface is also what makes the logic testable. `AdvancedProtectionHelper` (permission check, `SecurityException` handling, register-once, unregister-once, locking) is plain Kotlin that takes a `ProtectionService`, so JVM unit tests can give it a fake one. The alternative, mocking Android's `final` stub class, is fragile.

### 3. The system callback is only registered while someone is listening

Expo calls `OnStartObserving("onChange")` when the first JavaScript listener subscribes and `OnStopObserving("onChange")` when the last one is removed. The module registers the Android callback in the first and unregisters it in the second, and also in `OnDestroy` (for example on a JavaScript reload). Registering twice or unregistering twice is a no-op, guarded by a lock.

### 4. The hook ignores the "echo" on registration

Android calls the callback once right after it's registered, with the current state. That isn't a change. `useAdvancedProtection()` only updates `lastChangedAt` when `enabled` actually differs from what it already had, whether the new value came from an `onChange` event or from a re-check (`refresh()`, or the app coming back to the foreground).

### 5. JavaScript never trusts the shape of native data

Every status object and event from native code goes through a validator. Anything that isn't the expected shape becomes the `service_unavailable` fallback (for status) or is dropped (for events). If the native call throws, the result is the same fallback. Your code always gets a well-formed object.

The validator reads each field once and checks the copy, so a value can't pass the check and then change. `reason: "ok"` is only accepted with an API level of 36 or higher, since Android can't have answered on an older version. An event payload that throws while it's read is caught and logged like a throwing listener, and a listener that was removed during an event isn't called again.

### 6. Android's answer is believed by whichever route it arrives

The hook re-reads the status on `refresh()` and when the app returns to the foreground. If that read fails (`service_unavailable`) after Android has already answered (`ok`), the hook keeps Android's answer and doesn't record a change. Turning a known "on" into "off" because one read failed would silently drop an app's extra protections, which is the failure the threat model ranks worst, while the registered callback keeps delivering every real change. `getStatus()` itself still reports the failure as it happened.

The same rule runs the other way. Android's answer reaches the hook by two routes: a status read, and an `onChange` event. If the hook has no `ok` status yet and the read taken when an event arrives fails too, the event is still Android answering, and Android only delivers events to an app that has the service and the permission. So the hook takes the event as an `ok` status instead of staying "off" while Android says "on". Its `apiLevel` is whatever the reads knew, which is `null` if the native call itself threw.

Two guards keep that narrow. A read that works always wins over the event, since it is at least as new. And the event is not believed if anything the hook has read rules a real event out: a reason other than `service_unavailable` at the event, or a failed read that still reports an API level below 36 or a missing permission.

This is the one place where an event alone produces `reason: "ok"`. Code inside the app could already emit events on the module's emitter (see THREAT_MODEL.md); what it gains here is a false "on" on a device whose reads fail, never a false "off".

**Known limitation:** Android repeats the current state only when the system callback registers, which Expo does for the first JavaScript listener. A second `useAdvancedProtection()` that mounts while reads are failing has no event of its own to go on, and stays `service_unavailable` until a read works or the next real change arrives.

A model-check test (`src/__tests__/hookModel.test.tsx`) runs every short sequence of changes, event deliveries, foreground re-checks and read failures for one hook against a simulated Android. At every point where no event is on its way, it checks that the hook doesn't report an `ok` answer that differs from Android's and hasn't missed an answer that reached JavaScript.

### 7. iOS and web are decided in JavaScript

On iOS and web the answer is always "unsupported", so the TypeScript layer returns `unsupported_platform` directly, even if the native module isn't in the build (such as Expo Go on iOS). Only Android reports `native_module_unavailable`, and only Android shows the one-time development warning that tells you to make a development build. Your app code never needs `Platform.OS`.

### 8. compileSdk follows the app, with a floor of 36

Like every Expo module, the Android library compiles with the app's `compileSdkVersion`. If that's below 36, the Gradle build fails straight away with a message that says how to fix it. Expo SDK 58 already compiles against 37 (Android 17) by default, and the example app sets it explicitly. The module only uses API 36 classes, so requiring 37 would add friction without adding anything.

### 9. Peer dependency on `expo`, no runtime dependencies

The TypeScript imports come from `expo` and `expo/config-plugins`, as in the current `create-expo-module` template. That avoids importing `expo-modules-core` directly, which package managers with strict layouts (pnpm) may not make available. There are no runtime dependencies at all. The peer range starts at SDK 58, the version CI builds and tests against.

### 10. The JavaScript build is CommonJS

Apps' Jest setups (the `jest-expo` preset) only transform packages in `node_modules` whose names start with `expo`, `react-native` and similar. An ESM build of a package named `@ylove/...` fails to load in those tests ("Must use import to load ES Module") unless every app adds a `transformIgnorePatterns` entry. A CommonJS build loads as is, and Metro and webpack read it without changes. CI installs the `npm pack` tarball into a stand-in app and loads it from Jest (`npm run test:consumer`).

## Spec deviations

The original build spec asked for `expo.modules.advancedprotection` / `ExpoAdvancedProtection` names (see decision 1), a helper that holds `AdvancedProtectionManager` directly (decision 2), a default `compileSdk` of 37 inside the library (decision 8), a peer dependency on `expo-modules-core` (decision 9), and an MIT license (kept). Each change is explained above.

## What it doesn't do

- It doesn't expose the individual Android 17 expert features. Android's public API only reports whether AAPM as a whole is on.
- It doesn't detect iOS Lockdown Mode. There is no public API for it.
- It isn't attestation. See [THREAT_MODEL.md](../THREAT_MODEL.md).

## Testing

- **TypeScript:** Jest tests for every row in the table above, malformed and hostile native data, the hook's live updates (including on → off → on, as with a pause), `refresh()`, foreground re-checks, failed re-reads and cleanup, plus a model check of the hook over every short sequence of those.
- **Packaging:** `npm run test:consumer` loads the packed tarball from an app-style Jest setup.
- **Config plugin:** Jest tests that the permission is added once, stays single when the plugin runs twice, and is skipped when asked.
- **Android:** JVM unit tests for the helper with a fake `ProtectionService`. CI also builds the example app as a minified release build (so the Kotlin compiles against the real Expo and Android SDKs), checks the generated manifest and the APK's permission, and checks that no class outside the adapter references Android 16 classes.
- **iOS:** CI builds the example app for the simulator.
- **On emulators, in CI:** the minified release APK runs on Android 7 (API 24), Android 15 (API 35), Android 16 (API 36) and Android 17 (API 37) images (`scripts/emulator-smoke.sh`). Below API 36 it must start, survive going to the background and back, and report `unsupported_os_version` with no events. On API 36 and 37 it must report `ok`, log exactly one event for the registration repeat and one for each time Advanced Protection is switched on or off, and end with the right status. On every image the process must be the one that started, with no crash, no ANR and nothing logged by the module.
- **On devices:** the README has step-by-step instructions for Android 16 and 17 emulators and devices.

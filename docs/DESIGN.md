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
addListener(listener): EventSubscription         // live changes; .remove() to stop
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

That interface is also what makes the logic testable. `AdvancedProtectionHelper` (permission check, `SecurityException` handling, register-once, unregister-once, locking) is plain Kotlin that takes a `ProtectionService`, so JVM unit tests can give it a fake one. The alternative, mocking Android's `final` stub class, is fragile.

### 3. The system callback is only registered while someone is listening

Expo calls `OnStartObserving("onChange")` when the first JavaScript listener subscribes and `OnStopObserving("onChange")` when the last one is removed. The module registers the Android callback in the first and unregisters it in the second, and also in `OnDestroy` (for example on a JavaScript reload). Registering twice or unregistering twice is a no-op, guarded by a lock.

### 4. The hook ignores the "echo" on registration

Android calls the callback once right after it's registered, with the current state. That isn't a change. `useAdvancedProtection()` only updates `lastChangedAt` when `enabled` actually differs from what it already had, whether the new value came from an `onChange` event or from a re-check (`refresh()`, or the app coming back to the foreground).

### 5. JavaScript never trusts the shape of native data

Every status object and event from native code goes through a validator. Anything that isn't the expected shape becomes the `service_unavailable` fallback (for status) or is dropped (for events). If the native call throws, the result is the same fallback. Your code always gets a well-formed object.

### 6. iOS and web are decided in JavaScript

On iOS and web the answer is always "unsupported", so the TypeScript layer returns `unsupported_platform` directly, even if the native module isn't in the build (such as Expo Go on iOS). Only Android reports `native_module_unavailable`, and only Android shows the one-time development warning that tells you to make a development build. Your app code never needs `Platform.OS`.

### 7. compileSdk follows the app, with a floor of 36

Like every Expo module, the Android library compiles with the app's `compileSdkVersion`. If that's below 36, the Gradle build fails straight away with a message that says how to fix it. The example app and the README use 37 (Android 17). The module only uses API 36 classes, so forcing 37 on apps would add friction without adding anything.

### 8. Peer dependency on `expo`, no runtime dependencies

The TypeScript imports come from `expo` and `expo/config-plugins`, as in the current `create-expo-module` template. That avoids importing `expo-modules-core` directly, which package managers with strict layouts (pnpm) may not make available. There are no runtime dependencies at all.

## Spec deviations

The original build spec asked for `expo.modules.advancedprotection` / `ExpoAdvancedProtection` names (see decision 1), a helper that holds `AdvancedProtectionManager` directly (decision 2), a default `compileSdk` of 37 inside the library (decision 7), a peer dependency on `expo-modules-core` (decision 8), and an MIT license (kept). Each change is explained above.

## What it doesn't do

- It doesn't expose the individual Android 17 expert features. Android's public API only reports whether AAPM as a whole is on.
- It doesn't detect iOS Lockdown Mode. There is no public API for it.
- It isn't attestation. See [THREAT_MODEL.md](../THREAT_MODEL.md).

## Testing

- **TypeScript:** Jest tests for every row in the table above, the hook's live updates (including on → off → on, as with a pause), `refresh()`, foreground re-checks and cleanup.
- **Config plugin:** Jest tests that the permission is added once, stays single when the plugin runs twice, and is skipped when asked.
- **Android:** JVM unit tests for the helper with a fake `ProtectionService`. CI also builds the example app (so the Kotlin compiles against the real Expo and Android SDKs) and checks the generated manifest.
- **iOS:** CI builds the example app for the simulator.
- **On devices:** the README has step-by-step instructions for Android 16 and 17 emulators and devices.

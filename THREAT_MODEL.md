# Threat model

This module reports whether Android Advanced Protection Mode (AAPM) is on, and tells your app when that changes. This document says what that signal is good for, what it can't do, and how the module itself is kept safe.

## What the signal means

AAPM is a setting the **device owner** turns on (or, on managed devices, an organization's policy turns on). When it's on, Android locks down risky features for that device: it blocks sideloading, disables 2G, and more. Google asks apps that serve at-risk users to apply their own extra protections when it's on.

So the signal says: *"this person has asked for maximum protection."* It's a **user preference**, delivered by the operating system.

## What the signal is NOT

1. **It is not device attestation.** The value comes from the device's own system service, which this app has to trust. On a rooted or otherwise compromised device, an attacker can hook the system service or this module and report whatever they like. If you need to know that a device or app hasn't been tampered with, use [Play Integrity](https://developer.android.com/google/play/integrity) and verify the verdict on your server.
2. **"Off" is not a reason to lower your guard.** `enabled: false` covers many cases: the user never turned AAPM on, turned it off, probably paused it (unverified: see Known limitations), the OS is too old, the permission is missing, or the module isn't installed. Use the signal **only to add** protections (stricter auth, blocking screenshots, turning off risky features). Never use `enabled: false` to relax a default you would otherwise keep.
3. **It is not a server-side control.** Anything your server enforces must be decided on the server. A client can always lie about its own state.

## Design rules that follow from this

- **Fail toward "off", and say why.** Every path that can't read the real state returns `enabled: false` with a `reason` (`unsupported_platform`, `unsupported_os_version`, `missing_permission`, `service_unavailable`, `native_module_unavailable`). Because apps only *add* protection when `enabled` is true, failing toward false never weakens an app's baseline. It only means the extra protections don't switch on. One exception, in the hook only: once Android has answered, a later re-read that fails keeps Android's answer instead of falling to "off", so a single failed read can't switch an app's extra protections off while the callback is still delivering real changes.
- **No spoofing, no simulation.** The library has no API to fake or override the state. The example app's "UI preview" toggle lives only in the example and is labeled as such. Code running inside the app is trusted, as it is for any library: it could emit events on the native module's emitter directly, just as it could change any of its own behaviour. That isn't a boundary this module (or any in-process library) can defend.
- **No private APIs.** On iOS, Apple's Lockdown Mode has no public API for third-party apps to query, so the module reports `unsupported_platform` rather than guessing.

## Assets and trust boundaries

| Asset | Why it matters |
|---|---|
| The `enabled` value apps receive | Apps switch protections on from it. A false "off" silently drops protections; a false "on" is an annoyance, not a weakness. |
| App stability | A crash on old Android versions (class verification errors) or an ANR takes the whole app down. |
| The app's manifest | The config plugin edits it at build time. It must add exactly one permission and nothing else. |
| The package itself | Published code runs inside other people's apps. The build and release process is part of the attack surface. |

Trust boundaries:
1. **Android system service → this module.** Trusted as far as the OS is trusted (see "not attestation" above). Its calls can throw `SecurityException`; the module catches it and reports `missing_permission`.
2. **Native module → JavaScript.** The JS layer validates the shape of every status object and event before handing it to your code, so a malformed value becomes a clean fallback, not a crash.
3. **Config plugin → `AndroidManifest.xml`.** Runs on the developer's machine during `expo prebuild`. It adds `android.permission.QUERY_ADVANCED_PROTECTION_MODE` and nothing else. That is a `normal` permission (granted at install, no prompt; `dumpsys package android` on Android 16 shows `prot=normal`) that only allows *reading* the AAPM state.

## What the module does to stay safe

- **No network, no telemetry, no storage.** It reads one system value and listens for changes. Nothing leaves the device.
- **Zero runtime dependencies.** Only peer dependencies on `expo`, `react` and `react-native`.
- **Android 16 classes are isolated.** Every reference to `AdvancedProtectionManager` lives in one class that the module only creates on API 36+, so Android 7 to 15 never load it. Release builds run R8, which would otherwise inline that class into classes that load everywhere: the library ships R8 rules that keep it whole, and CI checks the minified example APK. CI then runs that APK on Android 7 and Android 15 emulators, where it must start, stay up and report `unsupported_os_version`, and on Android 16 and 17 emulators, where it must follow Advanced Protection being switched on and off. That shows what the build does on those images; it isn't proof for every device or every Android version in between.
- **The system callback is only held while someone listens.** It's registered when the first JavaScript listener subscribes and unregistered when the last one leaves or the module is destroyed.
- **Read-only.** The module can't change AAPM. The permission it uses only allows querying.

## Known limitations

- **Android 17's temporary pause.** Google says users can pause Advanced Protection for three hours and that it turns back on by itself. Google's documentation doesn't yet say what `isAdvancedProtectionEnabled()` returns during the pause, or whether the change callback fires, and the Android 17 SDK (API 37) adds no separate API for it. We expect `false` and a callback; until that has been checked on a real Android 17 device, treat it as unverified. If no callback arrives, the hook's re-check when the app comes to the foreground catches the change the next time the user returns to the app. It does not catch the automatic re-enable while the app stays in the foreground. Until device reports confirm the callback fires, screens that must harden promptly can call `refresh()` on a short timer.
- **Process death.** Android removes registered callbacks when the app process dies. The hook re-reads the state when it mounts and when the app returns to the foreground.
- **Individual "expert features"** (USB protection, Wi-Fi protection, intrusion logging) are not exposed separately: Android's public API only reports whether AAPM as a whole is on.

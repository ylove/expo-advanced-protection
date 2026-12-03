# Contributing

Thanks for helping. This repo is built in public on purpose: issues come before code, every change lands through a pull request, and review happens in the open. Reading the closed PRs in order is a decent way to learn how a small native module gets built.

## Ground rules

- **No runtime dependencies.** Only the peer dependencies on `expo`, `react` and `react-native`. If you believe a dependency is truly necessary, open an issue first.
- **No network calls, no telemetry, no storage.** The module reads one system value and listens for changes. Keep it that way.
- **Never fake the state.** No overrides, mocks or "simulate" switches in the library itself. Test doubles belong in tests; demo toggles belong in `example/`.
- **Keep Android 16 classes isolated.** Only `PlatformProtectionService.kt` may reference `android.security.advancedprotection.*`, and it must stay behind a `Build.VERSION.SDK_INT >= 36` check. Use named nested classes there, not lambdas, so `android/consumer-rules.pro` keeps matching them; CI checks the minified example APK. See [docs/DESIGN.md](docs/DESIGN.md#2-android-16-classes-live-in-one-class-that-older-android-never-loads).
- **Fail toward `enabled: false` with a reason.** Never throw into the app, and never report `true` unless Android said so.

## Workflow

1. Open (or pick) an issue describing the problem and the approach.
2. Branch as `<issue-number>-<short-slug>`.
3. Make small commits, and push often.
4. Open a PR using the template (What / Why / How it was tested / What to learn from this), with `Closes #N`.
5. CI must be green. Address review comments with new commits; please don't force-push them away.

## Running the checks

```sh
npm ci --ignore-scripts
npm run hygiene
npm run lint
npm run typecheck
npm run build
npm test
```

The Android unit test command is in the README under **Development**, and testing the example app on an emulator or device under **Testing on Android 16 / 17**.

Security problems go through [private reporting](SECURITY.md), not public issues.

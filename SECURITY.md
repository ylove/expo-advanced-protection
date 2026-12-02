# Security policy

Apps use this module to decide when to switch on extra protections. A bug that reports the wrong state, crashes an app, or leaks a system callback is a bug in someone's security posture. Thank you for looking.

## Reporting a vulnerability

**Please don't open a public issue.** Use GitHub's private vulnerability reporting: open the repo's **Security** tab, then **Report a vulnerability** ([direct link](https://github.com/ylove/expo-advanced-protection/security/advisories/new)).

Include what you can:
- the package version, Expo SDK / React Native version, and the device or emulator with its Android version (API level);
- the smallest app or steps that reproduce it;
- what goes wrong: for example, the module reports Advanced Protection as on when it's off (or the reverse), an app crashes on some Android version, or a callback keeps running after every listener is removed.

**What to expect:**
- An acknowledgement within 3 days.
- An assessment within 7 days.
- A fix or mitigation plan for confirmed issues as soon as practical. The goal is under 14 days for high-severity issues.
- Credit in the advisory if you'd like it.

## What counts

Especially wanted:
- any path where the reported `enabled` value differs from what Android reports, or a change is never delivered to listeners;
- crashes (including `VerifyError` / `NoClassDefFoundError` on older Android versions) or ANRs caused by this module;
- system callbacks that stay registered after the last listener is removed or the module is destroyed;
- the config plugin writing anything into the Android manifest other than the one documented permission;
- weaknesses in how this package is built, tested or released (CI workflows, dependencies).

Not vulnerabilities, but welcome as regular issues:
- Android behaviour that isn't documented yet (for example, exactly what `isAdvancedProtectionEnabled()` returns during Android 17's temporary pause);
- requests for new platform features as Google adds them.

See [THREAT_MODEL.md](THREAT_MODEL.md) for what this module does and does not promise.

## Supported versions

Only the latest release gets security fixes.

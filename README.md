# expo-advanced-protection

Find out from React Native and Expo apps whether the user has turned on **Android Advanced Protection Mode**, and react **live** when they turn it on, pause it, or it switches back on. Works on Android 16+ (API 36+); returns a clean "unsupported" status everywhere else, with no crashes and no `Platform.OS` checks in your code.

> **Status: under construction.** This repository is being built in public. The plan is in [docs/DESIGN.md](docs/DESIGN.md), and the work is tracked as issues and pull requests. Nothing is published to npm yet. When it is, the package name will be `@ylove/expo-advanced-protection`.

## Community package, not an official Expo module

This is an independent, community-maintained module. It is not affiliated with or endorsed by Expo or Google.

It exists because there is no Expo wrapper for Android's `AdvancedProtectionManager` yet. **If Expo ships an official module for Advanced Protection, this package will be deprecated in its favour**, with a migration note in this README and on npm. That's also why it uses a scoped npm name and its own native module name (`YloveAdvancedProtection`): it can be installed alongside an official module while you migrate.

## License

[MIT](LICENSE)

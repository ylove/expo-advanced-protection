import ExpoModulesCore

/// Apple's Lockdown Mode has no public API that third-party apps can query, and iOS has no
/// equivalent of Android's Advanced Protection Mode API. This module exists so the JavaScript API
/// behaves identically in every build; it always reports "unsupported_platform" and never emits
/// events. It does not guess, and it uses no private APIs.
public class YloveAdvancedProtectionModule: Module {
  private static func unsupportedStatus() -> [String: Any] {
    return [
      "supported": false,
      "enabled": false,
      "permissionGranted": false,
      "apiLevel": NSNull(),
      "reason": "unsupported_platform"
    ]
  }

  public func definition() -> ModuleDefinition {
    Name("YloveAdvancedProtection")

    Events("onChange")

    Function("getStatus") {
      return Self.unsupportedStatus()
    }

    AsyncFunction("getStatusAsync") {
      return Self.unsupportedStatus()
    }
  }
}

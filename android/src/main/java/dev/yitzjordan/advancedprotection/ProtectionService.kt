package dev.yitzjordan.advancedprotection

/**
 * The few operations this module needs from Android's AdvancedProtectionManager.
 *
 * This interface is plain Kotlin on purpose: [AdvancedProtectionHelper] depends only on it, so the
 * helper loads on every Android version and can be unit-tested with a fake. The one real
 * implementation, [PlatformProtectionService], is the only class that touches API 36 types.
 */
internal interface ProtectionService {
  /** Whether Advanced Protection is on. May throw [SecurityException] without the permission. */
  fun isEnabled(): Boolean

  /**
   * Starts delivering changes to [listener]. Android also calls it once, right after registering,
   * with the current state. May throw [SecurityException] without the permission.
   */
  fun register(listener: ProtectionListener): Registration
}

internal fun interface ProtectionListener {
  fun onChanged(enabled: Boolean)
}

internal fun interface Registration {
  fun unregister()
}

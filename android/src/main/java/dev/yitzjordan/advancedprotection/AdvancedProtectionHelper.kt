package dev.yitzjordan.advancedprotection

internal data class NativeProtectionStatus(
  val supported: Boolean,
  val enabled: Boolean,
  val permissionGranted: Boolean,
  val apiLevel: Int,
  val reason: String,
) {
  fun toMap(): Map<String, Any> = mapOf(
    "supported" to supported,
    "enabled" to enabled,
    "permissionGranted" to permissionGranted,
    "apiLevel" to apiLevel,
    "reason" to reason,
  )
}

/**
 * Reads the Advanced Protection state and manages the one system callback.
 *
 * Plain Kotlin with no Android 16 types, so it is safe to load anywhere and is unit-tested with a
 * fake [ProtectionService]. Rules it keeps:
 * - Never throws. Anything that goes wrong becomes `enabled = false` with a reason.
 * - `enabled = true` only when the service answered with the permission granted.
 * - At most one system callback is registered at a time, and none after [stopObserving].
 * - A change that Android had already queued when [stopObserving] ran is not delivered.
 */
internal class AdvancedProtectionHelper(
  private val apiLevel: Int,
  serviceProvider: () -> ProtectionService?,
  private val hasPermission: () -> Boolean,
) {
  private val lock = Any()

  // Created on first use; a provider that throws counts as "no service".
  private val service: ProtectionService? by lazy {
    try {
      serviceProvider()
    } catch (_: Exception) {
      null
    }
  }

  /** The current registration, or null when not observing. Guarded by [lock]. */
  private var active: ActiveRegistration? = null

  private class ActiveRegistration {
    var registration: Registration? = null
  }

  fun queryStatus(): NativeProtectionStatus {
    val service = service ?: return status(
      supported = false,
      permissionGranted = permissionGranted(),
      reason = REASON_SERVICE_UNAVAILABLE,
    )
    if (!permissionGranted()) {
      return status(supported = true, permissionGranted = false, reason = REASON_MISSING_PERMISSION)
    }
    return try {
      status(supported = true, enabled = service.isEnabled(), permissionGranted = true, reason = REASON_OK)
    } catch (_: SecurityException) {
      status(supported = true, permissionGranted = false, reason = REASON_MISSING_PERMISSION)
    } catch (_: Exception) {
      // For example the system server died mid-call (DeadObjectException, rethrown as a RuntimeException).
      status(supported = false, permissionGranted = true, reason = REASON_SERVICE_UNAVAILABLE)
    }
  }

  /**
   * Registers the system callback if it isn't already. Returns true when a callback is registered
   * after the call. [onChanged] is called on Android's main thread, outside the internal lock.
   */
  fun startObserving(onChanged: (Boolean) -> Unit): Boolean {
    synchronized(lock) {
      if (active != null) return true
      val service = service ?: return false
      if (!permissionGranted()) return false

      val current = ActiveRegistration()
      val listener = ProtectionListener { enabled ->
        // Drop changes that arrive after stopObserving() (or a later start) replaced this registration.
        val stillCurrent = synchronized(lock) { active === current }
        if (stillCurrent) onChanged(enabled)
      }
      // Set before registering: a service may deliver the initial state before register() returns.
      active = current
      return try {
        current.registration = service.register(listener)
        true
      } catch (_: Exception) {
        active = null
        false
      }
    }
  }

  /** Unregisters the system callback, if any. Safe to call any number of times. */
  fun stopObserving() {
    val registration = synchronized(lock) {
      val current = active ?: return
      active = null
      current.registration
    }
    try {
      registration?.unregister()
    } catch (_: Exception) {
      // The service may already be gone (process teardown); nothing more to clean up.
    }
  }

  fun isObserving(): Boolean = synchronized(lock) { active != null }

  private fun permissionGranted(): Boolean = try {
    hasPermission()
  } catch (_: Exception) {
    false
  }

  private fun status(
    supported: Boolean,
    enabled: Boolean = false,
    permissionGranted: Boolean,
    reason: String,
  ) = NativeProtectionStatus(supported, enabled, permissionGranted, apiLevel, reason)

  companion object {
    const val REASON_OK = "ok"
    const val REASON_MISSING_PERMISSION = "missing_permission"
    const val REASON_SERVICE_UNAVAILABLE = "service_unavailable"
  }
}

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
 * - Never throws, including from the system callback: an exception from the listener passed to
 *   [startObserving] is caught, so it can't crash the app on Android's main thread. Linkage errors
 *   (NoSuchMethodError and the like, from a device whose API 36 classes differ) count as failures
 *   too. Other Errors (OutOfMemoryError and the like) are let through; [startObserving] clears its
 *   registration state before rethrowing one.
 * - Anything that goes wrong becomes `enabled = false` with a reason.
 * - `enabled = true` only when the service answered with the permission granted.
 * - At most one system callback is registered at a time, and none after [stopObserving].
 * - A change that Android had already queued when [stopObserving] ran is not delivered.
 */
internal class AdvancedProtectionHelper(
  private val apiLevel: Int,
  private val serviceProvider: () -> ProtectionService?,
  private val hasPermission: () -> Boolean,
) {
  private val lock = Any()

  @Volatile private var cachedService: ProtectionService? = null

  /**
   * The service, looked up on first use. A lookup that fails (throws or finds nothing) counts as
   * "no service" for this call only and is tried again next time, so a transient failure doesn't
   * last until the app restarts.
   */
  private fun service(): ProtectionService? {
    cachedService?.let { return it }
    return try {
      serviceProvider()?.also { cachedService = it }
    } catch (_: Exception) {
      null
    } catch (_: LinkageError) {
      null
    }
  }

  /**
   * The current registration, or null when not observing. Written only under [lock]. Volatile so
   * the system callback can check it on the main thread without taking [lock], which
   * [startObserving] holds during the binder call that registers the callback.
   */
  @Volatile private var active: ActiveRegistration? = null

  private class ActiveRegistration {
    var registration: Registration? = null
  }

  fun queryStatus(): NativeProtectionStatus {
    val service = service() ?: return status(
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
    } catch (_: LinkageError) {
      status(supported = false, permissionGranted = true, reason = REASON_SERVICE_UNAVAILABLE)
    }
  }

  /**
   * Registers the system callback if it isn't already. Returns true when a callback is registered
   * after the call. If one is already registered, [onChanged] is ignored and the first listener
   * keeps receiving changes. [onChanged] is called on Android's main thread, without the internal
   * lock held; an exception it throws is caught.
   */
  fun startObserving(onChanged: (Boolean) -> Unit): Boolean {
    val registration: Registration
    val current = ActiveRegistration()
    synchronized(lock) {
      if (active != null) return true
      val service = service() ?: return false
      if (!permissionGranted()) return false

      val listener = ProtectionListener { enabled ->
        // Drop changes that arrive after stopObserving() (or a later start) replaced this registration.
        if (active !== current) return@ProtectionListener
        try {
          onChanged(enabled)
        } catch (_: Exception) {
          // Never let an exception reach Android's main thread: it would crash the app.
        }
      }
      // Set before registering: a service may deliver the initial state before register() returns.
      active = current
      registration = try {
        service.register(listener)
      } catch (e: Throwable) {
        // Whatever register() threw, nothing is registered: never stay marked as observing.
        active = null
        if (e is Exception || e is LinkageError) return false
        throw e
      }
      if (active === current) {
        current.registration = registration
        return true
      }
    }
    // stopObserving() ran during register() (on this thread, from inside the call): it couldn't
    // see this registration yet, so undo it here.
    unregisterQuietly(registration)
    return false
  }

  /** Unregisters the system callback, if any. Safe to call any number of times. */
  fun stopObserving() {
    val registration = synchronized(lock) {
      val current = active ?: return
      active = null
      current.registration
    }
    registration?.let(::unregisterQuietly)
  }

  private fun unregisterQuietly(registration: Registration) {
    try {
      registration.unregister()
    } catch (_: Exception) {
      // The service may already be gone (process teardown); nothing more to clean up.
    } catch (_: LinkageError) {
      // As above.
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

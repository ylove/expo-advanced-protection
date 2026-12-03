package dev.yitzjordan.advancedprotection

/** A stand-in for Android's AdvancedProtectionManager that tests can steer. */
internal class FakeProtectionService : ProtectionService {
  var enabled = false
  var throwOnQuery: Throwable? = null
  var throwOnRegister: Throwable? = null
  var throwOnUnregister: Throwable? = null
  /** Like Android: call the listener with the current state as soon as it's registered. */
  var echoOnRegister = true
  /** Runs inside register(), before it returns: lets tests interleave other calls with it. */
  var duringRegister: (ProtectionListener) -> Unit = {}

  val listeners: MutableList<ProtectionListener> = java.util.Collections.synchronizedList(mutableListOf())
  @Volatile var registerCalls = 0
  @Volatile var unregisterCalls = 0

  override fun isEnabled(): Boolean {
    throwOnQuery?.let { throw it }
    return enabled
  }

  override fun register(listener: ProtectionListener): Registration {
    registerCalls++
    throwOnRegister?.let { throw it }
    listeners += listener
    if (echoOnRegister) listener.onChanged(enabled)
    duringRegister(listener)
    return Registration {
      unregisterCalls++
      throwOnUnregister?.let { throw it }
      listeners -= listener
    }
  }

  /** Simulates Android delivering a change to every registered callback. */
  fun change(newValue: Boolean) {
    enabled = newValue
    listeners.toList().forEach { it.onChanged(newValue) }
  }
}

package dev.yitzjordan.advancedprotection

/**
 * Owns the module's [AdvancedProtectionHelper] and its lifecycle. Plain Kotlin, so the races
 * between Expo's module queue (start/stop observing) and module destruction are unit-tested.
 *
 * Expo destroys a module (on a JavaScript reload, or `Updates.reloadAsync()`) from a thread other
 * than the module queue, and a start that is already queued or running can still run afterwards.
 * The rule kept here: after [destroy], no helper is created and no system callback stays
 * registered, whichever order the two threads run in.
 */
internal class HelperHolder(private val createHelper: () -> AdvancedProtectionHelper?) {
  private val lock = Any()
  private var helper: AdvancedProtectionHelper? = null
  private var destroyed = false

  /** The helper, created on first use. Null once destroyed, or when [createHelper] returns null. */
  fun get(): AdvancedProtectionHelper? = synchronized(lock) {
    if (destroyed) return null
    helper ?: createHelper()?.also { helper = it }
  }

  /** Starts observing. Returns true when a system callback is registered after the call. */
  fun startObserving(onChanged: (Boolean) -> Unit): Boolean {
    val current = get() ?: return false
    val started = current.startObserving(onChanged)
    // destroy() may have run since get(). Its stopObserving() then either ran before this
    // registration existed (and missed it) or after (and removed it); stopping again covers the
    // first case and does nothing in the second.
    if (synchronized(lock) { destroyed || helper !== current }) {
      current.stopObserving()
      return false
    }
    return started
  }

  fun stopObserving() {
    synchronized(lock) { helper }?.stopObserving()
  }

  /** Stops observing for good. Safe to call more than once. */
  fun destroy() {
    val current = synchronized(lock) {
      destroyed = true
      helper.also { helper = null }
    }
    current?.stopObserving()
  }
}

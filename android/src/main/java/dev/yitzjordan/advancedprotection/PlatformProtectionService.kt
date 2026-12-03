package dev.yitzjordan.advancedprotection

import android.annotation.SuppressLint
import android.content.Context
import android.security.advancedprotection.AdvancedProtectionManager
import androidx.annotation.RequiresApi
import java.util.concurrent.Executor

/**
 * The ONLY class in this module that references `android.security.advancedprotection`.
 *
 * Those classes don't exist before Android 16 (API 36). Keeping every reference here, and only
 * creating this class after a `Build.VERSION.SDK_INT >= 36` check, means Android 7 to 15 never load
 * or verify it, so they can't fail with NoClassDefFoundError or VerifyError.
 *
 * Source code alone can't promise that for a release build: R8 (on by default in Expo release
 * builds) would otherwise inline these methods into the classes that call them, which load on every
 * Android version. `android/consumer-rules.pro` keeps this class and its nested classes whole, and
 * CI checks the minified example APK for any other class that references the API 36 package. The
 * callback and registration are named nested classes, not lambdas, so those rules match them.
 *
 * Lint's MissingPermission check is suppressed because it can't see how the permission is handled:
 * the APP declares android.permission.QUERY_ADVANCED_PROTECTION_MODE (via the config plugin, or by
 * hand), [AdvancedProtectionHelper] checks it before every call, and still treats a
 * SecurityException from any of these methods as "missing_permission".
 */
@SuppressLint("MissingPermission")
@RequiresApi(36)
internal class PlatformProtectionService private constructor(
  private val manager: AdvancedProtectionManager,
  private val executor: Executor,
) : ProtectionService {

  override fun isEnabled(): Boolean = manager.isAdvancedProtectionEnabled

  override fun register(listener: ProtectionListener): Registration {
    val callback = ForwardingCallback(listener)
    manager.registerAdvancedProtectionCallback(executor, callback)
    return CallbackRegistration(manager, callback)
  }

  /** Forwards Android's callback to the helper's listener. */
  @RequiresApi(36)
  private class ForwardingCallback(
    private val listener: ProtectionListener,
  ) : AdvancedProtectionManager.Callback {
    override fun onAdvancedProtectionChanged(enabled: Boolean) {
      listener.onChanged(enabled)
    }
  }

  /** Unregisters exactly the callback that [register] registered. */
  @SuppressLint("MissingPermission")
  @RequiresApi(36)
  private class CallbackRegistration(
    private val manager: AdvancedProtectionManager,
    private val callback: AdvancedProtectionManager.Callback,
  ) : Registration {
    override fun unregister() {
      manager.unregisterAdvancedProtectionCallback(callback)
    }
  }

  companion object {
    /** Returns null if the device has no Advanced Protection service. */
    fun create(context: Context): PlatformProtectionService? {
      val manager = context.getSystemService(AdvancedProtectionManager::class.java) ?: return null
      return PlatformProtectionService(manager, context.mainExecutor)
    }
  }
}

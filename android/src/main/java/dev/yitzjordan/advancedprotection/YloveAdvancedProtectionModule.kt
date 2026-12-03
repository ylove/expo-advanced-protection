package dev.yitzjordan.advancedprotection

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val ADVANCED_PROTECTION_MIN_API = 36
private const val QUERY_PERMISSION = "android.permission.QUERY_ADVANCED_PROTECTION_MODE"
private const val EVENT_ON_CHANGE = "onChange"
private const val TAG = "YloveAdvancedProtection"

class YloveAdvancedProtectionModule : Module() {
  /** Null below Android 16 or without a React context. */
  private val helpers = HelperHolder {
    if (Build.VERSION.SDK_INT < ADVANCED_PROTECTION_MIN_API) {
      null
    } else {
      appContext.reactContext?.applicationContext?.let(::createHelper)
    }
  }

  @RequiresApi(ADVANCED_PROTECTION_MIN_API)
  private fun createHelper(context: Context) = AdvancedProtectionHelper(
    apiLevel = Build.VERSION.SDK_INT,
    serviceProvider = { PlatformProtectionService.create(context) },
    hasPermission = {
      context.checkSelfPermission(QUERY_PERMISSION) == PackageManager.PERMISSION_GRANTED
    },
  )

  private fun readStatus(): Map<String, Any> {
    val apiLevel = Build.VERSION.SDK_INT
    if (apiLevel < ADVANCED_PROTECTION_MIN_API) {
      return NativeProtectionStatus(false, false, false, apiLevel, "unsupported_os_version").toMap()
    }
    val helper = helpers.get()
      ?: return NativeProtectionStatus(
        false, false, false, apiLevel, AdvancedProtectionHelper.REASON_SERVICE_UNAVAILABLE
      ).toMap()
    return helper.queryStatus().toMap()
  }

  /**
   * Called on Android's main thread. sendEvent throws once this module has left Expo's registry
   * (after a reload); an exception there would crash the app, so it is caught.
   */
  private fun emitChange(enabled: Boolean) {
    try {
      sendEvent(EVENT_ON_CHANGE, mapOf("enabled" to enabled, "timestamp" to System.currentTimeMillis()))
    } catch (_: Exception) {
      // The JavaScript side is gone; there is no one left to tell.
    }
  }

  /**
   * Expo runs the lifecycle blocks below inside a promise that nothing reads, so an exception or a
   * linkage error thrown there would vanish without a trace. Log it instead. Other Errors
   * (OutOfMemoryError and the like) are let through, as in [AdvancedProtectionHelper].
   */
  private inline fun logged(what: String, block: () -> Unit) {
    try {
      block()
    } catch (e: Exception) {
      Log.e(TAG, "Failed to $what", e)
    } catch (e: LinkageError) {
      Log.e(TAG, "Failed to $what", e)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("YloveAdvancedProtection")

    Events(EVENT_ON_CHANGE)

    Function("getStatus") {
      readStatus()
    }

    AsyncFunction("getStatusAsync") {
      readStatus()
    }

    // Registered only while JavaScript has at least one "onChange" listener. Expo calls this once,
    // when the first listener is added, so a failure here means no events until all listeners are
    // removed and one is added again: say why in logcat.
    OnStartObserving(EVENT_ON_CHANGE) {
      logged("start listening for Advanced Protection changes") {
        if (!helpers.startObserving(::emitChange) && Build.VERSION.SDK_INT >= ADVANCED_PROTECTION_MIN_API) {
          Log.w(TAG, "Not listening for Advanced Protection changes: ${readStatus()["reason"]}")
        }
      }
    }

    OnStopObserving(EVENT_ON_CHANGE) {
      logged("stop listening for Advanced Protection changes") {
        helpers.stopObserving()
      }
    }

    // For example on a JavaScript reload: never leave a system callback behind.
    OnDestroy {
      logged("release the Advanced Protection callback") {
        helpers.destroy()
      }
    }
  }
}

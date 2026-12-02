package dev.yitzjordan.advancedprotection

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.annotation.RequiresApi
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val ADVANCED_PROTECTION_MIN_API = 36
private const val QUERY_PERMISSION = "android.permission.QUERY_ADVANCED_PROTECTION_MODE"
private const val EVENT_ON_CHANGE = "onChange"

class YloveAdvancedProtectionModule : Module() {
  private val helperLock = Any()
  private var helper: AdvancedProtectionHelper? = null

  /** The helper, created on first use. Null below Android 16 or without a React context. */
  private fun helperOrNull(): AdvancedProtectionHelper? {
    if (Build.VERSION.SDK_INT < ADVANCED_PROTECTION_MIN_API) return null
    synchronized(helperLock) {
      helper?.let { return it }
      val context = appContext.reactContext?.applicationContext ?: return null
      return createHelper(context).also { helper = it }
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
    val helper = helperOrNull()
      ?: return NativeProtectionStatus(
        false, false, false, apiLevel, AdvancedProtectionHelper.REASON_SERVICE_UNAVAILABLE
      ).toMap()
    return helper.queryStatus().toMap()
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

    // Registered only while JavaScript has at least one "onChange" listener.
    OnStartObserving(EVENT_ON_CHANGE) {
      helperOrNull()?.startObserving { enabled ->
        sendEvent(
          EVENT_ON_CHANGE,
          mapOf("enabled" to enabled, "timestamp" to System.currentTimeMillis())
        )
      }
    }

    OnStopObserving(EVENT_ON_CHANGE) {
      synchronized(helperLock) { helper }?.stopObserving()
    }

    // For example on a JavaScript reload: never leave a system callback behind.
    OnDestroy {
      val current = synchronized(helperLock) {
        val h = helper
        helper = null
        h
      }
      current?.stopObserving()
    }
  }
}

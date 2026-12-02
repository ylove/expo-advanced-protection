package dev.yitzjordan.advancedprotection

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** A stand-in for Android's AdvancedProtectionManager that tests can steer. */
private class FakeProtectionService : ProtectionService {
  var enabled = false
  var throwOnQuery: Exception? = null
  var throwOnRegister: Exception? = null
  var throwOnUnregister: Exception? = null
  /** Like Android: call the listener with the current state as soon as it's registered. */
  var echoOnRegister = true

  val listeners = mutableListOf<ProtectionListener>()
  var registerCalls = 0
  var unregisterCalls = 0

  override fun isEnabled(): Boolean {
    throwOnQuery?.let { throw it }
    return enabled
  }

  override fun register(listener: ProtectionListener): Registration {
    registerCalls++
    throwOnRegister?.let { throw it }
    listeners += listener
    if (echoOnRegister) listener.onChanged(enabled)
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

class AdvancedProtectionHelperTest {
  private lateinit var service: FakeProtectionService
  private var permission = true
  private var serviceAvailable = true
  private val events = mutableListOf<Boolean>()

  private fun helper(apiLevel: Int = 37) = AdvancedProtectionHelper(
    apiLevel = apiLevel,
    serviceProvider = { if (serviceAvailable) service else null },
    hasPermission = { permission },
  )

  @Before
  fun setUp() {
    service = FakeProtectionService()
    permission = true
    serviceAvailable = true
    events.clear()
  }

  // --- queryStatus ---

  @Test
  fun `reports on with reason ok`() {
    service.enabled = true
    assertEquals(NativeProtectionStatus(true, true, true, 37, "ok"), helper().queryStatus())
  }

  @Test
  fun `reports off with reason ok`() {
    assertEquals(NativeProtectionStatus(true, false, true, 37, "ok"), helper().queryStatus())
  }

  @Test
  fun `reports the API level it was given`() {
    assertEquals(36, helper(apiLevel = 36).queryStatus().apiLevel)
  }

  @Test
  fun `missing permission is reported without asking the service`() {
    permission = false
    service.enabled = true
    service.throwOnQuery = IllegalStateException("must not be called")
    assertEquals(
      NativeProtectionStatus(true, false, false, 37, "missing_permission"),
      helper().queryStatus()
    )
  }

  @Test
  fun `SecurityException on query becomes missing_permission`() {
    service.enabled = true
    service.throwOnQuery = SecurityException("no QUERY_ADVANCED_PROTECTION_MODE")
    assertEquals(
      NativeProtectionStatus(true, false, false, 37, "missing_permission"),
      helper().queryStatus()
    )
  }

  @Test
  fun `other failures on query become service_unavailable, never enabled`() {
    service.enabled = true
    service.throwOnQuery = RuntimeException("DeadObjectException")
    val status = helper().queryStatus()
    assertFalse(status.enabled)
    assertEquals("service_unavailable", status.reason)
  }

  @Test
  fun `missing service is service_unavailable`() {
    serviceAvailable = false
    assertEquals(
      NativeProtectionStatus(false, false, true, 37, "service_unavailable"),
      helper().queryStatus()
    )
  }

  @Test
  fun `a service provider that throws counts as no service`() {
    val helper = AdvancedProtectionHelper(37, { throw IllegalStateException("boom") }, { true })
    assertEquals("service_unavailable", helper.queryStatus().reason)
    assertFalse(helper.startObserving { })
  }

  @Test
  fun `a permission check that throws counts as no permission`() {
    val helper = AdvancedProtectionHelper(37, { service }, { throw RuntimeException("boom") })
    assertEquals("missing_permission", helper.queryStatus().reason)
  }

  @Test
  fun `toMap has exactly the five fields JavaScript expects`() {
    assertEquals(
      mapOf(
        "supported" to true,
        "enabled" to false,
        "permissionGranted" to true,
        "apiLevel" to 37,
        "reason" to "ok"
      ),
      helper().queryStatus().toMap()
    )
  }

  // --- startObserving / stopObserving ---

  @Test
  fun `delivers the initial state and every change`() {
    val helper = helper()
    assertTrue(helper.startObserving { events += it })
    service.change(true)
    service.change(false) // paused
    service.change(true) // re-enabled
    assertEquals(listOf(false, true, false, true), events)
  }

  @Test
  fun `starting twice registers once`() {
    val helper = helper()
    assertTrue(helper.startObserving { events += it })
    assertTrue(helper.startObserving { events += it })
    assertEquals(1, service.registerCalls)
    assertEquals(1, service.listeners.size)
  }

  @Test
  fun `stop unregisters, and later changes are not delivered`() {
    val helper = helper()
    helper.startObserving { events += it }
    helper.stopObserving()
    assertEquals(1, service.unregisterCalls)
    assertFalse(helper.isObserving())
    service.change(true)
    assertEquals(listOf(false), events)
  }

  @Test
  fun `a change already queued when stop ran is dropped`() {
    service.echoOnRegister = false
    val helper = helper()
    helper.startObserving { events += it }
    val queued = service.listeners.single() // Android captured this callback before we unregistered
    helper.stopObserving()
    queued.onChanged(true)
    assertTrue(events.isEmpty())
  }

  @Test
  fun `a stale callback from an earlier registration is dropped after restart`() {
    service.echoOnRegister = false
    val helper = helper()
    helper.startObserving { events += it }
    val stale = service.listeners.single()
    helper.stopObserving()
    helper.startObserving { events += it }
    stale.onChanged(true)
    assertTrue(events.isEmpty())
    service.change(true)
    assertEquals(listOf(true), events)
  }

  @Test
  fun `stop without start does nothing`() {
    val helper = helper()
    helper.stopObserving()
    helper.stopObserving()
    assertEquals(0, service.unregisterCalls)
  }

  @Test
  fun `stop twice unregisters once`() {
    val helper = helper()
    helper.startObserving { }
    helper.stopObserving()
    helper.stopObserving()
    assertEquals(1, service.unregisterCalls)
  }

  @Test
  fun `stop survives an unregister that throws`() {
    service.throwOnUnregister = IllegalStateException("service already gone")
    val helper = helper()
    helper.startObserving { }
    helper.stopObserving()
    assertFalse(helper.isObserving())
  }

  @Test
  fun `start, stop, start registers again`() {
    val helper = helper()
    helper.startObserving { events += it }
    helper.stopObserving()
    assertTrue(helper.startObserving { events += it })
    assertEquals(2, service.registerCalls)
    service.change(true)
    assertEquals(listOf(false, false, true), events)
  }

  @Test
  fun `SecurityException on register leaves nothing registered`() {
    service.throwOnRegister = SecurityException("no QUERY_ADVANCED_PROTECTION_MODE")
    val helper = helper()
    assertFalse(helper.startObserving { events += it })
    assertFalse(helper.isObserving())
    // A later attempt is allowed to try again.
    service.throwOnRegister = null
    assertTrue(helper.startObserving { events += it })
  }

  @Test
  fun `no permission means no registration`() {
    permission = false
    val helper = helper()
    assertFalse(helper.startObserving { events += it })
    assertEquals(0, service.registerCalls)
  }

  @Test
  fun `no service means no registration`() {
    serviceAvailable = false
    assertFalse(helper().startObserving { events += it })
  }
}

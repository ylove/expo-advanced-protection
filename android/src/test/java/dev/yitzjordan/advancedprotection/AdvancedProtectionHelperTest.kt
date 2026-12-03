package dev.yitzjordan.advancedprotection

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import kotlin.concurrent.thread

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
  fun `a linkage error on query becomes service_unavailable, never enabled`() {
    service.enabled = true
    service.throwOnQuery = NoSuchMethodError("isAdvancedProtectionEnabled")
    val status = helper().queryStatus()
    assertFalse(status.enabled)
    assertEquals("service_unavailable", status.reason)
  }

  @Test
  fun `a service provider that throws a linkage error counts as no service`() {
    val helper = AdvancedProtectionHelper(
      apiLevel = 37,
      serviceProvider = { throw NoClassDefFoundError("AdvancedProtectionManager") },
      hasPermission = { true },
    )
    assertEquals("service_unavailable", helper.queryStatus().reason)
    assertFalse(helper.startObserving { })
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
  fun `a linkage error on register leaves nothing registered, and a later start registers`() {
    service.throwOnRegister = NoSuchMethodError("registerAdvancedProtectionCallback")
    val helper = helper()
    assertFalse(helper.startObserving { events += it })
    assertFalse(helper.isObserving())
    service.throwOnRegister = null
    assertTrue(helper.startObserving { events += it })
    assertEquals(2, service.registerCalls)
    assertEquals(listOf(false), events)
  }

  @Test
  fun `a fatal error from register is rethrown, after clearing the registration state`() {
    service.throwOnRegister = OutOfMemoryError("test")
    val helper = helper()
    try {
      helper.startObserving { }
      throw AssertionError("expected the OutOfMemoryError to be rethrown")
    } catch (_: OutOfMemoryError) {
      // Expected.
    }
    assertFalse(helper.isObserving())
  }

  @Test
  fun `stop survives an unregister that throws a linkage error`() {
    service.throwOnUnregister = NoSuchMethodError("unregisterAdvancedProtectionCallback")
    val helper = helper()
    helper.startObserving { }
    helper.stopObserving()
    assertFalse(helper.isObserving())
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

  // --- review follow-ups ---

  @Test
  fun `starting twice keeps the first listener`() {
    val helper = helper()
    val second = mutableListOf<Boolean>()
    helper.startObserving { events += it }
    assertTrue(helper.startObserving { second += it })
    service.change(true)
    assertEquals(listOf(false, true), events)
    assertTrue(second.isEmpty())
  }

  @Test
  fun `a listener that throws never reaches the thread delivering the callback`() {
    val helper = helper()
    helper.startObserving { throw IllegalArgumentException("module is gone") }
    service.change(true) // would throw here if the exception escaped
    assertTrue(helper.isObserving())
  }

  @Test
  fun `a callback from another thread during register is delivered without waiting for the lock`() {
    // Android delivers on the main thread while register() (on the module queue) may still be in
    // its binder call. The callback must not block on the lock startObserving holds.
    service.echoOnRegister = false
    var delivered = false
    service.duringRegister = { listener ->
      val mainThread = thread { listener.onChanged(true) }
      mainThread.join(2_000)
      delivered = !mainThread.isAlive
    }
    val helper = helper()
    assertTrue(helper.startObserving { events += it })
    assertTrue("callback blocked on the helper's lock", delivered)
    assertEquals(listOf(true), events)
  }

  @Test
  fun `stop during register leaves nothing registered`() {
    val helper = helper()
    service.duringRegister = { helper.stopObserving() }
    assertFalse(helper.startObserving { events += it })
    assertFalse(helper.isObserving())
    assertTrue(service.listeners.isEmpty())
  }

  @Test
  fun `a failed service lookup is tried again`() {
    var lookups = 0
    val helper = AdvancedProtectionHelper(
      apiLevel = 37,
      serviceProvider = {
        lookups++
        if (lookups == 1) throw IllegalStateException("transient") else service
      },
      hasPermission = { true },
    )
    assertEquals("service_unavailable", helper.queryStatus().reason)
    assertEquals("ok", helper.queryStatus().reason)
    helper.queryStatus()
    assertEquals(2, lookups) // found once, then reused
  }
}

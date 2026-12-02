package dev.yitzjordan.advancedprotection

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * The module's lifecycle races: Expo's module queue starts and stops observing, and the module is
 * destroyed from another thread (JavaScript reload, Updates.reloadAsync()).
 */
class HelperHolderTest {
  private lateinit var service: FakeProtectionService
  private var helpersCreated = 0

  /** Called inside the helper's startObserving, before it registers. */
  private var beforeRegister: () -> Unit = {}

  private val holder by lazy {
    HelperHolder {
      helpersCreated++
      AdvancedProtectionHelper(
        apiLevel = 37,
        serviceProvider = { service },
        hasPermission = {
          beforeRegister()
          true
        },
      )
    }
  }

  private val events = mutableListOf<Boolean>()

  @Before
  fun setUp() {
    service = FakeProtectionService()
    helpersCreated = 0
    beforeRegister = {}
    events.clear()
  }

  @Test
  fun `start, change, stop`() {
    assertTrue(holder.startObserving { events += it })
    service.change(true)
    holder.stopObserving()
    service.change(false)
    assertEquals(listOf(false, true), events)
    assertTrue(service.listeners.isEmpty())
  }

  @Test
  fun `destroy unregisters`() {
    holder.startObserving { events += it }
    holder.destroy()
    assertTrue(service.listeners.isEmpty())
  }

  @Test
  fun `a start queued behind destroy registers nothing and creates no helper`() {
    holder.get()
    holder.destroy()
    assertFalse(holder.startObserving { events += it })
    assertNull(holder.get())
    assertEquals(1, helpersCreated)
    assertEquals(0, service.registerCalls)
  }

  @Test
  fun `destroy that runs after a start got its helper is undone by that start`() {
    // The start holds the helper; destroy() runs completely (finding nothing to stop) before the
    // start registers. Without the re-check this registration would never be removed.
    var destroyedOnce = false
    beforeRegister = {
      if (!destroyedOnce) {
        destroyedOnce = true
        holder.destroy()
      }
    }
    assertFalse(holder.startObserving { events += it })
    assertTrue(service.listeners.isEmpty())
  }

  @Test
  fun `destroy from another thread while register is in flight leaves nothing registered`() {
    val inRegister = CountDownLatch(1)
    val release = CountDownLatch(1)
    service.duringRegister = {
      inRegister.countDown()
      release.await(2, TimeUnit.SECONDS)
    }
    val starter = thread { holder.startObserving { events += it } }
    assertTrue(inRegister.await(2, TimeUnit.SECONDS))
    val destroyer = thread { holder.destroy() }
    Thread.sleep(50) // let destroy() reach the helper's lock
    release.countDown()
    starter.join(2_000)
    destroyer.join(2_000)
    assertFalse(starter.isAlive || destroyer.isAlive)
    assertTrue(service.listeners.isEmpty())
  }

  @Test
  fun `stop and destroy are safe in any number and order`() {
    holder.stopObserving()
    holder.destroy()
    holder.destroy()
    holder.stopObserving()
    assertEquals(0, service.registerCalls)
  }
}

package com.systemdesign.choreolayer

import org.junit.Assert.*
import org.junit.Test

class MixerCommandQueueTest {
    private fun connected() = MixerCommandQueue().also { it.drainFor("session-a") }

    @Test
    fun sliderUpdatesCoalesceWithoutDroppingMuteOrSolo() {
        val queue = connected()
        queue.enqueueControl("session-a", "bass", "percent", 50)
        queue.enqueueControl("session-a", "bass", "muted", true)
        queue.enqueueControl("session-a", "bass", "percent", 110)
        queue.enqueueControl("session-a", "bass", "solo", false)
        queue.enqueueControl("session-a", null, "masterPercent", 40)
        queue.enqueueControl("session-a", null, "masterPercent", 75)
        val commands = queue.drainFor("session-a")
        assertEquals(4, commands.size)
        assertEquals(listOf(110), commands.mapNotNull { it["percent"] })
        assertEquals(listOf(true), commands.mapNotNull { it["muted"] })
        assertEquals(listOf(false), commands.mapNotNull { it["solo"] })
        assertEquals(listOf(75), commands.mapNotNull { it["masterPercent"] })
        assertTrue(queue.drainFor("session-a").isEmpty())
    }

    @Test
    fun switchingSessionsDropsPendingAndRejectsOldUiCallbacks() {
        val queue = connected()
        queue.enqueueControl("session-a", "bass", "percent", 80)
        assertTrue(queue.drainFor("session-b").isEmpty())
        queue.enqueueControl("session-a", "bass", "percent", 90)
        queue.enqueueRecord("session-a")
        queue.enqueueChoice("session-a", "proposal", "accept")
        assertTrue(queue.drainFor("session-b").isEmpty())
        queue.clear()
        assertFalse(queue.isCurrent("session-b"))
    }

    @Test
    fun recordIsQueuedOnceAndProposalChoiceKeepsItsIdentity() {
        val queue = connected()
        repeat(10) { queue.enqueueRecord("session-a") }
        queue.enqueueChoice("session-a", "proposal-42", "dismiss")
        val commands = queue.drainFor("session-a")
        assertEquals(listOf("record"), commands.mapNotNull { it["action"] })
        assertEquals("proposal-42", commands.last()["suggestionId"])
        assertEquals("dismiss", commands.last()["choice"])
        assertTrue(commands.all { it["session"] == "session-a" })
    }

    @Test
    fun transportIsBoundedDeduplicatedAndSessionScoped() {
        val queue = connected()
        queue.enqueueTransport("old-session", "play")
        queue.enqueueTransport("session-a", "invalid")
        repeat(10) { queue.enqueueTransport("session-a", "play") }
        queue.enqueueTransport("session-a", "loopA")
        assertEquals(
            listOf("play", "loopA"),
            queue.drainFor("session-a").map { it["transportAction"] },
        )
        queue.enqueueTransport("session-a", "loopB")
        assertTrue(queue.drainFor("session-b").isEmpty())
    }

    @Test
    fun wakeNotificationsNeverDrainOrDuplicateCommandsAndCanFailSafely() {
        val wakeups = mutableListOf<String>()
        val queue = MixerCommandQueue { wakeups.add(it); error("transport unavailable") }
        queue.drainFor("session-a")
        queue.enqueueTransportValue("stale", "seek", 10.0)
        assertTrue(wakeups.isEmpty())
        queue.enqueueTransportValue("session-a", "seek", 10.0)
        queue.enqueueTransportValue("session-a", "seek", 12.0)
        assertEquals(listOf("session-a", "session-a"), wakeups)
        assertEquals(12.0, queue.drainFor("session-a").single()["value"])
        assertTrue(queue.drainFor("session-a").isEmpty())
    }

    @Test
    fun seekAndRateKeepLatestValuesWithoutLosingOtherControls() {
        val queue = connected()
        queue.enqueueTransportValue("old", "seek", 10.0)
        queue.enqueueTransportValue("session-a", "seek", -1.0)
        queue.enqueueTransportValue("session-a", "seek", Double.NaN)
        queue.enqueueTransportValue("session-a", "setRate", 2.0)
        queue.enqueueTransportValue("session-a", "invalid", 1.0)
        assertTrue(queue.drainFor("session-a").isEmpty())
        queue.enqueueTransportValue("session-a", "seek", 20.0)
        queue.enqueueTransportValue("session-a", "setRate", .75)
        queue.enqueueTransport("session-a", "pause")
        queue.enqueueTransportValue("session-a", "seek", 32.25)
        queue.enqueueTransportValue("session-a", "setRate", 1.25)
        val commands = queue.drainFor("session-a")
        assertEquals(3, commands.size)
        assertEquals(32.25, commands.single { it["transportAction"] == "seek" }["value"])
        assertEquals(1.25, commands.single { it["transportAction"] == "setRate" }["value"])
        queue.enqueueTransportValue("session-a", "seek", 8.0)
        assertTrue(queue.drainFor("session-b").isEmpty())
    }

    @Test
    fun reviewCommandsKeepTakeIdentityAndRejectStaleSessions() {
        val queue = connected()
        queue.enqueueReview("old-session", "take-a", "save")
        queue.enqueueReview("session-a", "", "save")
        queue.enqueueReview("session-a", "take-a", "invalid")
        repeat(10) { queue.enqueueReview("session-a", "take-a", "discard") }
        queue.enqueueReview("session-a", "take-b", "save")
        val commands = queue.drainFor("session-a")
        assertEquals(2, commands.size)
        assertEquals("take-a", commands[0]["takeId"])
        assertEquals("discard", commands[0]["reviewAction"])
        assertEquals("take-b", commands[1]["takeId"])
        queue.enqueueTransport("session-a", "rate")
        assertTrue(queue.drainFor("session-b").isEmpty())
    }

    @Test
    fun queueRemainsBoundedAndCanAcceptAfterDraining() {
        val queue = connected()
        repeat(150) { queue.enqueueChoice("session-a", "proposal-$it", "accept") }
        assertEquals(100, queue.drainFor("session-a").size)
        queue.enqueueRecord("session-a")
        assertEquals(1, queue.drainFor("session-a").size)
    }

    @Test
    fun concurrentPollAndUiStorageDoesNotMixLayerValues() {
        val queue = connected()
        val threads =
            (0..3).map { stem ->
                Thread {
                        repeat(500) {
                            queue.enqueueControl("session-a", "layer-$stem", "percent", it)
                        }
                    }
                    .also { it.start() }
            }
        threads.forEach { it.join() }
        val commands = queue.drainFor("session-a")
        assertEquals(4, commands.size)
        assertEquals(4, commands.map { it["stem"] }.toSet().size)
        assertTrue(commands.all { it["percent"] == 499 })
    }
}

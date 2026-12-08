package com.systemdesign.choreolayer

/**
 * Bounded commands waiting for the phone's next mixer poll. Every command belongs to one session.
 */
internal class MixerCommandQueue(private val onPending: (String) -> Unit = {}) {
    private var session = ""
    private val pending = mutableListOf<Map<String, Any>>()

    private fun add(command: Map<String, Any>) {
        pending.add(command)
        // Notifications are only wake-ups. Commands remain here for exactly one poll drain.
        runCatching { onPending(session) }
    }

    @Synchronized fun isCurrent(expectedSession: String) = session == expectedSession

    @Synchronized
    fun drainFor(nextSession: String): List<Map<String, Any>> {
        if (session != nextSession) {
            pending.clear()
            session = nextSession
        }
        return pending.toList().also { pending.clear() }
    }

    @Synchronized
    fun enqueueControl(expectedSession: String, stem: String?, field: String, value: Any) {
        if (session != expectedSession) return
        pending.removeAll {
            it["session"] == session &&
                (if (stem == null) it.containsKey("masterPercent")
                else
                    it["stem"] == stem &&
                        (it.containsKey(field) || (field == "percent" && it.containsKey("delta"))))
        }
        if (pending.size < 100)
            add(
                buildMap {
                    put("session", session)
                    if (stem != null) put("stem", stem)
                    put(field, value)
                }
            )
    }

    @Synchronized
    fun enqueueChoice(expectedSession: String, suggestionId: String, choice: String) {
        if (session == expectedSession && pending.size < 100)
            add(
                mapOf("session" to session, "suggestionId" to suggestionId, "choice" to choice)
            )
    }

    @Synchronized
    fun enqueueRecord(expectedSession: String) {
        if (
            session == expectedSession &&
                pending.size < 100 &&
                pending.none { it["action"] == "record" }
        )
            add(mapOf("session" to session, "action" to "record"))
    }

    @Synchronized
    fun enqueueTransport(expectedSession: String, action: String) {
        if (
            session != expectedSession ||
                action !in
                    listOf(
                        "play",
                        "pause",
                        "back",
                        "forward",
                        "loopA",
                        "loopB",
                        "clearLoop",
                        "rate",
                    )
        )
            return
        if (pending.any { it["transportAction"] == action }) return
        if (pending.size < 100)
            add(mapOf("session" to session, "transportAction" to action))
    }

    @Synchronized
    fun enqueueTransportValue(expectedSession: String, action: String, value: Double) {
        if (session != expectedSession || !value.isFinite()) return
        if (action == "seek" && value < 0 || action == "setRate" && value !in .5..1.5) return
        if (action !in listOf("seek", "setRate")) return
        pending.removeAll { it["transportAction"] == action }
        if (pending.size < 100)
            add(mapOf("session" to session, "transportAction" to action, "value" to value))
    }

    @Synchronized
    fun enqueueReview(expectedSession: String, take: String, action: String) {
        if (
            session != expectedSession ||
                take.isBlank() ||
                action !in listOf("play", "pause", "save", "discard", "retake")
        )
            return
        if (
            pending.none { it["takeId"] == take && it["reviewAction"] == action } &&
                pending.size < 100
        )
            add(mapOf("session" to session, "takeId" to take, "reviewAction" to action))
    }

    @Synchronized
    fun clear() {
        pending.clear()
        session = ""
    }
}

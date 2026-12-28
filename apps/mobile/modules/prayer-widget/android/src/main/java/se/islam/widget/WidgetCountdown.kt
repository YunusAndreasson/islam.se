package se.islam.widget

/**
 * What the native Chronometer counts to and how it reads: »om 2:15:43«, »om 47 min« in the last
 * hour and »om 00:45« in the last minute. It ticks in the launcher without waking anything.
 *
 * [changeMs] is when the next form begins. A phone that sleeps past it draws the old form for a
 * moment when the screen comes on, so every form has to stay true past its own end. That rules
 * out »om 2 tim 15 min«: Chronometer cannot name hours, and with them written into the format
 * a morning's first look at the phone read »om 5 tim −3 min«.
 */
internal data class WidgetCountdown(val baseMs: Long, val format: String, val changeMs: Long?) {
  companion object {
    private const val MINUTE = 60_000L

    fun at(target: Long, now: Long): WidgetCountdown {
      val left = target - now
      return when {
        left <= MINUTE -> WidgetCountdown(target, "om %s", null)
        // Rounded up, the hour's first minute would be 60, which Chronometer writes »1:00:00«.
        left > 59 * MINUTE -> WidgetCountdown(target, "om %s", target - 59 * MINUTE)
        // Round minutes up, as the rest of the app does near a prayer. Chronometer divides in
        // float seconds: half a second of headroom keeps an exact minute from becoming the next.
        else -> WidgetCountdown(target + MINUTE - 500, "om %.2s min", target - MINUTE)
      }
    }
  }
}

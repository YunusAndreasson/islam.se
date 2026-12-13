package se.islam.widget

// Chronometer supplies MM:SS, H:MM:SS or HH:MM:SS to its Formatter. Keep
// ticking in the launcher and change format only at a change in field width
// or the last minute. No minute-by-minute wakeups or static countdown text.
internal data class WidgetCountdown(val baseMs: Long, val format: String?, val changeMs: Long?) {
  companion object {
    private const val minute = 60_000L

    fun at(target: Long, now: Long, sunrise: Boolean): WidgetCountdown {
      val left = target - now
      if (left <= minute && !sunrise) return WidgetCountdown(target, null, null)
      // Round remaining minutes up, so 01:01 still reads "02 min".
      // Chronometer does its division in float seconds. Half a second of
      // headroom keeps an exact minute from rounding up on long countdowns.
      val base = target + minute - 500
      return when {
        left > 599 * minute -> WidgetCountdown(base, "%.5s", target - 599 * minute)
        left > 59 * minute -> WidgetCountdown(base, "%.4s", target - 59 * minute)
        else -> WidgetCountdown(base, "%.2s min", if (sunrise) null else target - minute)
      }
    }
  }
}

package se.islam.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WidgetCountdownTest {
  private val target = 1_800_000_000_000L
  private val second = 1_000L
  private val minute = 60 * second

  /** What android.widget.Chronometer prints when it counts down to its base. */
  private fun WidgetCountdown.shows(left: Long): String {
    val total = Math.round((baseMs - (target - left) - 499) / 1000f).toLong()
    val s = Math.abs(total)
    val clock = if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%02d:%02d".format(s / 60, s % 60)
    return format.format(if (total < 0) "\u2212$clock" else clock)
  }

  private fun drawnAt(left: Long) = WidgetCountdown.at(target, target - left)

  @Test fun changesFormTwice() {
    assertEquals("om 13:59:59", drawnAt(14 * 60 * minute).shows(14 * 60 * minute - second))
    assertEquals("om 2:15:43", drawnAt(200 * minute).shows(135 * minute + 43 * second))
    assertEquals("om 1:00:00", drawnAt(200 * minute).shows(60 * minute))
    assertEquals("om 59:59", drawnAt(60 * minute - second).shows(60 * minute - second))
    assertEquals("om 59 min", drawnAt(59 * minute).shows(59 * minute))
    assertEquals("om 47 min", drawnAt(50 * minute).shows(47 * minute))
    assertEquals("om 02 min", drawnAt(50 * minute).shows(minute + second))
    assertEquals("om 00:45", drawnAt(45 * second).shows(45 * second))
  }

  @Test fun asksToBeDrawnAgainOnlyAtTheHourAndTheLastMinute() {
    assertEquals(target - 59 * minute, drawnAt(200 * minute).changeMs)
    assertEquals(target - minute, drawnAt(59 * minute).changeMs)
    assertNull(drawnAt(minute).changeMs)
  }

  /** The phone slept past the change, and the screen comes on before the widget is redrawn. */
  @Test fun staysTrueWhenDrawnTooLate() {
    val asleep = drawnAt(400 * minute)
    for (left in 1..399) assertEquals(
      if (left >= 60) "om %d:%02d:00".format(left / 60, left % 60) else "om %02d:00".format(left),
      asleep.shows(left * minute))
    assertEquals("om 01 min", drawnAt(30 * minute).shows(20 * second))
  }
}

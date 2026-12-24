package se.islam.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class PrayerWidgetUpdatesTest {
  private fun ms(instant: String) = Instant.parse(instant).toEpochMilli()
  private fun keeps(zone: String, vararg at: String) =
    sameClock("Europe/Stockholm", ZoneId.of(zone), *at.map(::ms).toLongArray())

  private val winter = "2026-12-23T10:00:00Z"
  private val summer = "2027-07-01T10:00:00Z"
  private val beforeSummerTime = "2027-03-27T22:00:00Z"
  private val afterSummerTime = "2027-03-28T04:00:00Z"

  @Test fun keepsTheTimesWhereTheClockSaysTheSame() {
    for (zone in listOf("Europe/Stockholm", "Europe/Paris", "Europe/Amsterdam", "Europe/Rome", "Europe/Warsaw", "Europe/Sarajevo")) {
      assertTrue(zone, keeps(zone, winter, summer, beforeSummerTime, afterSummerTime))
    }
  }

  @Test fun stopsWhereItDoesNot() {
    assertFalse(keeps("Europe/Helsinki", winter))
    assertFalse(keeps("Europe/London", winter))
    assertFalse(sameClock("", ZoneId.of("Europe/Stockholm"), ms(winter)))
  }

  /** Tunis has no summer time: the same clock in December, and not once Sweden has changed. */
  @Test fun asksAtTheTimeCountedDownToAsWell() {
    assertTrue(keeps("Africa/Tunis", winter))
    assertFalse(keeps("Africa/Tunis", summer))
    assertTrue(keeps("Africa/Tunis", beforeSummerTime))
    assertFalse(keeps("Africa/Tunis", beforeSummerTime, afterSummerTime))
  }

  @Test fun redrawsForWhateverComesFirst() {
    val now = 1_800_000_000_000L
    val minute = 60_000L
    val boundary = now + 180 * minute
    assertEquals(now + 30 * minute, nextRedraw(now, boundary, null, null))
    assertEquals(now + 12 * minute, nextRedraw(now, boundary, now + 12 * minute, now + 20 * minute))
    assertEquals(now + 8 * minute, nextRedraw(now, boundary, now + 12 * minute, now + 8 * minute))
    assertEquals(now + 30 * minute, nextRedraw(now, boundary, now - minute, now + 90 * minute))
    // The prayer itself has a waking alarm and draws everything anew.
    assertNull(nextRedraw(now, now + 20 * minute, now + 20 * minute, null))
  }
}

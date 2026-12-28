package se.islam.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProviderInfo
import android.content.ComponentCallbacks
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.util.SizeF
import androidx.annotation.RequiresApi
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId

internal fun provider(context: Context) =
  ComponentName(context.packageName, "${context.packageName}.PrayerTimesWidgetProvider")

/** What the headline counts down to; null when a prayer has just begun. A schedule stored by
 *  1.3.34 or earlier has no headline, only the next prayer. */
internal fun countdownTarget(payload: JSONObject): Long? =
  (payload.optJSONObject("hero")?.optLong("atMs") ?: payload.optLong("nextAtMs")).takeIf { it > 0 }

/**
 * The schedule holds finished clock times, so it is only right where the clock says the same.
 * Compare the offsets that count, as PrayerZone.swift does. The complete rules go back to the
 * 1800s and differ between Stockholm and Paris, where every time on the widget still holds.
 */
internal fun sameClock(stored: String, current: ZoneId, vararg instants: Long): Boolean {
  if (stored == current.id) return true
  val saved = runCatching { ZoneId.of(stored).rules }.getOrNull() ?: return false
  return instants.map(Instant::ofEpochMilli).all { saved.getOffset(it) == current.rules.getOffset(it) }
}

private const val SUN_STEP = 30 * 60_000L

/** The next redraw that may wait for the screen: another form of the countdown, the end of
 *  »Dags för«, or a sun that has moved. The boundary has an alarm of its own. */
internal fun nextRedraw(now: Long, boundary: Long, change: Long?, settles: Long?): Long? =
  listOfNotNull(change, settles, now + SUN_STEP).filter { it > now && it < boundary }.minOrNull()

internal object PrayerWidgetUpdates {
  const val BOUNDARY = "se.islam.widget.PRAYER_BOUNDARY"
  private var observingConfiguration = false

  private fun store(context: Context) =
    context.getSharedPreferences("prayer-widget-schedule", Context.MODE_PRIVATE)

  @Synchronized
  fun save(context: Context, json: String) {
    check(store(context).edit().putString("snapshot", json).commit()) { "Widget schedule write failed" }
    refresh(context)
    // A picture for the widget picker must never cost the reader the schedule itself.
    if (Build.VERSION.SDK_INT >= 35) runCatching { showInPicker(context, JSONObject(json)) }
      .onFailure { Log.w("PrayerWidget", "Widget preview unavailable", it) }
  }

  /**
   * The reader's own times in the widget picker, as »Bara tider« so that the picker does not name
   * the place. The system allows two of these an hour: ask only when the times have changed, and
   * again next time if it said no.
   */
  @RequiresApi(35)
  private fun showInPicker(context: Context, snapshot: JSONObject) {
    val payload = snapshot.getJSONArray("entries").getJSONObject(0).getJSONObject("payload")
    val rows = payload.getJSONArray("rows")
    val theme = snapshot.optString("theme")
    val shown = (0 until rows.length()).joinToString(" ", "$theme ") { rows.getJSONObject(it).optString("time") }
    if (store(context).getString("picker", null) == shown) return
    // The two-by-two cells the picker lays out, on a small and on an ordinary phone.
    val options = Bundle().apply {
      putParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, arrayListOf(SizeF(136f, 124f), SizeF(148f, 176f)))
    }
    val views = PrayerWidgetViews.render(context, options, payload, theme, null, System.currentTimeMillis(),
      snapshot.optJSONArray("skies"), "times", picker = true)
    if (AppWidgetManager.getInstance(context)
        .setWidgetPreview(provider(context), AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN, views)) {
      store(context).edit().putString("picker", shown).apply()
    }
  }

  @Synchronized
  fun refresh(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    val ids = manager.getAppWidgetIds(provider(context))
    val alarms = context.getSystemService(AlarmManager::class.java)
    val boundary = PendingIntent.getBroadcast(context, 0, Intent(BOUNDARY).setComponent(provider(context)),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val precision = PendingIntent.getBroadcast(context, 1, Intent(BOUNDARY).setComponent(provider(context)),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    alarms.cancel(precision)
    if (ids.isEmpty()) {
      alarms.cancel(boundary)
      return
    }
    observeConfiguration(context.applicationContext)
    val now = System.currentTimeMillis()
    val json = store(context).getString("snapshot", null)
    val snapshot = json?.let { runCatching { JSONObject(it) }.getOrNull() }
    val end = snapshot?.optLong("validUntilMs") ?: 0
    var current: JSONObject? = null
    var nextBoundary = end
    var settles: Long? = null
    val entries = snapshot?.optJSONArray("entries")
    val status = when {
      json != null && (snapshot == null || entries == null) -> "error"
      snapshot == null || entries == null || entries.length() == 0 -> "empty"
      now >= end -> "expired"
      else -> {
        for (index in 0 until entries.length()) {
          val entry = entries.optJSONObject(index) ?: continue
          val from = entry.optLong("fromMs")
          val payload = entry.optJSONObject("payload")
          if (from > now) {
            // The end of »Dags för« waits for the screen. Look on for what may not wait.
            if (payload?.optBoolean("settles") == true) {
              if (settles == null) settles = from
              continue
            }
            nextBoundary = minOf(from, end)
            break
          }
          current = payload
        }
        val payload = current
        if (payload == null) "clock"
        else if (!sameClock(snapshot.optString("timeZone"), ZoneId.systemDefault(), now, countdownTarget(payload) ?: now)) "zone"
        else null
      }
    }

    // Keep the prayer boundary independent of cosmetic redraws. These alarms
    // are shared across instances and only the prayer boundary wakes the device.
    // A redraw due while the phone slept arrives as its screen comes on. That is
    // also why the provider asks for no updatePeriodMillis: those wake the phone.
    val exact = Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()
    val target = current?.let(::countdownTarget)
    val change = target?.let { WidgetCountdown.at(it, now).changeMs }
    val redraw = nextRedraw(now, nextBoundary, change, settles)
    if (status == null && redraw != null) {
      try {
        if (exact) alarms.setExact(AlarmManager.RTC, redraw, precision)
        else alarms.set(AlarmManager.RTC, redraw, precision)
      } catch (_: SecurityException) {
        alarms.set(AlarmManager.RTC, redraw, precision)
      }
    }

    // Exact alarms are already authorized
    // by the app's prayer-reminder setup. Use a best-effort wakeup if unavailable.
    if (status != null || nextBoundary <= now) {
      alarms.cancel(boundary)
    } else {
      try {
        if (exact) {
          alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextBoundary, boundary)
        } else {
          alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextBoundary, boundary)
        }
      } catch (error: SecurityException) {
        Log.w("PrayerWidget", "Exact widget refresh unavailable", error)
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextBoundary, boundary)
      }
    }

    ids.forEach { id ->
      manager.updateAppWidget(id, PrayerWidgetViews.render(context, manager.getAppWidgetOptions(id),
        current, snapshot?.optString("theme"), status, now, snapshot?.optJSONArray("skies"),
        details(context).getString(id.toString(), "automatic")))
    }
  }

  private fun observeConfiguration(app: Context) {
    if (observingConfiguration) return
    observingConfiguration = true
    app.registerComponentCallbacks(object : ComponentCallbacks {
      private var previous = Configuration(app.resources.configuration)
      override fun onConfigurationChanged(config: Configuration) {
        val changed = previous.uiMode != config.uiMode || previous.fontScale != config.fontScale ||
          previous.locales != config.locales || previous.layoutDirection != config.layoutDirection
        previous = Configuration(config)
        if (changed) refresh(app)
      }
      override fun onLowMemory() = Unit
    })
  }
}

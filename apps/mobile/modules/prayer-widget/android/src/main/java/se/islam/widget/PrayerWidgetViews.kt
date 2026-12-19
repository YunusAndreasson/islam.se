package se.islam.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.LinearGradient
import android.graphics.RadialGradient
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.sin

internal object PrayerWidgetViews {
  private data class Palette(val paper: Int, val ink: Int, val muted: Int, val brass: Int, val rule: Int)

  private fun rgb(hex: String) = Color.parseColor(hex)
  private val light = Palette(rgb("#f6f3ed"), rgb("#191821"), rgb("#403743"), rgb("#633b13"), rgb("#68403743"))
  private val dark = Palette(rgb("#161a26"), rgb("#fff5e3"), rgb("#e5dfdf"), rgb("#ffda92"), rgb("#62ffffff"))
  private const val HORIZONTAL_PADDING = 14f

  fun render(context: Context, options: Bundle, payload: JSONObject?, preference: String?, status: String?, now: Long, skies: JSONArray?, detail: String?): RemoteViews {
    val useDark = when (preference) {
      "light" -> false
      "dark" -> true
      else -> context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    }
    val palette = if (useDark) dark else light
    val sizes = if (Build.VERSION.SDK_INT >= 33) {
      options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, SizeF::class.java)
    } else if (Build.VERSION.SDK_INT >= 31) {
      @Suppress("DEPRECATION")
      options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
    } else null
    if (Build.VERSION.SDK_INT >= 31 && !sizes.isNullOrEmpty() && sizes.size <= 16) {
      return RemoteViews(sizes.associateWith { size ->
        card(context, palette, useDark, payload, status, now, skies, detail, size.width, size.height)
      })
    }
    return card(context, palette, useDark, payload, status, now, skies, detail,
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 136).toFloat(),
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 124).toFloat())
  }

  private fun card(context: Context, c: Palette, darkMode: Boolean, payload: JSONObject?, status: String?,
    now: Long, skies: JSONArray?, detail: String?, width: Float, height: Float): RemoteViews {
    fun view(layout: Int) = RemoteViews(context.packageName, layout)
    val root = view(R.layout.islam_widget)
    val destination = Intent(Intent.ACTION_VIEW, Uri.parse("islamse:///widget/prayer-times"))
      .setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    root.setOnClickPendingIntent(android.R.id.background,
      PendingIntent.getActivity(context, 0, destination, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    root.setImageViewBitmap(R.id.widget_paper, Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888).apply { eraseColor(c.paper) })
    root.removeAllViews(R.id.widget_body)

    fun add(child: RemoteViews) = root.addView(R.id.widget_body, child)
    fun gap(dp: Float, line: Boolean = false) {
      val gap = view(R.layout.islam_widget_gap)
      if (Build.VERSION.SDK_INT >= 31) gap.setViewLayoutHeight(R.id.widget_gap, dp, TypedValue.COMPLEX_UNIT_DIP)
      if (line) gap.setImageViewBitmap(R.id.widget_gap, rule(c.rule))
      add(gap)
    }

    val expanded = width >= 255 && height >= 121
    val large = expanded && height >= 280
    val roomy = height >= 175
    val tall = height >= 400
    if (payload == null || status != null) {
      val message = view(R.layout.islam_widget_state)
      message.label(R.id.widget_message_title, "Bönetider", c.ink)
      message.label(R.id.widget_message_text, when (status) {
        "zone" -> "Ny tidszon. Öppna appen för rätt tider."
        "clock" -> "Klockan har ändrats. Öppna appen för att uppdatera."
        "expired" -> "Bönetiderna behöver uppdateras. Öppna appen."
        "error" -> "Bönetiderna kunde inte läsas. Öppna appen."
        else -> "Öppna appen för att läsa in bönetider."
      }, c.muted)
      message.capSize(context, R.id.widget_message_title, 19f, height * .23f)
      message.capSize(context, R.id.widget_message_text, 13f, height * .15f)
      add(message)
      return root
    }

    fun link(view: RemoteViews, id: Int, query: String, value: String) {
      val uri = destination.data!!.buildUpon().appendQueryParameter(query, value).build()
      view.setOnClickPendingIntent(id, PendingIntent.getActivity(context, 0,
        Intent(destination).setData(uri), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    val text = WidgetText(context)
    // The host can round down its reported bounds. Leave clearance for that rounding,
    // and reserve the whole timetable before adding the hero's secondary elements.
    val contentWidth = width - 2 * HORIZONTAL_PADDING - 2
    var remaining = height - 26
    fun reserve(dp: Float): Boolean {
      if (dp > remaining) return false
      remaining -= dp
      return true
    }
    val flexibleDimensions = Build.VERSION.SDK_INT >= 31
    val rows = payload.optJSONArray("rows")
    val prayers = (0 until (rows?.length() ?: 0)).mapNotNull { rows?.optJSONObject(it) }
      .filterNot { it.optBoolean("isMarker") }
    // Keep visible separation between adjacent times when the five-column row is narrow.
    val cellWidth = if (large) contentWidth - 18 else contentWidth / prayers.size.coerceAtLeast(1) - 6
    val rowTime = text.fit(
      text.size(if (large) 17f else if (roomy) 15f else 12f, if (large) 21f else 18f),
      cellWidth, prayers.map { it.optString("time") },
    )
    val nameWidth = if (large) {
      cellWidth - (prayers.maxOfOrNull { text.width(it.optString("time"), rowTime) } ?: 0f)
    } else cellWidth
    val rowName = text.fit(
      text.size(if (large) 16f else if (roomy) 12f else 10f, if (large) 20f else 16f),
      nameWidth, prayers.map { it.optString("arabic") },
    )
    val cellPadding = when {
      large && tall -> 7f
      large -> 3f
      else -> 2f
    }
    if (expanded && prayers.isNotEmpty()) {
      remaining -= if (large) {
        prayers.size * (maxOf(text.line(rowName), text.line(rowTime)) + cellPadding * 2)
      } else {
        text.line(rowName) + text.line(rowTime) + cellPadding * 2
      }
    }

    val city = payload.optString("location").ifEmpty { "Bönetider" }
    val hijri = payload.optString("hijri")
    val nextAt = payload.optLong("nextAtMs")
    val nextName = payload.optString("nextArabic")
    val hasNext = nextAt > now && nextName.isNotEmpty()
    val target = payload.optString("nextTime")
    val marker = payload.optString("nextKey") == "sunrise"
    val headline = if (marker) "Fajr slutar" else nextName
    val title = when {
      !hasNext -> if (expanded) "Ingen kommande tid" else "Ingen tid"
      expanded -> "$headline  $target"
      else -> headline
    }
    val requestedTitle = when {
      !hasNext -> 16f
      large -> 34f
      expanded && roomy -> 27f
      expanded -> 25f
      roomy -> 21f
      else -> 17f
    }
    val titleSize = text.size(requestedTitle, if (expanded && roomy) 32f else if (roomy) 25f else 20f)
    val compactTime = text.fit(text.size(if (roomy) 41f else 33f, if (roomy) 46f else 36f), contentWidth, listOf(target))
    val hero = view(if (expanded) R.layout.islam_widget_hero else R.layout.islam_widget_compact)
    val solar = payload.optJSONObject("solar")
    // Anchor the compact sky to the name row so changes to the city or timer
    // can't move the horizon behind the clock. Preserve a readable name first.
    val showSky = !expanded && solar != null && skies != null &&
      contentWidth >= 48f + text.width(title, 13f)
    if (solar != null && skies != null) {
      root.setImageViewBitmap(R.id.widget_paper, sky(solar, now, darkMode, skies, width, height, hero, showSky))
    }
    val titleWidth = when {
      expanded -> contentWidth * .78f
      showSky -> contentWidth - 48f
      else -> contentWidth
    }
    val fittedTitle = text.fit(titleSize, titleWidth, listOf(title))
    var heroHeight = maxOf(text.line(fittedTitle), if (showSky) 26f else 0f) + if (expanded) 2 else 3
    if (!expanded && hasNext) heroHeight += text.line(compactTime)
    remaining -= heroHeight

    val gapUnit = if (flexibleDimensions) 4f else 6f
    val citySize = text.size(if (roomy) 13f else 11f, if (roomy) 17f else 13f)
    val hijriSize = text.size(11f, 15f)
    val labelSize = text.size(if (roomy) 13f else 11f, if (roomy) 17f else 13f)
    val timerSize = text.fit(text.size(if (roomy) 16f else 12f, if (roomy) 20f else 15f),
      contentWidth, listOf("00:00:00"))
    val tomorrowLabel = hasNext && payload.optBoolean("nextIsTomorrow") && reserve(text.line(labelSize))
    val showTimer = hasNext && reserve(text.line(timerSize) + 2)
    val showLabel = tomorrowLabel || (expanded && hasNext && roomy && !marker && reserve(text.line(labelSize)))
    val showCity = detail != "times" && reserve(maxOf(text.line(citySize), text.line(hijriSize)) + gapUnit)
    val actions = large && reserve(40f)
    val footerLabel = text.size(12f, 15f)
    val footerTime = text.size(14f, 17f)
    fun footerSpace() = large && reserve(maxOf(text.line(footerLabel), text.line(footerTime)) + gapUnit)
    val sunrise = (0 until (rows?.length() ?: 0)).mapNotNull { rows?.optJSONObject(it) }.find { it.optBoolean("isMarker") }
    val showSunrise = sunrise != null && !marker && footerSpace()
    val showTomorrow = !(payload.optBoolean("nextIsTomorrow") && payload.optString("nextKey") == "fajr") && footerSpace()
    val showDivider = expanded && prayers.isNotEmpty() && reserve(gapUnit)
    val gaps = listOf(showCity, showDivider, showSunrise, showTomorrow).count { it }.coerceAtLeast(1)
    val extraGap = if (flexibleDimensions) (remaining / gaps).coerceIn(0f, 7f) else 0f

    if (showCity) {
      val contextLine = view(R.layout.islam_widget_context)
      contextLine.label(R.id.widget_city, if (detail == "hijri") hijri else city, c.ink)
      if (detail == "hijri") link(contextLine, R.id.widget_city, "shortcut", "manen")
      link(contextLine, R.id.widget_hijri, "shortcut", "manen")
      contextLine.size(R.id.widget_city, citySize)
      contextLine.label(R.id.widget_hijri, hijri, c.muted)
      contextLine.size(R.id.widget_hijri, hijriSize)
      contextLine.setViewVisibility(R.id.widget_hijri,
        if (detail == "automatic" && expanded && hijri.isNotEmpty() && text.width(hijri, hijriSize) < contentWidth / 2) View.VISIBLE else View.GONE)
      add(contextLine)
      gap(gapUnit + extraGap)
    }
    val nextLabel = if (payload.optBoolean("nextIsTomorrow")) "I morgon" else "Nästa bön"
    hero.label(R.id.widget_next_label, nextLabel, c.muted)
    hero.size(R.id.widget_next_label, labelSize)
    hero.setViewVisibility(R.id.widget_next_label, if (showLabel) View.VISIBLE else View.GONE)
    hero.label(R.id.widget_next, title, c.ink)
    hero.size(R.id.widget_next, fittedTitle)
    if (!expanded) {
      hero.setViewVisibility(R.id.widget_target_time, if (hasNext) View.VISIBLE else View.GONE)
      hero.label(R.id.widget_target_time, target, c.ink)
      hero.size(R.id.widget_target_time, compactTime)
    }
    hero.setViewVisibility(R.id.widget_timer, if (showTimer) View.VISIBLE else View.GONE)
    if (showTimer) {
      hero.setTextColor(R.id.widget_timer, c.brass)
      hero.size(R.id.widget_timer, timerSize)
      val timer = WidgetCountdown.at(nextAt, now, marker)
      hero.setChronometer(R.id.widget_timer, SystemClock.elapsedRealtime() + timer.baseMs - now, timer.format, true)
      hero.setChronometerCountDown(R.id.widget_timer, true)
    }
    prayers.find { it.optBoolean("isNext") && it.optString("time").length == 5 }?.let {
      val day = payload.optString("prayerDate")
      if (day.isNotEmpty()) link(hero, R.id.widget_headline, "preview", "$day/${it.optString("key")}")
    }
    add(hero)
    if (!expanded) return root
    if (showDivider) gap(gapUnit + extraGap, line = true)
    val schedule = if (large) null else view(R.layout.islam_widget_schedule)
    for (row in prayers) {
      val cell = view(if (large) R.layout.islam_widget_row else R.layout.islam_widget_cell)
      val day = payload.optString("prayerDate")
      val key = row.optString("key")
      if (day.isNotEmpty() && key.isNotEmpty() && row.optString("time").length == 5) {
        // PendingIntent identity includes the URI. Extras alone would make every cell open the last prayer.
        link(cell, R.id.widget_cell_content, "preview", "$day/$key")
      }
      val current = row.optBoolean("isCurrent")
      val name = row.optString("arabic")
      if (row.optBoolean("isNext")) {
        cell.setContentDescription(R.id.widget_cell_name, "$name, nästa bön")
        cell.setImageViewResource(R.id.widget_cell_fill, R.drawable.islam_widget_next)
      }
      cell.label(R.id.widget_cell_name, name, if (current) c.brass else c.muted)
      cell.label(R.id.widget_cell_time, row.optString("time"), if (current) c.brass else c.ink)
      cell.size(R.id.widget_cell_name, rowName)
      cell.size(R.id.widget_cell_time, rowTime)
      val horizontal = if (large) text.pixels(9f) else 0
      val vertical = text.pixels(cellPadding)
      cell.setViewPadding(R.id.widget_cell_content, horizontal, vertical, horizontal, vertical)
      if (current) {
        cell.setImageViewResource(R.id.widget_cell_fill,
          if (darkMode) R.drawable.islam_widget_current_dark else R.drawable.islam_widget_current_light)
        cell.setContentDescription(R.id.widget_cell_name, "$name, pågående bön")
      }
      if (schedule == null) add(cell) else schedule.addView(R.id.widget_schedule, cell)
    }
    if (schedule != null) add(schedule)
    fun footer(label: String, time: String) {
      gap(gapUnit + extraGap, line = true)
      val tomorrow = view(R.layout.islam_widget_large_footer)
      tomorrow.label(R.id.widget_tomorrow_label, label, c.muted)
      tomorrow.label(R.id.widget_tomorrow, time, c.brass)
      tomorrow.size(R.id.widget_tomorrow_label, footerLabel)
      tomorrow.size(R.id.widget_tomorrow, footerTime)
      add(tomorrow)
    }
    if (showSunrise) footer("Soluppgång", sunrise?.optString("time") ?: "–")
    if (showTomorrow) footer("Fajr i morgon", payload.optString("tomorrowFajr", "–"))
    if (actions) {
      val bar = view(R.layout.islam_widget_actions)
      for ((id, action) in listOf(R.id.widget_qibla to "qibla", R.id.widget_calendar to "calendar")) {
        bar.setTextColor(id, c.brass)
        bar.size(id, footerTime)
        link(bar, id, "shortcut", action)
      }
      add(bar)
    }
    return root
  }

  private fun RemoteViews.label(id: Int, value: String, color: Int) {
    setTextViewText(id, value)
    setTextColor(id, color)
  }

  private fun RemoteViews.size(id: Int, dp: Float) = setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_DIP, dp)

  private class WidgetText(context: Context) {
    private val metrics = context.resources.displayMetrics
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
      fontFeatureSettings = "tnum"
    }
    fun pixels(dp: Float): Int = (dp * metrics.density).toInt()
    fun size(sp: Float, maxDp: Float): Float =
      minOf(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, metrics) / metrics.density, maxDp)

    fun width(value: String, dp: Float): Float {
      paint.textSize = dp * metrics.density
      return paint.measureText(value) / metrics.density
    }

    fun fit(dp: Float, width: Float, values: List<String>): Float {
      val needed = values.maxOfOrNull { width(it, dp) } ?: 0f
      return if (needed > width) dp * width / needed else dp
    }

    fun line(dp: Float): Float {
      paint.textSize = dp * metrics.density
      val font = paint.fontMetrics
      return ceil(font.bottom - font.top + 1) / metrics.density
    }
  }

  private fun RemoteViews.capSize(context: Context, id: Int, sp: Float, maxDp: Float) {
    val metrics = context.resources.displayMetrics
    val scaledDp = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, metrics) / metrics.density
    // Host cells have fixed height. Honor font scale until a line would otherwise clip.
    setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_DIP, minOf(scaledDp, maxDp))
  }

  private fun rule(color: Int) = Bitmap.createBitmap(1, 12, Bitmap.Config.ARGB_8888).apply {
    setPixel(0, 6, color)
  }

  private fun sky(solar: JSONObject, now: Long, dark: Boolean, skies: JSONArray, width: Float, height: Float,
    hero: RemoteViews, showSky: Boolean): Bitmap {
    val start = solar.optLong("startMs")
    val end = solar.optLong("endMs")
    val samples = solar.optJSONArray("altitudes")
    val count = samples?.length() ?: 0
    val duration = (end - start).coerceAtLeast(1)
    val progress = ((now - start).toDouble() / duration).coerceIn(0.0, 1.0)
    val cursor = progress * (count - 1).coerceAtLeast(0)
    val index = floor(cursor).toInt().coerceAtMost((count - 2).coerceAtLeast(0))
    val before = samples?.optDouble(index, 0.0) ?: 0.0
    val after = samples?.optDouble(index + 1, before) ?: before
    val altitude = before + (after - before) * (cursor - index)
    val rising = after >= before
    val phase = when {
      altitude < -12 -> 3
      altitude < -2 -> if (rising) 1 else 2
      altitude < 4 -> if (rising) 4 else 5
      else -> 0
    }
    val colors = skies.getJSONObject(phase).getJSONArray(if (dark) "dark" else "light")
    // Bound the memory cost even for a host supplying 16 different sizes.
    val scale = 216f / maxOf(width, height, 1f)
    val w = (width * scale).roundToInt().coerceAtLeast(1)
    val h = (height * scale).roundToInt().coerceAtLeast(1)
    val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    paint.shader = LinearGradient(0f, 0f, 0f, h.toFloat(), rgb(colors.getString(0)), rgb(colors.getString(1)), Shader.TileMode.CLAMP)
    canvas.drawPaint(paint)
    val disc = rgb(colors.getString(2))
    if (showSky) {
      val art = Bitmap.createBitmap(132, 78, Bitmap.Config.ARGB_8888)
      val scene = Canvas(art)
      scene.scale(3f, 3f)
      if (phase == 3) {
        paint.shader = null
        paint.color = disc
        fun star(x: Float, y: Float, radius: Float, alpha: Int) {
          paint.alpha = alpha
          scene.drawCircle(x, y, radius, paint)
        }
        star(5f, 10f, .65f, 150)
        star(13f, 5f, 1f, 240)
        star(20f, 9f, .55f, 170)
        star(31f, 3f, .65f, 150)
        star(37f, 8f, .85f, 220)
      }
      drawSun(scene, paint, solar, progress, duration, altitude, phase, colors, 22f, 16f, 17f, 22f)
      hero.setImageViewBitmap(R.id.widget_horizon, art)
      hero.setViewVisibility(R.id.widget_horizon, View.VISIBLE)
    } else if (width >= 255 && height >= 121) {
      val size = minOf(w * .127f, h * .21f)
      drawSun(canvas, paint, solar, progress, duration, altitude, phase, colors,
        w * .855f, h * (if (height >= 280) .26f else .41f), size, size)
    }
    return bitmap
  }

  private fun drawSun(canvas: Canvas, paint: Paint, solar: JSONObject, progress: Double, duration: Long,
    altitude: Double, phase: Int, colors: JSONArray, center: Float, horizon: Float, size: Float, span: Float) {
    // Advance the stored hour angle with elapsed real time, even on DST days.
    // Older snapshots lack the angle and keep the disc centered until refreshed.
    val elapsed = (progress - solar.optDouble("progress", progress)) * duration
    val angle = solar.optDouble("hourAngle", 0.0) + elapsed / 240_000.0
    val x = center + size * .48f * sin(Math.toRadians(angle)).toFloat()
    val y = horizon - size * .55f * (altitude.toFloat() / 48f).coerceIn(-.65f, 1f)
    val disc = rgb(colors.getString(2))
    val glow = size * (if (phase == 3) .48f else .76f)
    paint.shader = RadialGradient(x, y, glow, disc, disc and 0x00ffffff, Shader.TileMode.CLAMP)
    paint.alpha = 114
    canvas.drawCircle(x, y, glow, paint)
    paint.shader = null
    paint.color = disc
    canvas.drawCircle(x, y, size * (if (phase == 3) .1f else .34f), paint)
    val edge = (disc and 0x00ffffff) or 0x20000000
    paint.shader = LinearGradient(center - span, horizon, center + span, horizon,
      intArrayOf(edge, disc, edge), null, Shader.TileMode.CLAMP)
    paint.strokeWidth = 1f
    canvas.drawLine(center - span, horizon, center + span, horizon, paint)
    if (kotlin.math.abs(altitude) < 6) {
      paint.shader = null
      paint.color = rgb(colors.getString(1))
      val ripple = horizon + size * .23f
      canvas.drawLine(x - size * .275f, ripple - 1f, x + size * .275f, ripple - 1f, paint)
      canvas.drawLine(x - size * .16f, ripple + 1f, x + size * .16f, ripple + 1f, paint)
    }
  }
}

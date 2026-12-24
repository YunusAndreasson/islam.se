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
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.text.SpannableString
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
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
  /** The sun beside the headline, in parts of the card's width. */
  private const val SUN_CENTER = .855f
  private const val SUN_SIZE = .127f
  private fun sunSize(width: Float, height: Float) = minOf(width * SUN_SIZE, height * .21f)

  /**
   * Which appearance to draw. From Android 12 a widget that follows the system carries both, and
   * the launcher picks: the phone goes dark in the evening without starting the app, and the
   * widget used to stay light until something else redrew it.
   */
  private class Look(val dark: Boolean, val both: Boolean) {
    fun color(view: RemoteViews, id: Int, pick: (Palette) -> Int) {
      if (both && Build.VERSION.SDK_INT >= 31) {
        view.setColorInt(id, "setTextColor", pick(PrayerWidgetViews.light), pick(PrayerWidgetViews.dark))
      } else view.setTextColor(id, pick(if (dark) PrayerWidgetViews.dark else PrayerWidgetViews.light))
    }

    fun picture(view: RemoteViews, id: Int, draw: (dark: Boolean) -> Bitmap) {
      if (both && Build.VERSION.SDK_INT >= 31) {
        view.setIcon(id, "setImageIcon", Icon.createWithBitmap(draw(false)), Icon.createWithBitmap(draw(true)))
      } else view.setImageViewBitmap(id, draw(dark))
    }

    fun drawable(context: Context, view: RemoteViews, id: Int, light: Int, night: Int) {
      if (both && Build.VERSION.SDK_INT >= 31) {
        view.setIcon(id, "setImageIcon", Icon.createWithResource(context, light), Icon.createWithResource(context, night))
      } else view.setImageViewResource(id, if (dark) night else light)
    }
  }

  fun render(context: Context, options: Bundle, payload: JSONObject?, preference: String?, status: String?, now: Long,
    skies: JSONArray?, detail: String?, picker: Boolean = false): RemoteViews {
    val look = when (preference) {
      "light" -> Look(dark = false, both = false)
      "dark" -> Look(dark = true, both = false)
      else -> Look(context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES, both = true)
    }
    val sizes = if (Build.VERSION.SDK_INT >= 33) {
      options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, SizeF::class.java)
    } else if (Build.VERSION.SDK_INT >= 31) {
      @Suppress("DEPRECATION")
      options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
    } else null
    if (Build.VERSION.SDK_INT >= 31 && !sizes.isNullOrEmpty() && sizes.size <= 16) {
      return RemoteViews(sizes.associateWith { size ->
        card(context, look, payload, status, now, skies, detail, picker, size.width, size.height)
      })
    }
    return card(context, look, payload, status, now, skies, detail, picker,
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 136).toFloat(),
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 124).toFloat())
  }

  private fun card(context: Context, look: Look, payload: JSONObject?, status: String?,
    now: Long, skies: JSONArray?, detail: String?, picker: Boolean, width: Float, height: Float): RemoteViews {
    fun view(layout: Int) = RemoteViews(context.packageName, layout)
    fun RemoteViews.label(id: Int, value: CharSequence, pick: (Palette) -> Int) {
      setTextViewText(id, value)
      look.color(this, id, pick)
    }
    fun palette(dark: Boolean) = if (dark) PrayerWidgetViews.dark else light
    val root = view(R.layout.islam_widget)
    val destination = Intent(Intent.ACTION_VIEW, Uri.parse("islamse:///widget/prayer-times"))
      .setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    root.setOnClickPendingIntent(android.R.id.background,
      PendingIntent.getActivity(context, 0, destination, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    look.picture(root, R.id.widget_paper) { dark ->
      Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888).apply { eraseColor(palette(dark).paper) }
    }
    root.removeAllViews(R.id.widget_body)

    fun add(child: RemoteViews) = root.addView(R.id.widget_body, child)
    fun gap(dp: Float, line: Boolean = false) {
      val gap = view(R.layout.islam_widget_gap)
      if (Build.VERSION.SDK_INT >= 31) gap.setViewLayoutHeight(R.id.widget_gap, dp, TypedValue.COMPLEX_UNIT_DIP)
      if (line) look.picture(gap, R.id.widget_gap) { rule(palette(it).rule) }
      add(gap)
    }

    val expanded = width >= 255 && height >= 121
    val large = expanded && height >= 280
    val roomy = height >= 175
    // The usual two rows of a tall phone leave a third of the card empty at the sizes below.
    val ample = expanded && !large && height >= 212
    val tall = height >= 400
    if (payload == null || status != null) {
      val message = view(R.layout.islam_widget_state)
      message.label(R.id.widget_message_title, "Bönetider") { it.ink }
      message.label(R.id.widget_message_text, when (status) {
        "zone" -> "Ny tidszon. Öppna appen för rätt tider."
        "clock" -> "Klockan har ändrats. Öppna appen för att uppdatera."
        "expired" -> "Bönetiderna behöver uppdateras. Öppna appen."
        "error" -> "Bönetiderna kunde inte läsas. Öppna appen."
        else -> "Öppna appen för att läsa in bönetider."
      }) { it.muted }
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
    // Keep visible separation between adjacent times when the five-column row is narrow. The
    // next prayer is bold, which runs a little wider than the weight measured here.
    val cellWidth = (if (large) contentWidth - 18 else contentWidth / prayers.size.coerceAtLeast(1) - 6) / 1.05f
    val rowTime = text.fit(
      text.size(if (large || ample) 17f else if (roomy) 15f else 12f, if (large || ample) 21f else 18f),
      cellWidth, prayers.map { it.optString("time") },
    )
    val nameWidth = if (large) {
      cellWidth - (prayers.maxOfOrNull { text.width(it.optString("time"), rowTime) } ?: 0f)
    } else cellWidth
    val rowName = text.fit(
      text.size(if (large) 16f else if (ample) 13f else if (roomy) 12f else 10f, if (large) 20f else 16f),
      nameWidth, prayers.map { it.optString("arabic") },
    )
    val cellPadding = when {
      large && tall -> 7f
      large -> 3f
      ample -> 5f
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
    val hero = payload.optJSONObject("hero")
    // Without a headline this is a schedule stored by 1.3.34 or earlier.
    val headline = hero?.optString("title") ?: payload.optString("nextArabic")
    val target = hero?.optString("time") ?: payload.optString("nextTime")
    val label = hero?.optString("label") ?: if (payload.optBoolean("nextIsTomorrow")) "I morgon" else ""
    val arrived = hero?.optString("kind") == "arrived"
    // The picker keeps its picture for days, so there what follows stands in for the countdown.
    val then = if (arrived || picker) hero?.optString("then").orEmpty() else ""
    val targetMs = countdownTarget(payload)?.takeIf { it > now }
    val hasNext = headline.isNotEmpty() && (arrived || targetMs != null)
    // Which day a time falls on matters more than the date, and more than the city.
    val note = if (expanded) payload.optString("note") else ""
    val title = when {
      !hasNext -> if (expanded) "Ingen kommande tid" else "Ingen tid"
      expanded -> "$headline  $target"
      else -> headline
    }
    val requestedTitle = when {
      !hasNext -> 16f
      large || ample -> 34f
      expanded && roomy -> 27f
      expanded -> 25f
      roomy -> 21f
      else -> 17f
    }
    val titleSize = text.size(requestedTitle, if (ample) 38f else if (expanded && roomy) 32f else if (roomy) 25f else 20f)
    val compactTime = text.fit(text.size(if (roomy) 41f else 33f, if (roomy) 46f else 36f), contentWidth, listOf(target))
    val head = view(if (expanded) R.layout.islam_widget_hero else R.layout.islam_widget_compact)
    val solar = payload.optJSONObject("solar")
    // Anchor the compact sky to the name row so changes to the city or timer
    // can't move the horizon behind the clock. Preserve a readable name first.
    val moment = if (solar != null && skies != null) Moment(solar, now, skies) else null
    val showSky = !expanded && moment != null && contentWidth >= 48f + text.width(title, 13f)
    if (moment != null && showSky) {
      look.picture(head, R.id.widget_horizon) { horizon(moment, it) }
      head.setViewVisibility(R.id.widget_horizon, View.VISIBLE)
    }
    val titleWidth = when {
      // Up to where the horizon begins, with room for the name's last digit to breathe.
      expanded -> width * (SUN_CENTER - SUN_SIZE) - HORIZONTAL_PADDING - 6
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
    val timerSize = text.fit(text.size(if (ample) 18f else if (roomy) 16f else 12f, if (ample) 22f else if (roomy) 20f else 15f),
      contentWidth, listOf(then.ifEmpty { "om 00:00:00" }))
    val showLabel = hasNext && label.isNotEmpty() && reserve(text.line(labelSize))
    val timer = targetMs?.takeIf { hasNext && !arrived && !picker }?.takeIf { reserve(text.line(timerSize) + 2) }
      ?.let { WidgetCountdown.at(it, now) }
    val showThen = then.isNotEmpty() && reserve(text.line(timerSize) + 2)
    val showCity = (detail != "times" || note.isNotEmpty()) && reserve(maxOf(text.line(citySize), text.line(hijriSize)) + gapUnit)
    val actions = large && reserve(40f)
    val footerLabel = text.size(12f, 15f)
    val footerTime = text.size(14f, 17f)
    fun footerSpace() = large && reserve(maxOf(text.line(footerLabel), text.line(footerTime)) + gapUnit)
    val sunrise = (0 until (rows?.length() ?: 0)).mapNotNull { rows?.optJSONObject(it) }.find { it.optBoolean("isMarker") }
    // Far north there may be no such time, and »Soluppgång –« is not worth its line.
    val showSunrise = sunrise?.optString("time")?.length == 5 && hero?.optString("kind") != "fajrEnd" && footerSpace()
    val showTomorrow = payload.optString("tomorrowFajr").length == 5 && footerSpace()
    val showDivider = expanded && prayers.isNotEmpty() && reserve(gapUnit)
    // What is left goes to the rows first: they are the reason to choose the large size.
    val airy = if (large && prayers.isNotEmpty()) (remaining / (3 * prayers.size)).coerceIn(0f, 4f) else 0f
    remaining -= airy * 2 * prayers.size
    val gaps = listOf(showCity, showDivider, showSunrise, showTomorrow).count { it }.coerceAtLeast(1)
    val extraGap = if (flexibleDimensions) (remaining / gaps).coerceIn(0f, if (ample) 10f else 7f) else 0f
    if (moment != null) {
      // The body is centred, so the headline moves with what else there is room for, and the
      // horizon follows it. At a fixed height the sun ended up on the divider.
      val lines = buildList {
        if (showCity) add(maxOf(citySize, hijriSize))
        if (showLabel) add(labelSize)
        add(fittedTitle)
        if (timer != null || showThen) add(timerSize)
        if (large) repeat(prayers.size) { add(maxOf(rowName, rowTime)) } else addAll(listOf(rowName, rowTime))
        repeat(listOf(showSunrise, showTomorrow).count { it }) { add(maxOf(footerLabel, footerTime)) }
      }
      // Lines are reserved with the font's outer padding, which the views leave out.
      val drawn = height - 26 - remaining + extraGap * gaps - lines.sumOf { (text.line(it) - text.drawn(it)).toDouble() }.toFloat()
      val beside = (if (showLabel) text.drawn(labelSize) else 0f) + 2 + text.drawn(fittedTitle) +
        if (timer != null || showThen) 2 + text.drawn(timerSize) else 0f
      val top = (height - drawn) / 2 +
        if (showCity) text.drawn(maxOf(citySize, hijriSize)) + gapUnit + extraGap else 0f
      // High in summer the disc stands nine tenths of its size above the horizon. Keep it off the date.
      val horizon = top + maxOf(beside / 2, sunSize(width, height) * .9f)
      look.picture(root, R.id.widget_paper) { sky(moment, it, width, height, if (expanded) horizon / height else null) }
    }

    if (showCity) {
      val contextLine = view(R.layout.islam_widget_context)
      val noteBeside = note.isNotEmpty() && detail != "times" && text.width(note, hijriSize) < contentWidth * .62f
      val left = if (note.isNotEmpty() && !noteBeside) note else if (detail == "hijri") hijri else city
      val right = when {
        noteBeside -> note
        note.isEmpty() && detail == "automatic" && expanded && text.width(hijri, hijriSize) < contentWidth / 2 -> hijri
        else -> ""
      }
      contextLine.label(R.id.widget_city, left) { it.ink }
      contextLine.size(R.id.widget_city, citySize)
      contextLine.label(R.id.widget_hijri, right) { it.muted }
      contextLine.size(R.id.widget_hijri, hijriSize)
      contextLine.setViewVisibility(R.id.widget_hijri, if (right.isNotEmpty()) View.VISIBLE else View.GONE)
      if (left == hijri) link(contextLine, R.id.widget_city, "shortcut", "manen")
      if (right == hijri) link(contextLine, R.id.widget_hijri, "shortcut", "manen")
      add(contextLine)
      gap(gapUnit + extraGap)
    }
    head.label(R.id.widget_next_label, label) { it.muted }
    head.size(R.id.widget_next_label, labelSize)
    head.setViewVisibility(R.id.widget_next_label, if (showLabel) View.VISIBLE else View.GONE)
    head.label(R.id.widget_next, title) { it.ink }
    head.size(R.id.widget_next, fittedTitle)
    if (!expanded) {
      head.setViewVisibility(R.id.widget_target_time, if (hasNext) View.VISIBLE else View.GONE)
      head.label(R.id.widget_target_time, target) { it.ink }
      head.size(R.id.widget_target_time, compactTime)
    }
    head.setViewVisibility(R.id.widget_timer, if (timer != null) View.VISIBLE else View.GONE)
    if (timer != null) {
      look.color(head, R.id.widget_timer) { it.brass }
      head.size(R.id.widget_timer, timerSize)
      head.setChronometer(R.id.widget_timer, SystemClock.elapsedRealtime() + timer.baseMs - now, timer.format, true)
      head.setChronometerCountDown(R.id.widget_timer, true)
    }
    head.setViewVisibility(R.id.widget_then, if (showThen) View.VISIBLE else View.GONE)
    head.label(R.id.widget_then, then) { it.muted }
    head.size(R.id.widget_then, timerSize)
    add(head)
    if (!expanded) return root
    if (showDivider) gap(gapUnit + extraGap, line = true)
    val schedule = if (large) null else view(R.layout.islam_widget_schedule)
    for (row in prayers) {
      val cell = view(if (large) R.layout.islam_widget_row else R.layout.islam_widget_cell)
      val name = row.optString("arabic")
      val time = row.optString("time")
      val current = row.optBoolean("isCurrent")
      val next = row.optBoolean("isNext")
      // Now: a filled ground. Next: brass and bold. The same on iOS and in the app's preview.
      cell.label(R.id.widget_cell_name, if (next) bold(name) else if (current) medium(name) else name) {
        if (next) it.brass else if (current) it.ink else it.muted
      }
      cell.label(R.id.widget_cell_time, if (next) bold(time) else time) { if (next) it.brass else it.ink }
      // One stop for TalkBack, in the order a person would say it.
      cell.setContentDescription(R.id.widget_cell_content, "$name, " + if (current) "pågår nu, började $time" else
        (if (next) "nästa bön, " else "") + if (time.length == 5) "klockan $time" else "ingen beräknad tid")
      cell.size(R.id.widget_cell_name, rowName)
      cell.size(R.id.widget_cell_time, rowTime)
      val horizontal = if (large) text.pixels(9f) else 0
      val vertical = text.pixels(cellPadding + airy)
      cell.setViewPadding(R.id.widget_cell_content, horizontal, vertical, horizontal, vertical)
      if (current) look.drawable(context, cell, R.id.widget_cell_fill,
        R.drawable.islam_widget_current_light, R.drawable.islam_widget_current_dark)
      if (schedule == null) add(cell) else schedule.addView(R.id.widget_schedule, cell)
    }
    if (schedule != null) add(schedule)
    fun footer(label: String, time: String) {
      gap(gapUnit + extraGap, line = true)
      val tomorrow = view(R.layout.islam_widget_large_footer)
      tomorrow.label(R.id.widget_tomorrow_label, label) { it.muted }
      tomorrow.label(R.id.widget_tomorrow, time) { it.brass }
      tomorrow.size(R.id.widget_tomorrow_label, footerLabel)
      tomorrow.size(R.id.widget_tomorrow, footerTime)
      add(tomorrow)
    }
    if (showSunrise) footer("Soluppgång", sunrise!!.optString("time"))
    if (showTomorrow) footer("Fajr i morgon", payload.optString("tomorrowFajr"))
    if (actions) {
      val bar = view(R.layout.islam_widget_actions)
      for ((id, action) in listOf(R.id.widget_qibla to "qibla", R.id.widget_calendar to "calendar")) {
        look.color(bar, id) { it.brass }
        bar.size(id, footerTime)
        link(bar, id, "shortcut", action)
      }
      add(bar)
    }
    return root
  }

  private fun bold(value: String) = SpannableString(value).apply { setSpan(StyleSpan(Typeface.BOLD), 0, length, 0) }
  private fun medium(value: String) = SpannableString(value).apply { setSpan(TypefaceSpan("sans-serif-medium"), 0, length, 0) }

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

    /** What the views occupy: they set includeFontPadding to false. */
    fun drawn(dp: Float): Float {
      paint.textSize = dp * metrics.density
      return (paint.fontMetrics.descent - paint.fontMetrics.ascent) / metrics.density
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

  /** Where the sun stands at one moment, and which of the six skies that is. */
  private class Moment(val solar: JSONObject, now: Long, skies: JSONArray) {
    private val start = solar.optLong("startMs")
    val duration = (solar.optLong("endMs") - start).coerceAtLeast(1)
    val progress = ((now - start).toDouble() / duration).coerceIn(0.0, 1.0)
    val altitude: Double
    val phase: Int
    private val sky: JSONObject

    init {
      val samples = solar.optJSONArray("altitudes")
      val count = samples?.length() ?: 0
      val cursor = progress * (count - 1).coerceAtLeast(0)
      val index = floor(cursor).toInt().coerceAtMost((count - 2).coerceAtLeast(0))
      val before = samples?.optDouble(index, 0.0) ?: 0.0
      val after = samples?.optDouble(index + 1, before) ?: before
      altitude = before + (after - before) * (cursor - index)
      val rising = after >= before
      phase = when {
        altitude < -12 -> 3
        altitude < -2 -> if (rising) 1 else 2
        altitude < 4 -> if (rising) 4 else 5
        else -> 0
      }
      sky = skies.getJSONObject(phase)
    }

    fun colors(dark: Boolean): JSONArray = sky.getJSONArray(if (dark) "dark" else "light")
  }

  /** @param horizon how far down the card the sun's horizon lies, or null to draw only the sky. */
  private fun sky(moment: Moment, dark: Boolean, width: Float, height: Float, horizon: Float?): Bitmap {
    val colors = moment.colors(dark)
    // Bound the memory cost even for a host supplying 16 different sizes.
    val scale = 216f / maxOf(width, height, 1f)
    val w = (width * scale).roundToInt().coerceAtLeast(1)
    val h = (height * scale).roundToInt().coerceAtLeast(1)
    val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    paint.shader = LinearGradient(0f, 0f, 0f, h.toFloat(), rgb(colors.getString(0)), rgb(colors.getString(1)), Shader.TileMode.CLAMP)
    canvas.drawPaint(paint)
    if (horizon != null) {
      val size = sunSize(w.toFloat(), h.toFloat())
      drawSun(canvas, paint, moment, colors, w * SUN_CENTER, h * horizon, size, size)
    }
    return bitmap
  }

  /** The small widget's sky, beside the name instead of behind the clock. */
  private fun horizon(moment: Moment, dark: Boolean): Bitmap {
    val colors = moment.colors(dark)
    val art = Bitmap.createBitmap(132, 78, Bitmap.Config.ARGB_8888)
    val scene = Canvas(art)
    scene.scale(3f, 3f)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    if (moment.phase == 3) {
      paint.color = rgb(colors.getString(2))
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
    drawSun(scene, paint, moment, colors, 22f, 16f, 17f, 22f)
    return art
  }

  private fun drawSun(canvas: Canvas, paint: Paint, moment: Moment, colors: JSONArray,
    center: Float, horizon: Float, size: Float, span: Float) {
    val altitude = moment.altitude
    // Advance the stored hour angle with elapsed real time, even on DST days.
    // Older snapshots lack the angle and keep the disc centered until refreshed.
    val elapsed = (moment.progress - moment.solar.optDouble("progress", moment.progress)) * moment.duration
    val angle = moment.solar.optDouble("hourAngle", 0.0) + elapsed / 240_000.0
    val x = center + size * .48f * sin(Math.toRadians(angle)).toFloat()
    val y = horizon - size * .55f * (altitude.toFloat() / 48f).coerceIn(-.65f, 1f)
    val disc = rgb(colors.getString(2))
    val glow = size * (if (moment.phase == 3) .48f else .76f)
    paint.shader = RadialGradient(x, y, glow, disc, disc and 0x00ffffff, Shader.TileMode.CLAMP)
    paint.alpha = 114
    canvas.drawCircle(x, y, glow, paint)
    paint.shader = null
    paint.color = disc
    canvas.drawCircle(x, y, size * (if (moment.phase == 3) .1f else .34f), paint)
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

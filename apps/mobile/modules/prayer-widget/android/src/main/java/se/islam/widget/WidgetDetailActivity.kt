package se.islam.widget

import android.app.Activity
import android.app.AlertDialog
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.os.Bundle

internal fun details(context: Context) =
  context.getSharedPreferences("prayer-widget-detail", Context.MODE_PRIVATE)

class WidgetDetailActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setResult(RESULT_CANCELED)
    val key = AppWidgetManager.EXTRA_APPWIDGET_ID
    val id = intent.getIntExtra(key, AppWidgetManager.INVALID_APPWIDGET_ID)
    if (id !in AppWidgetManager.getInstance(this).getAppWidgetIds(provider(this))) {
      finish()
      return
    }
    val prefs = details(this)
    val choices = arrayOf("automatic", "city", "hijri", "times")
    val selected = choices.indexOf(prefs.getString(id.toString(), "automatic"))
    AlertDialog.Builder(this).setTitle("Bönetider · Visa")
      .setSingleChoiceItems(arrayOf("Automatiskt", "Plats", "Hijri-datum", "Endast tider"), selected) { _, choice ->
        prefs.edit().putString(id.toString(), choices[choice]).apply()
        PrayerWidgetUpdates.refresh(applicationContext)
        setResult(RESULT_OK, Intent().putExtra(key, id))
        finish()
      }.setNegativeButton(android.R.string.cancel) { _, _ -> finish() }
      .setOnCancelListener { finish() }.show()
  }
}

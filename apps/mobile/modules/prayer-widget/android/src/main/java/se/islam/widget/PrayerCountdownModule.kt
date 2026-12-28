package se.islam.widget

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val TAG = "prayer-countdown"
private const val DISMISSED = "dismissed"

private fun countdowns(context: Context) = context.getSharedPreferences(TAG, Context.MODE_PRIVATE)

/** The reader swiped the countdown away. It has to stay away for that prayer, also when the app
 *  or its background worker starts anew, so the prayer is remembered on disk. */
class CountdownDismissedReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    countdowns(context).edit().putString(DISMISSED, intent.action).commit()
  }
}

/**
 * The quiet countdown to the next prayer. It uses the system's own template and clock, which
 * follow the phone's theme and text size and tick with the app dead. A layout of our own gets
 * its colours when it is posted, and cannot be read once the phone has gone dark.
 */
class PrayerCountdownModule : Module() {
  private val context: Context get() = requireNotNull(appContext.reactContext)
  private val notifications get() = context.getSystemService(NotificationManager::class.java)

  override fun definition() = ModuleDefinition {
    Name("PrayerCountdown")
    AsyncFunction("show") { prayer: String, channel: String, title: String, text: String?, atMs: Double, url: String ->
      val left = atMs.toLong() - System.currentTimeMillis()
      if (left <= 0 || countdowns(context).getString(DISMISSED, null) == prayer) {
        notifications.cancel(TAG, 0)
        return@AsyncFunction
      }
      // From the expo-notifications settings in app.json, as on the reminders.
      val style = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA).metaData
      val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      val open = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      // The prayer is the action, so each one has a token of its own.
      val dismiss = Intent(prayer).setClass(context, CountdownDismissedReceiver::class.java)
      notifications.notify(TAG, 0, Notification.Builder(context, channel)
        .setSmallIcon(style.getInt("expo.modules.notifications.default_notification_icon"))
        .setColor(context.getColor(style.getInt("expo.modules.notifications.default_notification_color")))
        .setContentTitle(title)
        .setContentText(text)
        .setWhen(atMs.toLong())
        .setShowWhen(true)
        .setUsesChronometer(true)
        .setChronometerCountDown(true)
        .setTimeoutAfter(left)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        // Alone in it: bundled with a reminder, Android hides the clock.
        .setGroup(TAG)
        .setContentIntent(PendingIntent.getActivity(context, 0, open, flags))
        .setDeleteIntent(PendingIntent.getBroadcast(context, 0, dismiss, flags))
        .build())
    }
    AsyncFunction("clear") { notifications.cancel(TAG, 0) }
  }
}

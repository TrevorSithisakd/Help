package planner.help.phone

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * Keeps the list of notifications that the planner worked out, and shows each one on time, also when the app is closed.
 * Only the next one has an alarm. When it goes off, it sets the one after. Times are local, so 8 am stays 8 am in another country.
 */
object Reminders {
  private fun saved(c: Context) = c.getSharedPreferences("reminders", Context.MODE_PRIVATE)
  private fun time(r: JSONObject, name: String) = LocalDateTime.parse(r.getString(name))
  private fun list(c: Context): List<JSONObject> {
    val all = JSONArray(saved(c).getString("list", "[]"))
    return (0 until all.length()).map { all.getJSONObject(it) }
  }

  @Synchronized fun set(c: Context, list: String) {
    // Anything due this very second is still in the old list.
    show(c)
    saved(c).edit().putString("list", list).commit()
    next(c)
  }

  /** Shows what has become due since last time. */
  @Synchronized fun show(c: Context) {
    val now = LocalDateTime.now()
    val last = saved(c).getString("last", null)?.let { LocalDateTime.parse(it) }
    if (last != null) list(c).filter { time(it, "at") > last && time(it, "at") <= now && time(it, "until") > now }.forEach { post(c, it) }
    saved(c).edit().putString("last", now.toString()).commit()
    next(c)
  }

  private fun next(c: Context) {
    val alarms = c.getSystemService(AlarmManager::class.java)
    val ring = PendingIntent.getBroadcast(c, 0, Intent(c, ReminderAlarm::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    alarms.cancel(ring)
    val last = LocalDateTime.parse(saved(c).getString("last", null) ?: LocalDateTime.now().toString().also { saved(c).edit().putString("last", it).commit() })
    val at = list(c).map { time(it, "at") }.filter { it > last }.minOrNull() ?: return
    val ms = at.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
    try {
      alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, ring)
    } catch (e: SecurityException) {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, ring)
    }
  }

  private fun post(c: Context, r: JSONObject) {
    val id = r.getString("id")
    val morning = id.startsWith("morning")
    val channel = if (morning) "morning" else "reminders"
    val manager = c.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(channel, if (morning) "Morning summary" else "Reminders", NotificationManager.IMPORTANCE_HIGH))
    val open = Intent(c, MainActivity::class.java).setAction("open $id").putExtra("go", r.getString("go")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val body = r.getString("body")
    manager.notify(id, 1, NotificationCompat.Builder(c, channel)
      .setSmallIcon(R.drawable.ic_reminder)
      .setContentTitle(r.getString("title"))
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
      .build())
  }
}

/** Woken by the alarm, and by Android after a restart, an app update or a clock change. */
class ReminderAlarm : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    if (i.action == Intent.ACTION_MY_PACKAGE_REPLACED) Updater.replaced(c)
    Reminders.show(c)
  }
}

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
import java.time.Instant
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

  /** How long Snooze waits, and how long after that it is still worth showing. src/remind.ts has the same. */
  private const val SNOOZE = 10L
  private const val FRESH = 60L

  /** What is being kept back. The planner asks for it, leaves out what was finished meanwhile, and puts the rest in its next list. */
  @Synchronized fun snoozed(c: Context) = JSONArray(list(c).filter { it.optBoolean("snoozed") }).toString()

  /** A button was pressed. Snooze is settled here. Done waits until the planner has it, which may be a while if it can't be opened now. */
  @Synchronized fun pressed(c: Context, done: Boolean, r: JSONObject) {
    val ref = r.getString("ref")
    c.getSystemService(NotificationManager::class.java).cancel(r.getString("id"), 1)
    // Only what comes back after Snooze replaces the last one. Done also drops the reminders that were still to come.
    val rest = list(c).filter { it.optString("ref") != ref || (!done && !it.optBoolean("snoozed")) }
    val now = LocalDateTime.now().withNano(0)
    val again = if (done) emptyList() else listOf(JSONObject(r.toString()).put("id", ref.replace('/', '@') + "@again").put("snoozed", true)
      .put("at", now.plusMinutes(SNOOZE).toString()).put("until", now.plusMinutes(SNOOZE + FRESH).toString()).put("body", r.getString("again")))
    saved(c).edit().apply {
      putString("list", JSONArray(rest + again).toString())
      if (done) putString("answers", JSONArray(saved(c).getString("answers", "[]")).put(JSONObject().put("ref", ref).put("at", Instant.now().toString())).toString())
    }.commit()
    next(c)
  }

  fun answers(c: Context): String = saved(c).getString("answers", "[]")!!
  /** The planner has saved the first few. */
  @Synchronized fun answered(c: Context, n: Int) {
    val all = JSONArray(answers(c))
    saved(c).edit().putString("answers", JSONArray((n until all.length()).map { all.get(it) }).toString()).commit()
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
    fun button(name: String, done: Boolean) = NotificationCompat.Action(0, name, PendingIntent.getBroadcast(c, 0,
      Intent(c, ReminderButton::class.java).setAction("${if (done) "done" else "snooze"} $id").putExtra("reminder", r.toString()), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
    manager.notify(id, 1, NotificationCompat.Builder(c, channel)
      .setSmallIcon(R.drawable.ic_reminder)
      .setContentTitle(r.getString("title"))
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .apply { if (r.has("ref")) { if (r.optBoolean("task")) addAction(button("Done", true)); addAction(button("Snooze 10 min", false)) } }
      .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
      .build())
  }
}

/** Done and Snooze on a notification. Neither opens the app. */
class ReminderButton : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    val done = i.action?.startsWith("done ") == true
    Reminders.pressed(c, done, JSONObject(i.getStringExtra("reminder") ?: return))
    if (!done) return
    val app = MainActivity.open
    if (app != null) app.tell("phone-answer") else Background.soon(c)
  }
}

/** Woken by the alarm, and by Android after a restart, an app update or a clock change. */
class ReminderAlarm : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    if (i.action == Intent.ACTION_MY_PACKAGE_REPLACED) Updater.replaced(c)
    Reminders.show(c)
  }
}

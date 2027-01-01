package planner.help.phone

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import java.io.File

/**
 * Replaces the app with a newer copy that src-tauri/src/update.rs downloaded and checked. Android refuses a copy signed with another key.
 * From Android 12 an app may replace itself without a question. Before that, and on some phones, Android asks first.
 */
object Updater {
  private fun saved(c: Context) = c.getSharedPreferences("updater", Context.MODE_PRIVATE)
  /** The new copy, while the person is in Android's settings allowing Help to install it. */
  private var waiting: File? = null

  fun install(c: Context, file: File) {
    if (!c.packageManager.canRequestPackageInstalls()) {
      waiting = file
      c.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${c.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      return
    }
    waiting = null
    val installer = c.packageManager.packageInstaller
    val how = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(c.packageName)
      setSize(file.length())
      if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
    val id = installer.createSession(how)
    installer.openSession(id).use { s ->
      s.openWrite("help", 0, file.length()).use { out ->
        file.inputStream().use { it.copyTo(out) }
        s.fsync(out)
      }
      saved(c).edit().putBoolean("installing", true).commit()
      // Android fills in its answer, so this one has to be changeable. It only ever reaches the receiver below.
      val changeable = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
      s.commit(PendingIntent.getBroadcast(c, id, Intent(c, InstallAnswer::class.java), PendingIntent.FLAG_UPDATE_CURRENT or changeable).intentSender)
    }
  }

  /** Back from Android's settings. Returns true when the install was still waiting but wasn't allowed. */
  fun back(c: Context): Boolean {
    val file = waiting ?: return false
    waiting = null
    if (!c.packageManager.canRequestPackageInstalls()) return true
    install(c, file)
    return false
  }

  fun failed(c: Context) = saved(c).edit().putBoolean("installing", false).commit()

  /** Android closes an app while replacing it and doesn't open it again, so a notification offers to. */
  fun replaced(c: Context) {
    if (!saved(c).getBoolean("installing", false)) return
    saved(c).edit().putBoolean("installing", false).commit()
    val manager = c.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel("updates", "Updates", NotificationManager.IMPORTANCE_HIGH))
    val open = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    manager.notify("updated", 1, NotificationCompat.Builder(c, "updates")
      .setSmallIcon(R.drawable.ic_reminder)
      .setContentTitle("Help is updated")
      .setContentText("Tap to open it again.")
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
      .build())
  }
}

/** What Android says about the install. When it wants the person to agree, its question is shown. */
class InstallAnswer : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
      PackageInstaller.STATUS_SUCCESS -> {}
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        @Suppress("DEPRECATION") val ask = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
        if (ask != null) c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      else -> {
        Updater.failed(c)
        val stopped = i.getIntExtra(PackageInstaller.EXTRA_STATUS, 0) == PackageInstaller.STATUS_FAILURE_ABORTED
        MainActivity.open?.tell(if (stopped) "phone-update-stopped" else "phone-update-failed")
      }
    }
  }
}

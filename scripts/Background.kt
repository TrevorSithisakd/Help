package planner.help.phone

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/**
 * Looks for changes from other devices while Help is closed, so that reminders on this phone are right. Runs src/background.ts without a screen.
 * Only one side may write the planner at a time: once the app starts to open, nothing here reaches the planner any more.
 */
class Background : JobService() {
  private external fun call(file: String, command: String, args: String): String
  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor()
  private var web: WebView? = null
  private var job: JobParameters? = null
  private var over = false

  override fun onStartJob(p: JobParameters): Boolean {
    // Still in memory, so its own page looks for changes.
    val app = MainActivity.open
    if (appStarted && app == null) return false
    job = p
    now = this
    main.postDelayed({ finish() }, 90_000)
    if (app != null) {
      app.tell("phone-check")
      return true
    }
    return runCatching {
      Vault.open(this)
      val file = File(dataDir, "planner.db").path
      web = WebView(this).also { w ->
        w.settings.javaScriptEnabled = true
        w.settings.blockNetworkLoads = true
        w.addJavascriptInterface(object {
          @JavascriptInterface fun call(id: Int, command: String, args: String) = work {
            // Only saves and reads hold the gate. The network can be slow, and the app must never wait for it to open.
            val a = if (command.startsWith("db_")) synchronized(gate) { if (appStarted) "-the app is open" else call(file, command, args) } else call(file, command, args)
            main.post { web?.evaluateJavascript("answer($id, ${a.startsWith("+")}, ${JSONObject.quote(a.drop(1))})", null) }
          }
          @JavascriptInterface fun answers() = Reminders.answers(applicationContext)
          @JavascriptInterface fun answered(n: Int) = Reminders.answered(applicationContext, n)
          @JavascriptInterface fun snoozed() = Reminders.snoozed(applicationContext)
          @JavascriptInterface fun done(list: String) {
            synchronized(gate) { if (!appStarted && list.isNotEmpty()) Reminders.set(applicationContext, list) }
            main.post { finish() }
          }
        }, "Native")
        val page = assets.open("background.html").bufferedReader().readText()
        w.loadDataWithBaseURL("https://background.help.invalid/", page, "text/html", "utf-8", null)
      }
      true
    }.getOrElse { android.util.Log.w("help", "background check", it); finish(); false }
  }

  override fun onStopJob(p: JobParameters): Boolean {
    job = null
    finish()
    return false
  }

  private fun work(what: () -> Unit) { runCatching { worker.execute(what) } }

  private fun finish() {
    if (over) return
    over = true
    main.removeCallbacksAndMessages(null)
    web?.destroy()
    web = null
    if (now === this) now = null
    work { runCatching { call("", "close", "{}") } }
    worker.shutdown()
    job?.let { jobFinished(it, false) }
    job = null
  }

  companion object {
    private val gate = Any()
    @Volatile private var appStarted = false
    @Volatile private var now: Background? = null

    /** Called before the app opens its planner. Waits for a save that is under way, then keeps the background out for good. */
    fun appOpens() = synchronized(gate) { appStarted = true }

    /** The app's page has finished looking. */
    fun checked() { now?.let { b -> b.main.post { b.finish() } } }

    fun set(c: Context, on: Boolean) {
      val jobs = c.getSystemService(JobScheduler::class.java)
      if (!on) return jobs.cancel(JOB)
      if (jobs.getPendingJob(JOB) != null) return
      jobs.schedule(JobInfo.Builder(JOB, ComponentName(c, Background::class.java))
        .setPeriodic(15 * 60_000L)
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setPersisted(true)
        .build())
    }
    /** Done was pressed on a notification while the app is closed. The planner hears of it now rather than at the next look, also without a network. */
    fun soon(c: Context) {
      c.getSystemService(JobScheduler::class.java).schedule(JobInfo.Builder(SOON, ComponentName(c, Background::class.java))
        .apply { if (Build.VERSION.SDK_INT >= 31) setExpedited(true) else setOverrideDeadline(1000) }
        .build())
    }
    private const val JOB = 7
    private const val SOON = 8
  }
}

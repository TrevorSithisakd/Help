package planner.help.phone

import android.content.Intent
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.NotificationManagerCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File

/** The screen fills the whole phone. This tells the page how much the status bar, the bottom bar and the keyboard cover. */
class MainActivity : TauriActivity() {
  @Volatile private var top = 0
  @Volatile private var bottom = 0
  /** The page of the notification that was pressed, until the screen has asked for it. */
  @Volatile private var page = ""
  private var web: WebView? = null
  companion object { @Volatile var open: MainActivity? = null }

  /** What is being saved while the person picks a place for it. */
  private var saving = ""
  private val place = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { to ->
    val how = if (to == null) "cancelled" else runCatching { contentResolver.openOutputStream(to, "wt")!!.use { it.write(saving.toByteArray()) } }.fold({ "ok" }, { "failed" })
    saving = ""
    web?.evaluateJavascript("dispatchEvent(new CustomEvent('phone-saved', { detail: '$how' }))", null)
  }

  /** Many phones ignore messages sent to the whole network unless an app asks for them. The PC finds the phone that way. */
  private val ears by lazy {
    (applicationContext.getSystemService(WIFI_SERVICE) as WifiManager).createMulticastLock("help").apply { setReferenceCounted(false) }
  }

  override fun onResume() {
    super.onResume()
    runCatching { ears.acquire() }
    tell("phone-notify")
    if (runCatching { Updater.back(this) }.getOrDefault(true)) tell("phone-update-stopped")
  }

  override fun onPause() {
    runCatching { ears.release() }
    super.onPause()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    Background.appOpens()
    Vault.open(this)
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    open = this
    if (savedInstanceState == null) page = intent?.getStringExtra("go") ?: ""
  }

  override fun onDestroy() {
    if (open === this) open = null
    super.onDestroy()
  }

  fun tell(event: String) = runOnUiThread { web?.evaluateJavascript("dispatchEvent(new Event('$event'))", null) }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    intent.getStringExtra("go")?.let { page = it; tell("phone-open") }
  }

  override fun onRequestPermissionsResult(code: Int, names: Array<out String>, results: IntArray) {
    super.onRequestPermissionsResult(code, names, results)
    tell("phone-notify")
  }

  /** Android shows its own question twice at most. After that, only its settings page can turn notifications on. */
  private fun askToNotify() {
    val name = "android.permission.POST_NOTIFICATIONS"
    val saved = getSharedPreferences("reminders", MODE_PRIVATE)
    if (Build.VERSION.SDK_INT >= 33 && (!saved.getBoolean("asked", false) || shouldShowRequestPermissionRationale(name))) {
      saved.edit().putBoolean("asked", true).apply()
      requestPermissions(arrayOf(name), 7)
    } else startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    web = webView
    webView.addJavascriptInterface(object {
      @JavascriptInterface fun top() = top
      @JavascriptInterface fun bottom() = bottom
      @JavascriptInterface fun remind(list: String) = Reminders.set(applicationContext, list)
      @JavascriptInterface fun answers() = Reminders.answers(applicationContext)
      @JavascriptInterface fun answered(n: Int) = Reminders.answered(applicationContext, n)
      @JavascriptInterface fun snoozed() = Reminders.snoozed(applicationContext)
      @JavascriptInterface fun canNotify() = NotificationManagerCompat.from(applicationContext).areNotificationsEnabled()
      @JavascriptInterface fun askNotify() = runOnUiThread { askToNotify() }
      @JavascriptInterface fun install(path: String) = runOnUiThread {
        if (runCatching { Updater.install(this@MainActivity, File(path)) }.isFailure) tell("phone-update-failed")
      }
      @JavascriptInterface fun newKey() = Vault.again(applicationContext)
      @JavascriptInterface fun check(on: Boolean) = Background.set(applicationContext, on)
      @JavascriptInterface fun checked() = Background.checked()
      @JavascriptInterface fun save(name: String, text: String) = runOnUiThread { saving = text; place.launch(name) }
      @JavascriptInterface fun opened(): String = page.also { page = "" }
      /** Dark text on a light page, and the other way round, also when the app's theme differs from the phone's. */
      @JavascriptInterface fun light(on: Boolean) = runOnUiThread {
        WindowCompat.getInsetsController(window, window.decorView).apply { isAppearanceLightStatusBars = on; isAppearanceLightNavigationBars = on }
      }
    }, "Phone")
    ViewCompat.setOnApplyWindowInsetsListener(webView) { v, all ->
      val bars = all.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val keys = all.getInsets(WindowInsetsCompat.Type.ime()).bottom
      val px = resources.displayMetrics.density
      top = Math.round(bars.top / px)
      bottom = if (keys > 0) 0 else Math.round(bars.bottom / px)
      (v.layoutParams as? ViewGroup.MarginLayoutParams)?.let { if (it.bottomMargin != keys) { it.bottomMargin = keys; v.layoutParams = it } }
      webView.evaluateJavascript("dispatchEvent(new Event('phone-edges'))", null)
      WindowInsetsCompat.CONSUMED
    }
  }
}

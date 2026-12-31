package planner.help.phone

import android.net.wifi.WifiManager
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/** The screen fills the whole phone. This tells the page how much the status bar, the bottom bar and the keyboard cover. */
class MainActivity : TauriActivity() {
  @Volatile private var top = 0
  @Volatile private var bottom = 0

  /** Many phones ignore messages sent to the whole network unless an app asks for them. The PC finds the phone that way. */
  private val ears by lazy {
    (applicationContext.getSystemService(WIFI_SERVICE) as WifiManager).createMulticastLock("help").apply { setReferenceCounted(false) }
  }

  override fun onResume() {
    super.onResume()
    runCatching { ears.acquire() }
  }

  override fun onPause() {
    runCatching { ears.release() }
    super.onPause()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(object {
      @JavascriptInterface fun top() = top
      @JavascriptInterface fun bottom() = bottom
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

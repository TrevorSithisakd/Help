package planner.help.phone

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.app.StatusBarManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Ways to add a task without opening Help first. On Windows, src-tauri/src/anywhere.rs does this. */
object AddFrom {
  /** "outside" means that the app before comes back afterwards. */
  fun intent(c: Context): Intent = Intent(c, MainActivity::class.java).setAction("add").putExtra("go", "#/add").putExtra("outside", true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

  /** Pressing and holding the app's icon offers it too. */
  fun onIcon(c: Context) {
    if (Build.VERSION.SDK_INT < 25) return
    runCatching {
      c.getSystemService(ShortcutManager::class.java).dynamicShortcuts = listOf(ShortcutInfo.Builder(c, "add").setShortLabel("Add a Task").setIcon(Icon.createWithResource(c, R.drawable.ic_add)).setIntent(intent(c)).build())
    }
  }

  /** Android asks the person itself. Older phones have only their own way to add one: editing Quick Settings. */
  val canAsk get() = Build.VERSION.SDK_INT >= 33
  fun ask(c: Context) {
    if (!canAsk) return
    c.getSystemService(StatusBarManager::class.java).requestAddTileService(ComponentName(c, AddTile::class.java), "Add a Task", Icon.createWithResource(c, R.drawable.ic_add), c.mainExecutor) {}
  }
}

/** The button in Quick Settings. A locked phone asks to be unlocked first, because the planner is private. */
class AddTile : TileService() {
  override fun onStartListening() {
    qsTile?.apply { state = Tile.STATE_INACTIVE; updateTile() }
  }

  override fun onClick() {
    if (isLocked) unlockAndRun { open() } else open()
  }

  @SuppressLint("StartActivityAndCollapseDeprecated")
  @Suppress("DEPRECATION")
  private fun open() {
    val add = AddFrom.intent(this)
    if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 1, add, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
    else startActivityAndCollapse(add)
  }
}

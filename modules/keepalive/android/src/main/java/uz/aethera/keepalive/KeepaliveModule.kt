package uz.aethera.keepalive

import android.content.Intent
import android.os.Build
import android.util.Log
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS side: src/data/keepalive.ts. Start/stop the foreground service that keeps the live feed alive. */
class KeepaliveModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Keepalive")

    Function("start") { title: String, text: String, fresh: Boolean ->
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(context, KeepaliveService::class.java)
        .putExtra(KeepaliveService.EXTRA_TITLE, title)
        .putExtra(KeepaliveService.EXTRA_TEXT, text)
        .putExtra(KeepaliveService.EXTRA_FRESH, fresh)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
        true
      } catch (e: Exception) {
        // Android 12+ refuses a start from the background (ForegroundServiceStartNotAllowedException): the next
        // return to the app starts it.
        Log.w(KeepaliveService.TAG, "start refused", e)
        false
      }
    }

    Function("stop") {
      val context = appContext.reactContext ?: return@Function false
      context.stopService(Intent(context, KeepaliveService::class.java))
    }
  }
}

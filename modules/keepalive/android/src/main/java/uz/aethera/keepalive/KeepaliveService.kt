package uz.aethera.keepalive

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.util.Log
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * React Native pauses JS timers when the app leaves the screen, unless a headless JS task is active. This foreground
 * service runs one task that never ends on its own (`keepaliveTask` in src/data/keepalive.ts), so the live feed keeps
 * polling the kassa and ringing with the phone in a pocket. The base class holds a partial wake lock while it runs.
 * The JS side ends the task and stops the service on sign-out.
 */
class KeepaliveService : HeadlessJsTaskService() {
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "Aethera POS"
    val text = intent?.getStringExtra(EXTRA_TEXT) ?: ""
    try {
      startInForeground(title, text)
    } catch (e: Exception) {
      Log.w(TAG, "startForeground refused", e)
      stopSelf()
      return START_NOT_STICKY
    }
    // A start while running only refreshes the notification: one task at a time — unless the JS side holds none
    // (a new JS runtime after an OTA reload: the old runtime's task does not keep the new runtime's timers alive).
    if (!taskStarted || intent?.getBooleanExtra(EXTRA_FRESH, false) == true) {
      taskStarted = true
      super.onStartCommand(intent, flags, startId)
    }
    Log.i(TAG, "running")
    // Killed by the system: no restart, a service without the app's JS would only show a notification.
    return START_NOT_STICKY
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
    HeadlessJsTaskConfig(TASK, Arguments.createMap(), 0, true)

  override fun onDestroy() {
    taskStarted = false
    Log.i(TAG, "stopped")
    super.onDestroy()
  }

  private fun startInForeground(title: String, text: String) {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL, "Ilova ishlayapti / Приложение работает", NotificationManager.IMPORTANCE_LOW)
      channel.setShowBadge(false)
      manager.createNotificationChannel(channel)
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName).takeIf { it != 0 } ?: applicationInfo.icon
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    val notification = builder
      .setSmallIcon(icon)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(Notification.BigTextStyle().bigText(text))
      .setOngoing(true)
      .setShowWhen(false)
      .setCategory(Notification.CATEGORY_SERVICE)
      .setContentIntent(open)
      .build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  companion object {
    const val TAG = "Keepalive"
    const val TASK = "AetheraKeepalive"
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_FRESH = "fresh"
    private const val CHANNEL = "keepalive"
    private const val NOTIFICATION_ID = 7071
    @Volatile private var taskStarted = false
  }
}

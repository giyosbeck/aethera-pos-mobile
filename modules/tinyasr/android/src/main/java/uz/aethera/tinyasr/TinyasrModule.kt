package uz.aethera.tinyasr

import android.Manifest
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.SystemClock
import android.util.Log
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

private const val TAG = "Tinyasr"
private const val RATE = 16_000
/** 100 ms of audio per push. */
private const val CHUNK = RATE / 10

/**
 * tinyasr (on-device speech recognition, GPL-3.0-or-later: source in modules/tinyasr/vendor/tinyasr) as an Expo
 * module — the Android side of the iOS module in tg-stt-sinov, with the same events. One live session at a time,
 * fed by the microphone (16 kHz mono float). Every tinyasr call runs on `engine`; results reach JavaScript as raw
 * tinyasr event JSON plus timing. Timings go to logcat (tag Tinyasr); audio and text never do.
 *
 * Testing without speaking: a 16 kHz mono 16-bit WAV at <external files dir>/tinyasr-feed.wav (put there with adb)
 * is played into the session in real time instead of the microphone, then silence, like a quiet room. Debuggable
 * builds only: a released app listens to the microphone and nothing else.
 */
class TinyasrModule : Module() {
  private val engine: ExecutorService = Executors.newSingleThreadExecutor { task -> Thread(task, "tinyasr-engine") }

  // Engine thread only.
  private var models = 0L
  private var threads = 1
  private var session = 0L
  private var startedAt = 0L
  private var audioSeconds = 0.0
  private var computeSeconds = 0.0
  private var heardWords = false

  private val control = Any()
  @Volatile private var source: AudioSource? = null

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Tinyasr")

    Events("onEvents")

    Function("isAvailable") { TinyasrNative.available }

    AsyncFunction("loadModel") {
      onEngine { loadModel() }
    }

    // start / stop one after the other (async functions may run at once): a sheet closed while the mic was still
    // starting must not leave it on.
    AsyncFunction("start") { langs: String, lowCpu: Boolean ->
      synchronized(control) {
        stopSource()
        onEngine {
          loadModel()
          openSession(langs, lowCpu)
        }
        try {
          source = startSource().also { it.start() }
        } catch (error: Throwable) {
          onEngine { closeSession() }
          throw error
        }
      }
    }

    AsyncFunction("stop") {
      synchronized(control) {
        stopSource()
        onEngine { finishSession() }
      }
    }

    OnDestroy {
      stopSource()
      engine.execute {
        closeSession()
        if (models != 0L) TinyasrNative.free(models)
        models = 0L
      }
      engine.shutdown()
    }
  }

  private fun <T> onEngine(block: () -> T): T =
    try {
      engine.submit(Callable(block)).get()
    } catch (error: ExecutionException) {
      throw error.cause ?: error
    }

  // MARK: models and sessions (engine thread)

  private fun loadModel(): Map<String, Any> {
    if (!TinyasrNative.available) throw TinyasrException("ERR_TINYASR_MISSING", "The speech engine is not in this APK")
    if (models != 0L) return mapOf("ms" to 0, "threads" to threads, "langs" to langs())
    val t0 = SystemClock.elapsedRealtime()
    val handle = try {
      TinyasrNative.load(context.assets, "tinyasr/uz.tzf", "tinyasr/silero_vad.onnx")
    } catch (error: IllegalStateException) {
      throw TinyasrException("ERR_TINYASR_LOAD", error.message ?: "The speech model did not load")
    }
    // The fastest cluster only (tinyasr.h: mixing big and little cores is slower); unknown → two threads, unpinned.
    val big = TinyasrNative.pinBigCores()
    threads = if (big > 0) big.coerceAtMost(4) else 2
    TinyasrNative.setThreads(handle, threads)
    models = handle
    val ms = SystemClock.elapsedRealtime() - t0
    Log.i(TAG, "model loaded in $ms ms, $threads threads (big cores: $big)")
    return mapOf("ms" to ms, "threads" to threads, "langs" to langs())
  }

  private fun langs(): List<String> =
    TinyasrNative.langs(models)?.toString(Charsets.UTF_8)?.split(',')?.filter { it.isNotEmpty() } ?: emptyList()

  private fun openSession(langs: String, lowCpu: Boolean) {
    closeSession()
    session = TinyasrNative.sessionNew(models, langs, 0, lowCpu)
    if (session == 0L) throw TinyasrException("ERR_TINYASR_SESSION", "The speech session did not open")
    startedAt = SystemClock.elapsedRealtime()
    audioSeconds = 0.0
    computeSeconds = 0.0
    heardWords = false
  }

  private fun closeSession() {
    if (session != 0L) TinyasrNative.sessionFree(session)
    session = 0L
  }

  private fun push(chunk: FloatArray) {
    if (session == 0L) return
    val t0 = System.nanoTime()
    val events = TinyasrNative.sessionPush(session, chunk, chunk.size)?.toString(Charsets.UTF_8)
    computeSeconds += (System.nanoTime() - t0) / 1e9
    audioSeconds += chunk.size.toDouble() / RATE
    if (events == null || events == "[]") return
    if (!heardWords && events.contains("\"text\"")) {
      heardWords = true
      val wall = (SystemClock.elapsedRealtime() - startedAt) / 1000.0
      Log.i(TAG, "first words: %.2f s of audio, %.2f s after start".format(audioSeconds, wall))
    }
    sendEvent("onEvents", payload(events, false))
  }

  /** Ends the open session: its last words and the timing. Empty when none is open. */
  private fun finishSession(): Map<String, Any> {
    if (session == 0L) return payload("[]", true)
    val t0 = SystemClock.elapsedRealtime()
    val events = TinyasrNative.sessionFinish(session)?.toString(Charsets.UTF_8) ?: "[]"
    val finishMs = SystemClock.elapsedRealtime() - t0
    computeSeconds += finishMs / 1000.0
    closeSession()
    Log.i(TAG, "finish %d ms; %.1f s of audio, %.1f s of compute".format(finishMs, audioSeconds, computeSeconds))
    return payload(events, true) + ("finishMs" to finishMs)
  }

  private fun payload(json: String, final: Boolean): Map<String, Any> =
    mapOf("json" to json, "final" to final, "audio" to audioSeconds, "compute" to computeSeconds)

  // MARK: audio sources (their own threads; every chunk goes to the engine in order)

  private abstract inner class AudioSource(name: String) : Thread(name) {
    @Volatile var running = true

    fun deliver(chunk: FloatArray) {
      try {
        engine.execute { push(chunk) }
      } catch (_: RejectedExecutionException) {
        running = false // the module is gone (app closing)
      }
    }

    open fun halt() {
      running = false
      join(1_000)
    }
  }

  private fun startSource(): AudioSource {
    val debuggable = context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    val feed = if (debuggable) context.getExternalFilesDir(null)?.let { File(it, "tinyasr-feed.wav") } else null
    if (feed != null && feed.isFile) {
      Log.i(TAG, "test feed: ${feed.length()} bytes from tinyasr-feed.wav instead of the microphone")
      return FileFeed(readWav(feed))
    }
    if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      throw TinyasrException("ERR_TINYASR_PERMISSION", "No microphone permission")
    }
    val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT)
    val record = try {
      AudioRecord(
        MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT,
        maxOf(min, CHUNK * 4 * 4),
      )
    } catch (error: Exception) {
      throw TinyasrException("ERR_TINYASR_MIC", "Microphone is not available")
    }
    if (record.state != AudioRecord.STATE_INITIALIZED) {
      record.release()
      throw TinyasrException("ERR_TINYASR_MIC", "Microphone is not available")
    }
    return Microphone(record)
  }

  private fun stopSource() {
    source?.halt()
    source = null
  }

  private inner class Microphone(private val record: AudioRecord) : AudioSource("tinyasr-mic") {
    override fun run() {
      val buffer = FloatArray(CHUNK)
      try {
        record.startRecording()
        while (running) {
          val n = record.read(buffer, 0, CHUNK, AudioRecord.READ_BLOCKING)
          if (n < 0) break
          if (n > 0) deliver(buffer.copyOf(n))
        }
      } catch (error: Exception) {
        Log.w(TAG, "microphone stopped: ${error.javaClass.simpleName}")
      } finally {
        runCatching { record.stop() }
        record.release()
      }
    }
  }

  /** Plays a recording in real time, 100 ms at a time, then silence until stopped. */
  private inner class FileFeed(private val pcm: FloatArray) : AudioSource("tinyasr-feed") {
    override fun run() {
      val t0 = SystemClock.elapsedRealtime()
      var sent = 0
      while (running) {
        val from = sent * CHUNK
        deliver(if (from < pcm.size) pcm.copyOfRange(from, minOf(from + CHUNK, pcm.size)) else FloatArray(CHUNK))
        sent += 1
        val wait = t0 + sent * 100L - SystemClock.elapsedRealtime()
        if (wait > 0) {
          try {
            sleep(wait)
          } catch (_: InterruptedException) {
            break
          }
        }
      }
    }
  }

  /** 16 kHz mono 16-bit PCM WAV → float samples. */
  private fun readWav(file: File): FloatArray {
    val bytes = ByteBuffer.wrap(file.readBytes()).order(ByteOrder.LITTLE_ENDIAN)
    var at = 12
    var format: Pair<Int, Int>? = null
    while (at + 8 <= bytes.limit()) {
      val id = String(ByteArray(4) { bytes.get(at + it) }, Charsets.US_ASCII)
      val size = bytes.getInt(at + 4)
      if (id == "fmt ") format = bytes.getShort(at + 10).toInt() to bytes.getInt(at + 12)
      if (id == "data") {
        if (format != (1 to RATE)) throw TinyasrException("ERR_TINYASR_FEED", "tinyasr-feed.wav is not 16 kHz mono")
        val n = minOf(size, bytes.limit() - at - 8) / 2
        return FloatArray(n) { bytes.getShort(at + 8 + it * 2) / 32768f }
      }
      at += 8 + size + (size and 1)
    }
    throw TinyasrException("ERR_TINYASR_FEED", "tinyasr-feed.wav has no audio")
  }
}

internal class TinyasrException(code: String, message: String) : CodedException(code, message, null)

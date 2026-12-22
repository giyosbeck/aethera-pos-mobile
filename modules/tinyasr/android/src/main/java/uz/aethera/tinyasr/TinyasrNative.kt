package uz.aethera.tinyasr

import android.content.res.AssetManager

/**
 * The tinyasr C API through src/main/jni/tinyasr_jni.c (libtinyasr_jni.so, built by scripts/build-tinyasr-android.sh).
 * Handles are native pointers; 0 = none. Every call for one model / session from one thread (the module's engine).
 */
internal object TinyasrNative {
  /** False when the library is missing for this CPU or fails to load: the app then hides the mic (typing works). */
  val available: Boolean = try {
    System.loadLibrary("tinyasr_jni")
    true
  } catch (_: Throwable) {
    false
  }

  /** Throws IllegalStateException (asset missing, model rejected). */
  @JvmStatic external fun load(assets: AssetManager, asr: String, vad: String): Long
  @JvmStatic external fun free(models: Long)
  /** The model's language codes, comma-separated, UTF-8. */
  @JvmStatic external fun langs(models: Long): ByteArray?
  /** Pins the calling thread to the fastest cores; returns how many (0: unknown). */
  @JvmStatic external fun pinBigCores(): Int
  @JvmStatic external fun setThreads(models: Long, threads: Int)
  @JvmStatic external fun sessionNew(models: Long, langs: String, beam: Int, lowCpu: Boolean): Long
  /** tinyasr event JSON, UTF-8. */
  @JvmStatic external fun sessionPush(session: Long, pcm: FloatArray, count: Int): ByteArray?
  @JvmStatic external fun sessionFinish(session: Long): ByteArray?
  @JvmStatic external fun sessionFree(session: Long)
}

// JNI bridge: uz.aethera.tinyasr.TinyasrNative → the tinyasr C API (vendor/tinyasr/include/tinyasr.h).
// Built with the NDK by scripts/build-tinyasr-android.sh into jniLibs/<abi>/libtinyasr_jni.so, with tinyasr linked in
// statically. tinyasr is GPL-3.0-or-later: its source is in modules/tinyasr/vendor/tinyasr.
// Every call for one model / session must come from one thread (TinyasrModule's engine thread).
#define _GNU_SOURCE
#include <android/asset_manager.h>
#include <android/asset_manager_jni.h>
#include <jni.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "tinyasr.h"

static void throw_error(JNIEnv *env, const char *message) {
  jclass cls = (*env)->FindClass(env, "java/lang/IllegalStateException");
  if (cls != NULL) (*env)->ThrowNew(env, cls, message);
}

// UTF-8 bytes, decoded in Kotlin: NewStringUTF wants Java's modified UTF-8, which differs for 4-byte characters.
static jbyteArray bytes_of(JNIEnv *env, const char *text) {
  if (text == NULL) return NULL;
  jsize n = (jsize)strlen(text);
  jbyteArray out = (*env)->NewByteArray(env, n);
  if (out != NULL) (*env)->SetByteArrayRegion(env, out, 0, n, (const jbyte *)text);
  return out;
}

// The model file from the APK's assets, as one buffer (decompressed if the APK stores it compressed). NULL: missing.
static AAsset *open_asset(AAssetManager *assets, JNIEnv *env, jstring path, const void **data, size_t *len) {
  const char *name = (*env)->GetStringUTFChars(env, path, NULL);
  AAsset *asset = AAssetManager_open(assets, name, AASSET_MODE_BUFFER);
  (*env)->ReleaseStringUTFChars(env, path, name);
  if (asset == NULL) return NULL;
  *data = AAsset_getBuffer(asset);
  *len = (size_t)AAsset_getLength(asset);
  if (*data == NULL) {
    AAsset_close(asset);
    return NULL;
  }
  return asset;
}

JNIEXPORT jlong JNICALL Java_uz_aethera_tinyasr_TinyasrNative_load(JNIEnv *env, jclass cls, jobject manager, jstring asr_path,
                                                                    jstring vad_path) {
  (void)cls;
  AAssetManager *assets = AAssetManager_fromJava(env, manager);
  const void *asr = NULL, *vad = NULL;
  size_t asr_len = 0, vad_len = 0;
  AAsset *asr_asset = open_asset(assets, env, asr_path, &asr, &asr_len);
  AAsset *vad_asset = asr_asset != NULL ? open_asset(assets, env, vad_path, &vad, &vad_len) : NULL;
  if (asr_asset == NULL || vad_asset == NULL) {
    if (asr_asset != NULL) AAsset_close(asr_asset);
    throw_error(env, "model asset missing");
    return 0;
  }
  char err[256] = {0};
  tinyasr_models *models = tinyasr_load(asr, asr_len, vad, vad_len, err, sizeof err);
  AAsset_close(asr_asset);
  AAsset_close(vad_asset);
  if (models == NULL) {
    throw_error(env, err[0] != 0 ? err : "tinyasr_load failed");
    return 0;
  }
  return (jlong)(intptr_t)models;
}

JNIEXPORT void JNICALL Java_uz_aethera_tinyasr_TinyasrNative_free(JNIEnv *env, jclass cls, jlong models) {
  (void)env, (void)cls;
  tinyasr_free((tinyasr_models *)(intptr_t)models);
}

JNIEXPORT jbyteArray JNICALL Java_uz_aethera_tinyasr_TinyasrNative_langs(JNIEnv *env, jclass cls, jlong handle) {
  (void)cls;
  const tinyasr_models *models = (const tinyasr_models *)(intptr_t)handle;
  char out[512] = {0};
  size_t used = 0;
  for (uint32_t i = 0; i < tinyasr_lang_count(models); i++) {
    const char *code = tinyasr_lang(models, i);
    int n = snprintf(out + used, sizeof out - used, "%s%s", i > 0 ? "," : "", code != NULL ? code : "");
    if (n < 0 || (size_t)n >= sizeof out - used) break;
    used += (size_t)n;
  }
  return bytes_of(env, out);
}

// Pins the calling thread to the fastest cores (cpu_capacity within 90% of the largest), as tinyasr.h advises for
// Android, and returns how many there are (0: unknown, nothing pinned). Call on the engine thread before setThreads.
JNIEXPORT jint JNICALL Java_uz_aethera_tinyasr_TinyasrNative_pinBigCores(JNIEnv *env, jclass cls) {
  (void)env, (void)cls;
  int cap[CPU_SETSIZE];
  int n = 0, max = 0, big = 0;
  for (; n < CPU_SETSIZE; n++) {
    char path[64];
    snprintf(path, sizeof path, "/sys/devices/system/cpu/cpu%d/cpu_capacity", n);
    FILE *f = fopen(path, "r");
    if (f == NULL) break;
    if (fscanf(f, "%d", &cap[n]) != 1) cap[n] = 0;
    fclose(f);
    if (cap[n] > max) max = cap[n];
  }
  cpu_set_t set;
  CPU_ZERO(&set);
  for (int i = 0; i < n; i++) {
    if (max > 0 && cap[i] * 10 >= max * 9) {
      CPU_SET(i, &set);
      big++;
    }
  }
  if (big > 0) sched_setaffinity(0, sizeof set, &set);
  return big;
}

JNIEXPORT void JNICALL Java_uz_aethera_tinyasr_TinyasrNative_setThreads(JNIEnv *env, jclass cls, jlong models, jint threads) {
  (void)env, (void)cls;
  tinyasr_set_threads((tinyasr_models *)(intptr_t)models, threads > 0 ? (uint32_t)threads : 1);
}

JNIEXPORT jlong JNICALL Java_uz_aethera_tinyasr_TinyasrNative_sessionNew(JNIEnv *env, jclass cls, jlong models, jstring langs,
                                                                          jint beam, jboolean low_cpu) {
  (void)cls;
  const char *codes = (*env)->GetStringUTFChars(env, langs, NULL);
  tinyasr_session *session =
      tinyasr_session_new((const tinyasr_models *)(intptr_t)models, codes, NULL, NULL, (uint32_t)beam, low_cpu ? 1 : 0);
  (*env)->ReleaseStringUTFChars(env, langs, codes);
  return (jlong)(intptr_t)session;
}

JNIEXPORT jbyteArray JNICALL Java_uz_aethera_tinyasr_TinyasrNative_sessionPush(JNIEnv *env, jclass cls, jlong session,
                                                                                jfloatArray pcm, jint count) {
  (void)cls;
  jfloat *samples = (*env)->GetFloatArrayElements(env, pcm, NULL);
  if (samples == NULL) return NULL;
  const char *events = tinyasr_session_push((tinyasr_session *)(intptr_t)session, samples, (size_t)count);
  (*env)->ReleaseFloatArrayElements(env, pcm, samples, JNI_ABORT);
  return bytes_of(env, events);
}

JNIEXPORT jbyteArray JNICALL Java_uz_aethera_tinyasr_TinyasrNative_sessionFinish(JNIEnv *env, jclass cls, jlong session) {
  (void)cls;
  return bytes_of(env, tinyasr_session_finish((tinyasr_session *)(intptr_t)session));
}

JNIEXPORT void JNICALL Java_uz_aethera_tinyasr_TinyasrNative_sessionFree(JNIEnv *env, jclass cls, jlong session) {
  (void)env, (void)cls;
  tinyasr_session_free((tinyasr_session *)(intptr_t)session);
}

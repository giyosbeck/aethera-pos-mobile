import AVFoundation
@_implementationOnly import CTinyASR
import ExpoModulesCore

private let rate = 16_000.0
#if targetEnvironment(simulator)
  /// 100 ms of audio per push.
  private let chunk = 1_600
#endif

/// tinyasr (on-device speech recognition, GPL-3.0-or-later: source in modules/tinyasr/vendor/tinyasr) as an Expo module:
/// the iPhone side of the Android module, with the same functions, events and error codes. One live session at a time,
/// fed by the microphone (16 kHz mono float). Every tinyasr call runs on `queue`; results reach JavaScript as raw
/// tinyasr event JSON plus timing. Audio and text are never stored or logged.
///
/// Testing without speaking, in the simulator only (a real iPhone has no such path): a 16 kHz mono WAV at
/// <Documents>/tinyasr-feed.wav is played into the session in real time instead of the microphone, then silence, like a
/// quiet room.
public class TinyasrModule: Module {
  private let queue = DispatchQueue(label: "uz.aethera.tinyasr", qos: .userInitiated)
  /// start / stop one after the other (async functions may run at once): a sheet closed while the mic was still
  /// starting must not leave it on.
  private let control = NSLock()

  // `queue` only.
  private var models: OpaquePointer?
  private var threads: UInt32 = 1
  private var session: OpaquePointer?
  private var audioSeconds = 0.0
  private var computeSeconds = 0.0

  // Under `control` only.
  private var microphone: AVAudioEngine?
  private var feeder: DispatchSourceTimer?
  private var sessionBefore: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?

  public func definition() -> ModuleDefinition {
    Name("Tinyasr")

    Events("onEvents")

    Function("isAvailable") { () -> Bool in
      Self.asset("uz", "tzf") != nil && Self.asset("silero_vad", "onnx") != nil
    }

    AsyncFunction("loadModel") { () -> [String: Any] in
      try self.queue.sync { try self.loadModel() }
    }

    AsyncFunction("start") { (langs: String, lowCpu: Bool) in
      try self.control.withLock {
        self.stopSource()
        try self.queue.sync {
          _ = try self.loadModel()
          try self.openSession(langs, lowCpu)
        }
        do {
          try self.startSource()
        } catch {
          self.stopSource()
          self.queue.sync { self.closeSession() }
          throw error
        }
      }
    }

    AsyncFunction("stop") { () -> [String: Any] in
      self.control.withLock {
        self.stopSource()
        return self.queue.sync { self.finishSession() }
      }
    }

    OnDestroy {
      self.control.withLock {
        self.stopSource()
        self.queue.sync {
          self.closeSession()
          if let models = self.models { tinyasr_free(models) }
          self.models = nil
        }
      }
    }
  }

  // MARK: - Model and session (queue only)

  private func loadModel() throws -> [String: Any] {
    if let models {
      return ["ms": 0, "threads": Int(threads), "langs": Self.langs(models)]
    }
    guard let asrURL = Self.asset("uz", "tzf"), let vadURL = Self.asset("silero_vad", "onnx") else {
      throw Self.failure("ERR_TINYASR_MISSING", "The speech engine is not in this build")
    }
    let start = CFAbsoluteTimeGetCurrent()
    let asr = try Data(contentsOf: asrURL, options: .mappedIfSafe)
    let vad = try Data(contentsOf: vadURL, options: .mappedIfSafe)
    var reason = [CChar](repeating: 0, count: 256)
    let reasonCount = reason.count
    let loaded = asr.withUnsafeBytes { a in
      vad.withUnsafeBytes { v in
        tinyasr_load(
          a.bindMemory(to: UInt8.self).baseAddress, a.count, v.bindMemory(to: UInt8.self).baseAddress, v.count,
          &reason, reasonCount)
      }
    }
    guard let loaded else {
      throw Self.failure("ERR_TINYASR_LOAD", String(cString: reason))
    }
    // The performance cores only (tinyasr.h: mixing fast and slow cores is slower).
    threads = min(Self.performanceCores(), 4)
    tinyasr_set_threads(loaded, threads)
    models = loaded
    return ["ms": Int((CFAbsoluteTimeGetCurrent() - start) * 1000), "threads": Int(threads), "langs": Self.langs(loaded)]
  }

  private static func langs(_ models: OpaquePointer) -> [String] {
    (0..<tinyasr_lang_count(models)).compactMap { tinyasr_lang(models, $0).map { String(cString: $0) } }
  }

  private func openSession(_ langs: String, _ lowCpu: Bool) throws {
    closeSession()
    session = tinyasr_session_new(models, langs, nil, nil, 0, lowCpu ? 1 : 0)
    guard session != nil else {
      throw Self.failure("ERR_TINYASR_SESSION", "The speech session did not open")
    }
    audioSeconds = 0
    computeSeconds = 0
  }

  private func closeSession() {
    if let session { tinyasr_session_free(session) }
    session = nil
  }

  private func push(_ samples: [Float]) {
    guard let session else { return }
    let start = CFAbsoluteTimeGetCurrent()
    let events = samples.withUnsafeBufferPointer { tinyasr_session_push(session, $0.baseAddress, $0.count) }
    computeSeconds += CFAbsoluteTimeGetCurrent() - start
    audioSeconds += Double(samples.count) / rate
    guard let events else { return }
    let json = String(cString: events)
    if json != "[]" { sendEvent("onEvents", payload(json, final: false)) }
  }

  /// Ends the open session: its last words and the timing. Empty when none is open.
  private func finishSession() -> [String: Any] {
    guard let session else { return payload("[]", final: true) }
    let start = CFAbsoluteTimeGetCurrent()
    let json = tinyasr_session_finish(session).map { String(cString: $0) } ?? "[]"
    let seconds = CFAbsoluteTimeGetCurrent() - start
    computeSeconds += seconds
    closeSession()
    return payload(json, final: true).merging(["finishMs": Int(seconds * 1000)]) { $1 }
  }

  private func payload(_ json: String, final: Bool) -> [String: Any] {
    ["json": json, "final": final, "audio": audioSeconds, "compute": computeSeconds]
  }

  // MARK: - Audio sources (under `control`; every chunk goes to the engine in order)

  private func startSource() throws {
    #if targetEnvironment(simulator)
      if let feed = Self.feedURL(), FileManager.default.fileExists(atPath: feed.path) {
        return startFeed(try Self.readFeed(feed))
      }
    #endif
    try startMicrophone()
  }

  private func stopSource() {
    feeder?.cancel()
    feeder = nil
    if let microphone {
      microphone.inputNode.removeTap(onBus: 0)
      microphone.stop()
    }
    microphone = nil
    // The «ready» sound plays through the same audio session: give it back as it was.
    if let (category, mode, options) = sessionBefore {
      let audio = AVAudioSession.sharedInstance()
      try? audio.setActive(false, options: .notifyOthersOnDeactivation)
      try? audio.setCategory(category, mode: mode, options: options)
    }
    sessionBefore = nil
  }

  private func startMicrophone() throws {
    let audio = AVAudioSession.sharedInstance()
    guard Self.microphoneGranted() else {
      throw Self.failure("ERR_TINYASR_PERMISSION", "No microphone permission")
    }
    sessionBefore = (audio.category, audio.mode, audio.categoryOptions)
    do {
      try audio.setCategory(.record, mode: .measurement)
      try audio.setActive(true)
    } catch {
      throw Self.failure("ERR_TINYASR_MIC", "Microphone is not available")
    }
    let engine = AVAudioEngine()
    let input = engine.inputNode
    let from = input.outputFormat(forBus: 0)
    guard from.sampleRate > 0, from.channelCount > 0,
      let to = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false),
      let converter = AVAudioConverter(from: from, to: to)
    else {
      throw Self.failure("ERR_TINYASR_MIC", "Microphone is not available")
    }
    input.installTap(onBus: 0, bufferSize: 4_096, format: from) { [weak self] buffer, _ in
      guard let self, let samples = Self.convert(buffer, with: converter, to: to) else { return }
      self.queue.async { self.push(samples) }
    }
    microphone = engine
    engine.prepare()
    do {
      try engine.start()
    } catch {
      throw Self.failure("ERR_TINYASR_MIC", "Microphone is not available")
    }
  }

  private static func microphoneGranted() -> Bool {
    if #available(iOS 17.0, *) {
      return AVAudioApplication.shared.recordPermission == .granted
    }
    return AVAudioSession.sharedInstance().recordPermission == .granted
  }

  private static func convert(_ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter, to format: AVAudioFormat) -> [Float]? {
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate) + 64
    guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }
    var fed = false
    var failed: NSError?
    converter.convert(to: out, error: &failed) { _, status in
      status.pointee = fed ? .noDataNow : .haveData
      defer { fed = true }
      return fed ? nil : buffer
    }
    guard failed == nil, let channel = out.floatChannelData, out.frameLength > 0 else { return nil }
    return Array(UnsafeBufferPointer(start: channel[0], count: Int(out.frameLength)))
  }

  #if targetEnvironment(simulator)
  /// Plays a recording in real time, 100 ms at a time, then silence until stopped.
  private func startFeed(_ pcm: [Float]) {
    var sent = 0
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now(), repeating: .milliseconds(100))
    timer.setEventHandler { [weak self] in
      let from = sent * chunk
      self?.push(from < pcm.count ? Array(pcm[from..<min(from + chunk, pcm.count)]) : [Float](repeating: 0, count: chunk))
      sent += 1
    }
    feeder = timer
    timer.resume()
  }

  private static func feedURL() -> URL? {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first?.appendingPathComponent("tinyasr-feed.wav")
  }

  private static func readFeed(_ url: URL) throws -> [Float] {
    let file = try AVAudioFile(forReading: url, commonFormat: .pcmFormatFloat32, interleaved: false)
    guard file.processingFormat.sampleRate == rate, file.processingFormat.channelCount == 1,
      let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length))
    else {
      throw failure("ERR_TINYASR_FEED", "tinyasr-feed.wav is not 16 kHz mono")
    }
    try file.read(into: buffer)
    guard let channel = buffer.floatChannelData else { return [] }
    return Array(UnsafeBufferPointer(start: channel[0], count: Int(buffer.frameLength)))
  }
  #endif

  // MARK: - Helpers

  private static let assets: Bundle? = [Bundle.main, Bundle(for: TinyasrModule.self)]
    .compactMap { $0.url(forResource: "TinyasrAssets", withExtension: "bundle") }
    .compactMap { Bundle(url: $0) }
    .first

  private static func asset(_ name: String, _ ext: String) -> URL? {
    assets?.url(forResource: name, withExtension: ext)
  }

  private static func performanceCores() -> UInt32 {
    var cores: Int32 = 0
    var size = MemoryLayout<Int32>.size
    let found = sysctlbyname("hw.perflevel0.physicalcpu", &cores, &size, nil, 0) == 0 && cores > 0
    return found ? UInt32(cores) : 2
  }

  /// The codes the Android module throws: JavaScript tells «no permission» from the rest by them.
  private static func failure(_ code: String, _ message: String) -> Exception {
    Exception(name: "TinyasrException", description: message, code: code)
  }
}

Pod::Spec.new do |s|
  s.name           = 'Tinyasr'
  s.version        = '1.0.0'
  s.summary        = 'tinyasr (on-device speech recognition) for the voice order'
  s.description    = 'Live microphone speech recognition with the Uzbek tinyasr model. The iPhone side of modules/tinyasr.'
  s.author         = 'Aethera'
  s.license        = 'GPL-3.0-or-later'
  s.homepage       = 'https://github.com/dkaraush/tinyasr'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_INCLUDE_PATHS' => '$(inherited) "$(PODS_TARGET_SRCROOT)/CTinyASR"',
  }

  s.source_files = '*.swift'
  s.preserve_paths = 'CTinyASR/**'
  # Both are built / copied by scripts/build-tinyasr-ios.sh (gitignored).
  s.vendored_frameworks = 'TinyASR.xcframework'
  s.resource_bundles = { 'TinyasrAssets' => ['models/uz.tzf', 'models/silero_vad.onnx'] }
end

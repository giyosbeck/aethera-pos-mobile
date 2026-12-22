# Aethera POS — waiter and kitchen app

The phone and tablet app of Aethera POS, a point of sale for restaurants in Uzbekistan. Waiters take orders (by touch or by
voice, in Uzbek), the kitchen sees them at once, and the manager follows the day. Expo / React Native, Android and iPhone.

The app talks to the restaurant's own Aethera POS server over the local network. The server is a separate program and is not
part of this repository. To look around without one, open the app and tap **«Demo rejimda koʻrish»** (PIN `1111` is a waiter).

## Voice orders

Speech is recognised on the phone by [tinyasr](https://github.com/dkaraush/tinyasr): no audio leaves the device and no
internet is needed. Its source is in `modules/tinyasr/vendor/tinyasr`; the native bridges are in `modules/tinyasr/android`
(Kotlin, C) and `modules/tinyasr/ios` (Swift).

## Build

Node 24+, a JDK 17 and the Android SDK / NDK 27 for Android, Xcode for iPhone, and Rust 1.99 for the speech engine.

```bash
npm ci
./scripts/fetch-tinyasr-models.sh        # the Uzbek model and Silero VAD, from the tinyasr repository
export MODELS="$PWD/.tinyasr-models"
```

Android:

```bash
./scripts/build-tinyasr-android.sh
npx expo prebuild --platform android
(cd android && ./gradlew assembleDebug)
```

iPhone:

```bash
./scripts/build-tinyasr-ios.sh
npx expo prebuild --platform ios
npx expo run:ios
```

Checks: `npm run lint && npm run typecheck && npm test`.

Push notifications need your own Firebase / Expo project; the app builds and runs without them. Restaurant names in comments
and test data are made up, and plain pictures stand in for the demo's dish photos.

## Licence

Copyright (C) 2026 Aethera. This app is free software under the [GNU General Public License v3.0 or later](LICENSE), like the
tinyasr library and models it contains. Silero VAD is MIT. «Aethera» and its logo are not covered by the licence.

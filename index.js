// Entry point. NativeWind's interop layer touches React Native's deprecated ImageBackground while loading, which
// shows a dev-only warning toast; silence it before anything loads, then start Expo Router.
const { LogBox } = require('react-native');

LogBox.ignoreLogs(['ImageBackground is deprecated']);

require('expo-router/entry');

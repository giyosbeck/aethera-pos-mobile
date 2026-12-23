import { Image } from 'react-native';

/** Tier 1: the app's own icon, as on the phone's home screen. Decorative: the text beside it says what it is. */
export function AppIcon() {
  return <Image source={require('../../../assets/brand/icon.png')} accessible={false} className="h-app-icon w-app-icon rounded-xl" />;
}

import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { base64url, isDeviceId } from './remote';

const KEY = 'aethera-pos.remote-device.v1';

/**
 * This phone's remote device id (contract: 32 random bytes, base64url, made once): the cloud trusts it after one
 * Telegram code, so the next sign-in skips the code. Kept under its own key, outside the session, so signing out or
 * «Kassadan uzish» never forgets it; a reinstall makes a new one (a code again). Not the Android ID.
 */
export async function remoteDeviceId(): Promise<string> {
  const stored = await SecureStore.getItemAsync(KEY).catch(() => null);
  if (isDeviceId(stored)) return stored;
  const id = base64url(Crypto.getRandomBytes(32));
  await SecureStore.setItemAsync(KEY, id);
  return id;
}

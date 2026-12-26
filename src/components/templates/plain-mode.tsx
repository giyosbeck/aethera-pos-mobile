import { useEffect } from 'react';

import { isRemote } from '@/data/endpoint';
import { useSession } from '@/data/session';
import { useFeaturesOff } from '@/data/version';
import { isPlain, useSetPlain } from '@/theme/plain';

/**
 * Plain mode follows the kassa this phone is signed in to (`features_off`). While it has not answered the phone keeps
 * what it knew: the words must not change because the Wi-Fi is down.
 */
function PlainFromKassa() {
  const off = useFeaturesOff();
  const setPlain = useSetPlain();
  const plain = off === undefined ? undefined : isPlain(off);
  useEffect(() => {
    if (plain !== undefined) setPlain(plain);
  }, [plain, setPlain]);
  return null;
}

/**
 * The cloud home spans many restaurants, so it always speaks the usual words. A menu tablet asks nothing: its token opens
 * only the menu (403 `device_kind` for the rest), and an unanswered question is asked again every ten seconds.
 */
export function PlainMode() {
  const { saved } = useSession();
  const setPlain = useSetPlain();
  const cloudHome = saved.remote !== null && !isRemote(saved);
  useEffect(() => {
    if (cloudHome) setPlain(false);
  }, [cloudHome, setPlain]);
  if (saved.menu) return null;
  return saved.deviceToken !== null || isRemote(saved) ? <PlainFromKassa /> : null;
}

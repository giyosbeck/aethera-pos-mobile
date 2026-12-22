import * as Application from 'expo-application';
import * as Device from 'expo-device';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { createApi, type Api } from './api';
import { authActionOf } from './auth-errors';
import { baseUrlOf, type ServerAddress } from './connect-link';
import type { DeviceKind, PinResponse, Staff } from './contract';
import { DEMO_PAIRING_CODE } from './demo/engine';
import { createDemoTransport } from './demo/transport';
import { endpointOf } from './endpoint';
import { createHttpTransport, createLanTransport, type Transport } from './http';
import { cloudTransport, createRemoteApi, REMOTE_TIMEOUT_MS, restaurantTransport, type LoginOutcome, type RemoteRestaurant, type RemoteSession, type RemoteUser } from './remote';
import { remoteDeviceId } from './remote-device';
import { dropPush } from './push';
import { EMPTY, homeFirst, isExpired, loadSaved, modeForRole, storeSaved, type Mode, type Saved } from './session-store';

type Session = {
  loaded: boolean;
  saved: Saved;
  api: Api;
  /** Pair this phone/tablet with a kassa (QR code or typed IP + code); `menu`: as a menu device (kassa 0.1.17). */
  pair: (server: ServerAddress, code: string, menu: boolean) => Promise<void>;
  /** Start the in-app demo restaurant (no server needed); `menu`: its menu device. */
  startDemo: (menu: boolean) => Promise<void>;
  login: (pin: string) => Promise<void>;
  /** Phone + PIN on a kassa found on the Wi-Fi (no pairing code): pairs and signs in with one call. */
  phoneLogin: (server: ServerAddress, phone: string, pin: string) => Promise<void>;
  /** Telegram code login (kassa 0.1.5): the verified code answers exactly like a PIN. */
  loginWithCode: (staffId: string, code: string) => Promise<void>;
  /** The person changed their own PIN: it is no longer the one an admin gave (no more reminders). */
  pinChanged: () => Promise<void>;
  logout: () => Promise<void>;
  /** Forget the kassa entirely (back to the sign-in screen); the last kassa's address stays for the next search. */
  forgetServer: () => Promise<void>;
  /** null: back to the home hub (manager, director, cashier). */
  setMode: (mode: Mode | null) => Promise<void>;
  setKitchenStations: (stations: string[] | null) => Promise<void>;
  /**
   * The kassa's newer word on the signed-in person (`GET /v1/session`): name and `cloud_role`. Another person's answer
   * (a sign-in happened meanwhile) or the same values change nothing.
   */
  refreshStaff: (staff: Staff) => Promise<void>;
  /**
   * 401/403 handling for every request: an unknown device re-pairs, an expired staff token re-enters the PIN, a
   * restricted session (403 `pin_change_required`) opens the mandatory PIN change.
   */
  handleAuthError: (error: unknown) => void;
  /**
   * Remote sign-in through pos-cloud (super admin / biznes egasi). A trusted phone is signed in at once (`session`); a
   * new one gets `otp` (a code went to the person's Telegram) → `remoteOtp`. Errors are the cloud's, for the screen.
   */
  remoteLogin: (phone: string, pin: string) => Promise<LoginOutcome>;
  remoteOtp: (challenge: string, code: string) => Promise<void>;
  /** Open one restaurant of the remote session (asks its kassa who the person is there); also switches restaurants. */
  pickRestaurant: (restaurant: RemoteRestaurant) => Promise<void>;
  /**
   * The picker's live list (`online` dots), read only: it never writes the session, so a late answer cannot undo a pick.
   */
  remoteMe: () => Promise<{ user: RemoteUser; restaurants: RemoteRestaurant[] }>;
  /** Super admin / biznes egasi on the restaurant Wi-Fi: «Restoranni ochish» from their home (the kassa view). */
  openKassa: () => Promise<void>;
  /** Back to the super admin's / biznes egasi's home from the kassa view (remotely: the restaurant is closed). */
  goHome: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

export const deviceKind = (): Exclude<DeviceKind, 'menu'> => (Device.deviceType === Device.DeviceType.TABLET ? 'tablet' : 'phone');

const deviceName = () => `${deviceKind() === 'tablet' ? 'Planshet' : 'Telefon'} ${Device.modelName ?? 'Android'}`;

/** What this device pairs as: staff (phone / tablet, then a PIN) or a menu device (no login). */
const pairAs = (menu: boolean): { kind: DeviceKind; name: string } =>
  menu ? { kind: 'menu', name: `Menyu ${Device.modelName ?? 'Android'}` } : { kind: deviceKind(), name: deviceName() };

/** Same phone, same app signing key → same id across re-pairing and reinstall (Android 8+): the kassa's handle on it. */
const installId = (): string | undefined => (Platform.OS === 'android' ? Application.getAndroidId() : undefined);

function transportOf(saved: Saved): Transport {
  const endpoint = endpointOf(saved);
  if (endpoint.kind === 'demo') return createDemoTransport();
  if (endpoint.kind === 'remote') return createHttpTransport(endpoint.base, REMOTE_TIMEOUT_MS, endpoint.headers);
  return createLanTransport(endpoint.kind === 'lan' ? endpoint.base : 'http://0.0.0.0');
}

const signedOut = (saved: Saved): Saved => ({ ...saved, staffToken: null, expiresAt: null, staff: null, mode: null, opened: false });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Saved>(EMPTY);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    loadSaved().then(async (value) => {
      // The demo restaurant lives in memory: after a restart its old device token means nothing. Pair again quietly
      // and land on the PIN screen instead of sending the person back to the connect screen.
      if (value.demo) {
        const bare = createApi(transportOf(value), {});
        const as = pairAs(value.menu);
        const paired = await bare.pair(DEMO_PAIRING_CODE, as.name, as.kind).catch(() => null);
        setSaved({
          ...EMPTY,
          demo: true,
          menu: value.menu,
          restaurant: value.restaurant,
          deviceToken: paired?.device_token ?? null,
          lastServer: value.lastServer,
        });
      } else if (value.remote) setSaved(isExpired(value.remote.expiresAt) ? { ...EMPTY, lastServer: value.lastServer } : homeFirst(value));
      else setSaved(isExpired(value.expiresAt) ? signedOut(value) : homeFirst(value));
      setLoaded(true);
    });
  }, []);

  // The newest session, for an answer that lands after sign-out or a new sign-in (a late restaurant pick).
  const latest = useRef(saved);
  useEffect(() => {
    latest.current = saved;
  }, [saved]);

  const update = useCallback(async (next: Saved) => {
    latest.current = next;
    setSaved(next);
    await storeSaved(next);
  }, []);

  const transport = useMemo(() => transportOf(saved), [saved]);
  const api = useMemo(
    () => createApi(transport, { device: saved.deviceToken, token: saved.staffToken }),
    [transport, saved.deviceToken, saved.staffToken],
  );

  const pairWith = useCallback(
    async (base: Saved, code: string, menu: boolean) => {
      const bare = createApi(transportOf(base), {});
      const health = await bare.health();
      const as = pairAs(menu);
      const paired = await bare.pair(code, as.name, as.kind, installId());
      await update({ ...base, menu, restaurant: health.restaurant, deviceToken: paired.device_token, lastServer: base.server ?? base.lastServer });
    },
    [update],
  );

  /** A remote session opened (login 200 or the Telegram code): the picker comes next. Nothing of a LAN session stays. */
  const startRemote = useCallback(
    (session: RemoteSession, deviceId: string) =>
      update({ ...EMPTY, lastServer: saved.lastServer ?? saved.server, remote: { ...session, deviceId, restaurantId: null } }),
    [saved.lastServer, saved.server, update],
  );

  /** Leaves the remote session on the phone only (the token is dead or the person signed out). */
  const endRemote = useCallback(() => update({ ...EMPTY, lastServer: saved.lastServer }), [saved.lastServer, update]);

  /** A PIN or a Telegram code accepted: keep the token and open the role's screen. */
  const signedIn = useCallback(
    (result: PinResponse) =>
      update({ ...saved, staffToken: result.token, expiresAt: result.expires_at, staff: result.staff, mode: modeForRole(result.staff.role) }),
    [saved, update],
  );

  const value = useMemo<Session>(
    () => ({
      loaded,
      saved,
      api,
      pair: (server, code, menu) => pairWith({ ...EMPTY, server, lastServer: saved.lastServer }, code, menu),
      startDemo: (menu) => pairWith({ ...EMPTY, demo: true, lastServer: saved.lastServer }, DEMO_PAIRING_CODE, menu),
      login: async (pin) => signedIn(await api.pin(pin)),
      phoneLogin: async (server, phone, pin) => {
        // A bare api: no X-Device (an old one → 403 `device_kind`), and its errors go to the sign-in screen only.
        const bare = createApi(createLanTransport(baseUrlOf(server)), {});
        const id = installId();
        const result = await bare.phoneLogin({ phone, pin, name: deviceName(), kind: deviceKind(), ...(id ? { install_id: id } : {}) });
        // One update: the device and the staff session together, exactly as pairing + PIN leave them.
        await update({
          ...EMPTY,
          server,
          lastServer: server,
          restaurant: result.restaurant,
          deviceToken: result.device_token,
          staffToken: result.token,
          expiresAt: result.expires_at,
          staff: result.staff,
          mode: modeForRole(result.staff.role),
        });
      },
      loginWithCode: async (staffId, code) => signedIn(await api.otpVerify(staffId, code)),
      pinChanged: () => update({ ...saved, staff: saved.staff ? { ...saved.staff, pin_initial: false, must_change_pin: false } : null }),
      logout: async () => {
        if (saved.remote) {
          await createRemoteApi(cloudTransport(saved.remote)).logout().catch(() => undefined);
          return endRemote();
        }
        await api.logout().catch(() => void dropPush());
        await update(signedOut(saved));
      },
      forgetServer: async () => {
        if (saved.remote) {
          await createRemoteApi(cloudTransport(saved.remote)).logout().catch(() => undefined);
          return endRemote();
        }
        // A menu device has no staff session (its token may not even call logout: 403 `device_kind`).
        if (saved.staffToken) await api.logout().catch(() => void dropPush());
        await update({ ...EMPTY, lastServer: saved.lastServer ?? saved.server });
      },
      setMode: (mode) => update({ ...saved, mode }),
      setKitchenStations: (kitchenStations) => update({ ...saved, kitchenStations }),
      refreshStaff: async (fresh) => {
        const own = saved.staff;
        if (!own || fresh.id !== own.id) return;
        const cloudRole = fresh.cloud_role ?? null;
        if (cloudRole === (own.cloud_role ?? null) && fresh.name === own.name) return;
        await update({ ...saved, staff: { ...own, name: fresh.name, cloud_role: cloudRole } });
      },
      handleAuthError: (error) => {
        const action = authActionOf(error, saved);
        if (action === 'remoteSignout') void endRemote();
        else if (action === 'repair') void update({ ...signedOut(saved), deviceToken: null, menu: false });
        else if (action === 'signout') void update(signedOut(saved));
        else if (action === 'pinRequired' && saved.staff) void update({ ...saved, staff: { ...saved.staff, must_change_pin: true } });
      },
      remoteLogin: async (phone, pin) => {
        const deviceId = await remoteDeviceId();
        const outcome = await createRemoteApi(cloudTransport(null)).login(phone, pin, { id: deviceId, name: deviceName() });
        if (outcome.kind === 'session') await startRemote(outcome.session, deviceId);
        return outcome;
      },
      remoteOtp: async (challenge, code) => {
        const deviceId = await remoteDeviceId();
        await startRemote(await createRemoteApi(cloudTransport(null)).otp(challenge, code, deviceId), deviceId);
      },
      pickRestaurant: async (restaurant) => {
        const remote = saved.remote;
        if (!remote) return;
        const staff = await createRemoteApi(restaurantTransport(remote, restaurant.id)).staff();
        const now = latest.current;
        if (!now.remote || now.remote.token !== remote.token) return;
        await update({
          ...now,
          remote: { ...now.remote, restaurantId: restaurant.id },
          restaurant: restaurant.name,
          staff,
          mode: modeForRole(staff.role),
          kitchenStations: null,
        });
      },
      remoteMe: () => (saved.remote ? createRemoteApi(cloudTransport(saved.remote)).me() : Promise.reject(new Error('not remote'))),
      openKassa: () => update({ ...saved, opened: true, mode: null }),
      goHome: () =>
        saved.remote
          ? update({ ...saved, remote: { ...saved.remote, restaurantId: null }, restaurant: null, staff: null, mode: null, kitchenStations: null })
          : update({ ...saved, opened: false, mode: null }),
    }),
    [loaded, saved, api, pairWith, update, signedIn, startRemote, endRemote],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession outside SessionProvider');
  return session;
}

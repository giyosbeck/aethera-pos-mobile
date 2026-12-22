import type { CameraAlert } from './contract';
import { captionOf, chipOf, detailOf, gifUrl, manifestUrl, notificationRoute, parseManifest, sameTable, seriesOf, signalRoute, videoOf } from './signal';

const CLIP = 'http://192.168.0.20:18080/klip/2026-12-19/202405-nvr1-ch05-Stol_05-5-oxirgi.gif?k=sig';
const S = seriesOf(CLIP)!;

describe('camera GIF series — read from the clip link the kassa gives managers', () => {
  it('finds the series list and each minute’s file, keeping the camera’s signature', () => {
    expect(manifestUrl(S)).toBe('http://192.168.0.20:18080/klip/2026-12-19/202405-nvr1-ch05-Stol_05-5.json?k=sig');
    expect(gifUrl(S, '202405-nvr1-ch05-Stol_05-5-0180.gif')).toBe('http://192.168.0.20:18080/klip/2026-12-19/202405-nvr1-ch05-Stol_05-5-0180.gif?k=sig');
  });

  it('refuses links that are not a GIF series (other pages, a login inside the link, no link)', () => {
    for (const bad of [
      // The camera's mp4 clips (kitchen after hours, storage door) are not a series: they keep opening in the phone's player.
      'http://192.168.0.20:18080/klip/2026-12-19/oshxona/214048-ch03.mp4?k=sig',
      'http://192.168.0.20:18080/api/report?day=2026-12-19',
      'http://user:pw@192.168.0.20:18080/klip/2026-12-19/a-oxirgi.gif',
      'http://192.168.0.20:18080/klip/2026-12-19/../x-oxirgi.gif',
      'file:///klip/2026-12-19/a-oxirgi.gif',
      '', null, undefined,
    ]) expect(seriesOf(bad)).toBeNull();
  });
});

const gif = (name: string, extra: object = {}) => ({ wait_s: 180, wait: '3:00', gif: name, gif_s: 15, covered_s: 175, from_s: 5, speed: '12x', ...extra });
const manifest = (gifs: object[], extra: object = {}) => ({ version: 1, table: 'Stol 05-5', seated_at: '2026-12-19T20:21:04+05:00', signal_at: 'x', status: 'open', gifs, ...extra });

describe('the camera’s mp4 clips (no in-app player in APK 1.0.3: they open in the phone’s player)', () => {
  it('opens a plain panel link to an mp4', () => {
    const mp4 = 'http://192.168.0.20:18080/klip/2026-12-19/214048-ch03.mp4?k=sig';
    expect(videoOf(mp4)).toBe(mp4);
    // the camera engine's own shape (kuzatuv.py: <HHMMSS>-<camera>-<kind>.mp4, names [A-Za-z0-9_-] only)
    const engine = 'http://192.168.1.20:18080/klip/2026-12-19/233512-ip117-ch01-kitchen_after_hours.mp4?k=0f3a9c';
    expect(videoOf(engine)).toBe(engine);
  });

  it('hands nothing else to the phone: other schemes, a login in the link, «..», other files', () => {
    for (const bad of [
      'intent://scan/#Intent;scheme=x;end',
      'tel:+998901234567',
      'http://u:p@192.168.0.20:18080/klip/2026-12-19/a.mp4',
      'http://192.168.0.20:18080/klip/../../etc/a.mp4',
      'http://192.168.0.20:18080/api/report.mp4',
      'http://192.168.0.20:18080/klip/2026-12-19/a-oxirgi.gif?k=s',
      null,
    ]) expect(videoOf(bad)).toBeNull();
  });
});

describe('the camera’s GIF list (manifest v1)', () => {
  it('keeps only this series’ GIFs: a name from elsewhere could open another table', () => {
    const m = parseManifest(manifest([gif('202405-nvr1-ch05-Stol_05-5-0180.gif'), gif('other-0180.gif'), gif('202405-nvr1-ch05-Stol_05-5-x.json')]), S);
    expect(m?.gifs.map((g) => g.gif)).toEqual(['202405-nvr1-ch05-Stol_05-5-0180.gif']);
  });

  it('another version or a strange status → no list (the page says there is no GIF instead of guessing)', () => {
    expect(parseManifest(manifest([], { version: 2 }), S)).toBeNull();
    expect(parseManifest(manifest([], { status: 'weird' }), S)).toBeNull();
    expect(parseManifest('<html>', S)).toBeNull();
  });

  it('names how «keldi» was proven; an evidence word this app does not know yet reads «the camera confirmed» (PM: no crash)', () => {
    expect(parseManifest(manifest([], { status: 'closed', closed_kind: 'served', dalil: 'buyurtma' }), S)?.dalil).toBe('buyurtma');
    expect(parseManifest(manifest([], { status: 'closed', closed_kind: 'served', dalil: 'stol usti' }), S)?.dalil).toBe('other');
    expect(parseManifest(manifest([], { status: 'closed', closed_kind: 'served', dalil: 42 }), S)?.dalil).toBeNull();
    expect(parseManifest(manifest([], { status: 'closed', closed_kind: 'served' }), S)?.dalil).toBeNull(); // older camera
  });

  it('says when the GIF starts before the guests sat down (owner 2026-12-19: 30 s earlier, same v1 shape)', () => {
    const early = parseManifest(manifest([gif('202405-nvr1-ch05-Stol_05-5-0180.gif', { from_s: -30, covered_s: 210, speed: '14x' })]), S)!;
    expect(captionOf(early.gifs[0]!)).toEqual({ range: '\u22120:30 \u2026 +3:00', covered: '3:30', seconds: 15, speed: '14×', earlyBy: '0:30' });
    expect(chipOf(early.gifs[0]!)).toBe('+3:00'); // the minute chip = where that GIF ends, after seating
    const late = parseManifest(manifest([gif('202405-nvr1-ch05-Stol_05-5-0180.gif')]), S)!;
    expect(captionOf(late.gifs[0]!).earlyBy).toBeNull();
    expect(captionOf(late.gifs[0]!).range).toBe('+0:05 \u2026 +3:00'); // starts after seating (the camera today: from_s 1)
    const older = parseManifest(manifest([gif('202405-nvr1-ch05-Stol_05-5-0180.gif', { from_s: undefined })]), S)!;
    expect(captionOf(older.gifs[0]!).range).toBeNull(); // no from_s: no range, no crash
  });
});

describe('the rest of the page', () => {
  const a = (id: string, table: string | null, kind = 'table_unattended') => {
    const at = `2026-12-19T1${id}:00:00Z`;
    return { id, table, kind, zone: null, at, received_at: at, level: 'warn', camera: null, title: id, text: '', clip_url: null, acked_by: null, acked_at: null } as CameraAlert;
  };

  it('lists the same table’s other signals of the day, newest first, not other tables or kinds — whatever order the kassa sends', () => {
    const list = [a('1', 'Stol 05-5'), a('2', 'Stol 06-1'), a('3', 'Stol 05-5', 'camera_offline'), a('4', 'Stol 05-5'), a('5', 'Stol 05-5')];
    expect(sameTable(list, list[3]!).map((x) => x.id)).toEqual(['5', '1']);
    expect(sameTable([...list].reverse(), list[3]!).map((x) => x.id)).toEqual(['5', '1']);
  });

  it('drops the camera’s «GIF isbot» note: the GIF is on the page', () => {
    expect(detailOf('20:24:04 · 3:00 dan beri ofitsiant kelmadi · GIF isbot (har daqiqada yangilanadi)')).toBe('20:24:04 · 3:00 dan beri ofitsiant kelmadi');
  });
});

describe('a tapped notification (owner 2026-12-19: every notification opens its evidence inside the app)', () => {
  it('opens the signal page with what the notification carried', () => {
    expect(signalRoute({ alertId: 'al-7', day: '2026-12-19', table: 'Stol 05-5' })).toEqual({
      pathname: '/signal',
      params: { id: 'al-7', day: '2026-12-19', table: 'Stol 05-5' },
    });
  });

  it('passes the time as UTC, so a «+05:00» offset cannot turn into a space in the route and lose the waiter’s «… oldin»', () => {
    expect(signalRoute({ alertId: 'a', table: 'Stol 06', at: '2026-12-19T21:35:12+05:00' })?.params.at).toBe('2026-12-19T16:35:12.000Z');
    expect(signalRoute({ alertId: 'a', at: 'not a time' })?.params.at).toBeUndefined();
  });

  it('opens an older tray notification too (it has only the alert id)', () => {
    expect(signalRoute({ alertId: 'al-7' })).toEqual({ pathname: '/signal', params: { id: 'al-7' } });
  });

  it('leaves ready / call / bron notifications alone: they just open the app, as before', () => {
    for (const data of [{ orderId: 'o-1' }, { callId: 'c-1' }, { reservationId: 'r-1' }, {}, null, undefined, 'x']) expect(signalRoute(data)).toBeNull();
  });
});

describe('notificationRoute — every notification opens its page (item 6)', () => {
  it('a seating opens the signal page worded as a seating, never as «ofitsiant kelmadi»', () => {
    const route = notificationRoute({ alertId: 'a-1', table: 'Stol 05-1', at: '2026-12-20T13:00:00Z', kind: 'table_seated' }, false);
    expect(route).toEqual({ pathname: '/signal', params: { id: 'a-1', table: 'Stol 05-1', at: '2026-12-20T13:00:00.000Z', kind: 'table_seated' } });
  });

  it('a ready dish opens the waiter’s order', () => {
    expect(notificationRoute({ orderId: 'o-9' }, false)).toEqual({ pathname: '/waiter/order/[id]', params: { id: 'o-9' } });
  });

  it('a guest call opens «Nazorat» for a manager (they close it there) and the tables for a waiter', () => {
    expect(notificationRoute({ callId: 'c-1' }, true)).toEqual({ pathname: '/control' });
    expect(notificationRoute({ callId: 'c-1' }, false)).toEqual({ pathname: '/waiter' });
  });

  it('a bron seating opens Bron on the waiter screens only (a manager hub has no waiter routes)', () => {
    expect(notificationRoute({ reservationId: 'r-1' }, false)).toEqual({ pathname: '/waiter/bron' });
    expect(notificationRoute({ reservationId: 'r-1' }, true)).toBeNull();
  });

  it('an old seating from the tray (table only) or junk just opens the app', () => {
    expect(notificationRoute({ table: 'Stol 05-1' }, false)).toBeNull();
    expect(notificationRoute({ orderId: '' }, false)).toBeNull();
    expect(notificationRoute(null, true)).toBeNull();
    expect(signalRoute({ alertId: 'a', kind: 'Bad Kind!' })?.params.kind).toBeUndefined();
  });
});

import type { HttpRequest } from './contract';
import type { Transport } from './http';
import { createAccountsApi, parseAccounts, parseBusinesses, parseInvite, parseNewAccount } from './remote-accounts';
import { allowedSegments } from './route';
import { firstPin, pinFromBytes, type StaffDraft } from './staff';

const BIZ = '7f1f2b1e-1c1a-4c55-9a51-2b0c8d1f0a11';
const ownerRow = {
  id: 'u-1', name: 'Biznes egasi A', role: 'owner', business_id: BIZ, restaurant_id: null, tg_id: null, tg_username: null,
  active: 1, business_name: 'Sinov', restaurant_name: null, phone: '998900000102', pin_initial: 1, from_kassa: 0,
};

describe('registration chain: the cloud accounts the super admin sees', () => {
  it('lists owners by name, Telegram and first-PIN state, and never keeps their phone', () => {
    const [a] = parseAccounts({ users: [ownerRow, { id: 'x', name: 'Super', role: 'superadmin' }] });
    expect(a).toEqual({ id: 'u-1', name: 'Biznes egasi A', role: 'owner', businessId: BIZ, restaurantName: null, fromKassa: false, telegram: false, active: true, pinInitial: true });
    expect(JSON.stringify(a)).not.toContain('998900000102');
    expect(parseAccounts({ users: [{ ...ownerRow, tg_id: 7002, pin_initial: 0 }] })[0]).toMatchObject({ telegram: true, pinInitial: false });
  });

  it('reads businesses with their restaurants and drops rows it cannot address', () => {
    const list = parseBusinesses({
      businesses: [
        { id: BIZ, name: 'Sinov', active: 1, restaurants: [{ id: 'r1', name: 'Filial 26', online: true }] },
        { id: '../x', name: 'Bad' },
      ],
    });
    expect(list).toEqual([{ id: BIZ, name: 'Sinov', active: true, restaurants: [{ id: 'r1', name: 'Filial 26', online: true }] }]);
  });

  it('shows the first PIN only as digits and shares only the bot’s own t.me invite', () => {
    const made = parseNewAccount({ user: ownerRow, invite_link: 'https://t.me/AetheraPosBot/app?startapp=inv_abc', initial_pin: '481920' });
    expect(made).toMatchObject({ initialPin: '481920', inviteLink: 'https://t.me/AetheraPosBot/app?startapp=inv_abc' });
    const odd = parseNewAccount({ user: ownerRow, invite_link: 'https://evil.example/x', initial_pin: '12ab' });
    expect(odd).toMatchObject({ initialPin: null, inviteLink: null });
    expect(parseInvite({ invite_link: 'tg://resolve?domain=x' })).toBeNull();
    expect(parseInvite({ invite_link: 'https://t.me/AetheraPosBot/app/../x' })).toBeNull();
    expect(parseInvite({ invite_link: 'https://t.me.evil.example/AetheraPosBot' })).toBeNull();
  });

  it('calls the cloud routes with JSON bodies (contract: every POST carries one)', async () => {
    const sent: HttpRequest[] = [];
    const transport: Transport = async (req) => {
      sent.push(req);
      if (req.path === '/users' && req.method === 'POST') return { status: 200, body: { user: ownerRow, invite_link: null, initial_pin: '481920' } };
      return { status: 200, body: { invite_link: 'https://t.me/AetheraPosBot/app?startapp=inv_1' } };
    };
    const api = createAccountsApi(transport);
    await api.addOwner(BIZ, '  Biznes egasi A ', '900000102');
    await api.invite('u-1');
    expect(sent.map((r) => [r.method, r.path, r.body])).toEqual([
      ['POST', '/users', { business_id: BIZ, name: 'Biznes egasi A', phone: '900000102' }],
      ['POST', '/users/u-1/invite', {}],
    ]);
  });

  it('lets the picker open «Biznes egalari» before a restaurant is picked', () => {
    expect(allowedSegments('restaurants')).toEqual(['restaurants', 'owners']);
    expect(allowedSegments('mode')).toContain('owners');
  });
});

describe('registration chain: first PIN of a new person on the kassa', () => {
  const draft = (patch: Partial<StaffDraft>): StaffDraft => ({ id: null, name: 'Ali', role: 'waiter', station: null, pin: '', active: true, phone: '', ...patch });
  const random = () => '481920';

  it('gives waiters and kitchen the last 4 digits of their phone', () => {
    for (const role of ['waiter', 'cook'] as const) {
      expect(firstPin(draft({ role, phone: '+998 90 123 45 67' }), random)).toEqual({ pin: '4567', from: 'phone' });
    }
  });

  it('gives a cashier, manager or director a random PIN to be shown once: never the phone digits (the cashier holds money)', () => {
    expect(firstPin(draft({ role: 'cashier', phone: '901234567' }), random)).toEqual({ pin: '481920', from: 'random' });
    expect(firstPin(draft({ role: 'manager', phone: '901234567' }), random)).toEqual({ pin: '481920', from: 'random' });
    expect(firstPin(draft({ role: 'admin' }), random)).toEqual({ pin: '481920', from: 'random' });
  });

  it('keeps a typed PIN, never invents one on edit, and cannot make one without a phone for a waiter', () => {
    expect(firstPin(draft({ pin: '2580' }), random)).toEqual({ pin: '2580', from: 'typed' });
    expect(firstPin(draft({ id: 's-1', role: 'manager' }), random)).toEqual({ pin: '', from: 'typed' });
    expect(firstPin(draft({ role: 'waiter', phone: '' }), random)).toBeNull();
  });

  it('turns random bytes into six digits, zero-padded', () => {
    expect(pinFromBytes(new Uint8Array([0, 0, 0, 7]))).toBe('000007');
    expect(pinFromBytes(new Uint8Array([255, 255, 255, 255]))).toBe('967295');
    expect(pinFromBytes(new Uint8Array([0x3b, 0x9a, 0xca, 0x00]))).toBe('000000');
  });
});

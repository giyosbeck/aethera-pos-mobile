import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render } from '@testing-library/react-native';
import { useEffect, type ReactNode } from 'react';

import { Text } from '@/components/primitives/text';
import { I18nProvider } from '@/i18n';
import { uz } from '@/i18n/dictionary';

import { PinReminder } from './pin-change';

/**
 * A manager on a given PIN signs in on the PIN pad (seen in the simulator 2026-12-26). The kassa's answer starts the
 * soft reminder, and its refusal of the next request turns that into the mandatory change a moment later. iOS shows
 * nothing when one sheet is taken away and another opened in that moment, and the manager stood on an empty home page
 * under «Aloqa yoʻq». So it must be one and the same sheet, before and after.
 */
type Staff = { id: string; name: string; role: 'manager'; pin_initial: boolean; must_change_pin?: boolean };
const mock = { staff: null as Staff | null, token: 'tok' };
const mockSheet = { opened: 0 };

jest.mock('@/data/session', () => ({
  useSession: () => ({ saved: { menu: false, staffToken: mock.staff ? mock.token : null, staff: mock.staff }, api: {}, pinChanged: jest.fn(), forgetServer: jest.fn() }),
}));
jest.mock('@/components/molecules/sheet', () => ({ Sheet: (props: { visible: boolean; title: string; children: ReactNode }) => <MockSheet {...props} /> }));

function MockSheet({ visible, title, children }: { visible: boolean; title: string; children: ReactNode }) {
  useEffect(() => {
    mockSheet.opened += 1;
  }, []);
  return visible ? (
    <>
      <Text variant="title">{title}</Text>
      {children}
    </>
  ) : null;
}

const client = new QueryClient();
const page = () => (
  <QueryClientProvider client={client}>
    <I18nProvider>
      <PinReminder />
    </I18nProvider>
  </QueryClientProvider>
);

it('turns the reminder into the mandatory change inside the same sheet', async () => {
  mock.staff = { id: 'm1', name: 'Bekzod', role: 'manager', pin_initial: true };
  const view = await render(page());
  expect(view.getByText(uz['pin.remindTitle'])).toBeTruthy();
  const opened = mockSheet.opened;

  mock.staff = { ...mock.staff, must_change_pin: true };
  await act(async () => view.rerender(page()));

  expect(view.getByText(uz['pin.requiredTitle'])).toBeTruthy();
  expect(view.getByText(uz['pin.requiredBody'])).toBeTruthy();
  expect(view.queryByText(uz['pin.remindBody'])).toBeNull();
  expect(mockSheet.opened).toBe(opened);
});

it('is empty for the next person: digits the last one typed and left must never become their PIN', async () => {
  mock.staff = { id: 'm1', name: 'Bekzod', role: 'manager', pin_initial: true, must_change_pin: true };
  mock.token = 'first';
  const view = await render(page());
  const fields = [uz['pin.current'], uz['pin.new'], uz['pin.repeat']];
  for (const label of fields) await fireEvent.changeText(view.getByLabelText(label), '7391');
  expect(view.getByLabelText(uz['pin.new']).props.value).toBe('7391');

  // The session ends under the open sheet (signed out from the kassa), and someone else signs in on this phone.
  mock.staff = null;
  await act(async () => view.rerender(page()));
  expect(view.queryByLabelText(uz['pin.new'])).toBeNull();
  mock.staff = { id: 'm2', name: 'Malika', role: 'manager', pin_initial: true, must_change_pin: true };
  mock.token = 'second';
  await act(async () => view.rerender(page()));

  expect(view.getByText(uz['pin.requiredTitle'])).toBeTruthy();
  for (const label of fields) expect(view.getByLabelText(label).props.value).toBe('');
});

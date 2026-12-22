import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { ProductPicker } from '@/components/domain/batches';
import { OmborSection } from '@/components/domain/ombor';
import { PurchaseFormView, PurchaseRow } from '@/components/domain/purchases';
import { Banner } from '@/components/molecules/banner';
import { EmptyState, SectionTitle } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import { pickerList } from '@/data/batches';
import type { Product, Purchase, PurchaseRequest } from '@/data/contract';
import { isApiError } from '@/data/http';
import { canPurchase } from '@/data/hub';
import { emptyPurchase, pickListed, startNew, toPurchaseRequest, voidReason, type PurchaseForm } from '@/data/purchases';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

const newRef = () => Crypto.randomUUID();

/**
 * «Zakupka» (kassa 0.1.11): the manager — or the director — records the day's market purchases from the phone. Each one
 * becomes the product's latest price (it prices the next zagotovka) and a new product reaches the cooks' list. Today's
 * purchases are listed with the day total; a wrong one is cancelled the same day, with a reason. Kassa 0.1.13: the
 * ombor qoldiq per product with «Sanash (hozir bor)» below (owner 2026-12-10: in Zakupka, not a tile of its own).
 */
export default function PurchasesScreen() {
  const { t, sum } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const allowed = canPurchase(saved.staff);
  const list = useQuery({ queryKey: keys.purchases, queryFn: api.purchases, retry: false, enabled: allowed });
  const products = useQuery({ queryKey: keys.products, queryFn: api.products, retry: false, staleTime: 60_000, enabled: allowed });
  const known = products.data?.items ?? [];
  // A purchase changes the list, the prices and maybe the cooks' product list: all three are read again.
  const refresh = () =>
    Promise.all(['purchases', 'products', 'batches'].map((root) => queryClient.invalidateQueries({ queryKey: [root] })));

  // The form (null = closed), whether the product list replaces it inside the sheet, and the search text.
  const [form, setForm] = useState<PurchaseForm | null>(null);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  // client_ref stays while the form is unchanged: «Saqlash» again after a lost answer cannot record the purchase twice.
  const [ref, setRef] = useState(newRef);
  const save = useMutation({ mutationFn: (body: PurchaseRequest) => api.addPurchase(body), onSuccess: () => setForm(null), onSettled: refresh });
  const edit = (apply: (current: PurchaseForm) => PurchaseForm) => {
    setForm((current) => (current ? apply(current) : current));
    setRef(newRef());
  };
  const open = () => {
    save.reset();
    setForm(emptyPurchase());
    setQuery('');
    setPicking(true);
    setRef(newRef());
  };
  const pick = (product: Product) => {
    edit((current) => pickListed(current, product));
    setPicking(false);
  };
  const createNew = () => {
    edit(startNew);
    setPicking(false);
  };
  const closeForm = () => {
    setForm(null);
    setPicking(false);
  };
  // Closing the list goes back to the form once something is chosen; with nothing chosen there is no form to go back to.
  const closePicker = () => (form?.product || form?.isNew ? setPicking(false) : closeForm());

  const [voiding, setVoiding] = useState<Purchase | null>(null);
  const [reason, setReason] = useState('');
  const cancel = useMutation({
    mutationFn: (args: { id: string; reason: string }) => api.voidPurchase(args.id, args.reason),
    onSuccess: () => setVoiding(null),
    onSettled: refresh,
  });
  const startVoid = (purchase: Purchase) => {
    cancel.reset();
    setReason('');
    setVoiding(purchase);
  };

  const request = form ? toPurchaseRequest(form, ref, known) : null;
  const unsupported = isApiError(list.error) && list.error.status === 404;
  const purchases = list.data?.purchases ?? [];
  const why = voidReason(reason);

  return (
    <Screen title={t('purchase.title')} subtitle={saved.staff?.name} onBack={() => router.back()}>
      {unsupported ? <Banner tone="warning" message={t('hub.purchasesUnsupported')} /> : null}
      {list.error && !unsupported ? <Banner tone="danger" message={messageOf(list.error, t)} /> : null}
      {list.data ? (
        <>
          <Button title={t('purchase.add')} icon="add" block onPress={open} />
          <Box gap="sm">
            <SectionTitle
              title={t('purchase.today')}
              trailing={
                <Text variant="headline" tabular>
                  {t('purchase.total', { sum: sum(list.data.total) })}
                </Text>
              }
            />
            {purchases.length === 0 ? (
              <EmptyState icon="cart" message={t('purchase.none')} />
            ) : (
              purchases.map((purchase) => <PurchaseRow key={purchase.id} purchase={purchase} onPress={() => startVoid(purchase)} />)
            )}
          </Box>
          <OmborSection />
        </>
      ) : null}

      <Sheet
        visible={form !== null}
        title={picking ? t('batch.pickProduct') : t('purchase.add')}
        scrollKey={picking ? 'picker' : 'form'}
        onClose={picking ? closePicker : closeForm}
        footer={
          picking ? (
            <Button title={t('batch.back')} icon="back" variant="secondary" block onPress={closePicker} />
          ) : (
            <Button
              title={t('common.save')}
              icon="check"
              block
              disabled={request === null}
              loading={save.isPending}
              onPress={() => request && save.mutate(request)}
            />
          )
        }
      >
        {save.error && !picking ? <Banner tone="danger" message={messageOf(save.error, t)} /> : null}
        {products.error ? <Banner tone="danger" message={messageOf(products.error, t)} /> : null}
        {form === null ? null : picking ? (
          <>
            <Button title={t('purchase.newProduct')} icon="add" variant="secondary" block onPress={createNew} />
            <ProductPicker products={pickerList(known, [], [], query)} query={query} onQuery={setQuery} onPick={pick} />
          </>
        ) : (
          <PurchaseFormView
            form={form}
            products={known}
            onPick={() => {
              setQuery('');
              setPicking(true);
            }}
            onChange={(patch) => edit((current) => ({ ...current, ...patch }))}
          />
        )}
      </Sheet>

      <Sheet
        visible={voiding !== null}
        title={voiding ? t('purchase.voidTitle', { name: voiding.name }) : ''}
        onClose={() => setVoiding(null)}
        footer={
          <Button
            title={t('purchase.void')}
            icon="close"
            variant="destructive"
            block
            disabled={why === null}
            loading={cancel.isPending}
            onPress={() => voiding && why && cancel.mutate({ id: voiding.id, reason: why })}
          />
        }
      >
        {cancel.error ? <Banner tone="danger" message={messageOf(cancel.error, t)} /> : null}
        <Input accessibilityLabel={t('purchase.reason')} placeholder={t('purchase.reason')} value={reason} onChangeText={setReason} maxLength={200} />
      </Sheet>
    </Screen>
  );
}

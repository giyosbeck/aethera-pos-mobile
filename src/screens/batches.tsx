import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip } from '@/components/atoms/controls';
import { BatchPieces, BatchVoiceView, useBatchVoice } from '@/components/domain/batch-voice';
import { BatchLineEditor, BatchRow, ProductPicker } from '@/components/domain/batches';
import { SpisatSection } from '@/components/domain/spisat';
import { Banner } from '@/components/molecules/banner';
import { Card, ChipRow, EmptyState, SectionTitle } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import { MAX_PIECES, ZAGOTOVKA_STATIONS, batchDishes, canBatch, canPrice, emptyLine, formFromTemplate, pickProduct, pickerList, toBatchRequest, withSpoken, type LineForm } from '@/data/batches';
import type { BatchRequest, MenuItem, Product } from '@/data/contract';
import { isApiError } from '@/data/http';
import { parseCount } from '@/data/sales';
import { useSession } from '@/data/session';
import { useStations } from '@/data/stations';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

const newRef = () => Crypto.randomUUID();
type Form = { pieces: string; lines: LineForm[] };
/** The form's steps (owner 2026-12-10): the products (picked or spoken), then «Necha porsiya chiqdi?», then save. */
type Step = 'lines' | 'voice' | 'pieces';

/**
 * «Zagotovka» (kassa 0.1.7): the preparer records each batch from the phone — dish, pieces, the products it took. The
 * kassa prices it from the latest zakupka and adds the pieces to today's «bor son» in the same step. The form opens
 * with the dish's last batch. A cook never sees money; the manager and the director may type a price and see the cost.
 * Products are picked from the kassa's list (`/v1/stock-items`, what the manager bought), never typed (owner 2026-12-10);
 * the picker replaces the form inside the same sheet (no sheet over a sheet). Voice (owner 2026-12-10): «5 kilo goʻsht,
 * 2 kilo kartoshka» → the listed products found, checked by the cook, into the form; then «Necha porsiya chiqdi?»
 * (empty every time, required). Only the stations that prepare ahead (oshxona, kabob, tandir) have Zagotovka.
 * Kassa 0.1.13: the day per dish (zagotovka · sotildi · spisat · qoldi) with «Spisat» lives here too (owner 2026-12-10).
 */
export default function BatchesScreen() {
  const { t, nameOf } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const stations = useStations();
  const own = saved.staff?.station ?? null;
  const [picked, setPicked] = useState('all');
  const station = own ?? (picked === 'all' ? null : picked);

  // A waiter or the cashier reaching this route gets an empty screen, not a form the kassa would refuse (403).
  const allowed = canBatch(saved.staff);
  const withPrices = canPrice(saved.staff);
  const menu = useQuery({ queryKey: keys.menu, queryFn: api.menu, staleTime: 60_000 });
  const batches = useQuery({ queryKey: keys.batches, queryFn: api.batches, retry: false, enabled: allowed });
  const products = useQuery({ queryKey: keys.products, queryFn: api.products, retry: false, staleTime: 5 * 60_000, enabled: allowed });
  const dishes = batchDishes(menu.data?.categories.flatMap((c) => c.items) ?? [], station);

  // The form opens only after the dish's last batch arrived (or failed), so a late answer never overwrites typing.
  const [dish, setDish] = useState<MenuItem | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const opened = useRef<string | null>(null);
  // The line whose product is being picked (null = the form), the search text, and the dish's last-batch products.
  const [picking, setPicking] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [lastBatch, setLastBatch] = useState<string[]>([]);
  const [step, setStep] = useState<Step>('lines');
  // client_ref stays while the form is unchanged: «Saqlash» again after a lost answer cannot add the pieces twice.
  const [ref, setRef] = useState(newRef);
  const save = useMutation({
    mutationFn: (body: BatchRequest) => api.saveBatch(body),
    onSuccess: () => close(),
    onSettled: () => Promise.all(['batches', 'stock', 'stationDays'].map((root) => queryClient.invalidateQueries({ queryKey: [root] }))),
  });
  const open = (item: MenuItem) => {
    save.reset();
    opened.current = item.id;
    setDish(item);
    setForm(null);
    setPicking(null);
    setStep('lines');
    setRef(newRef());
    // The last batch is prefilled as list items, so the list must be there too (a failed list shows its own banner).
    void Promise.all([
      queryClient
        .fetchQuery({ queryKey: keys.batchTemplate(item.id), queryFn: () => api.batchTemplate(item.id), staleTime: 0 })
        .then((answer) => answer.template, () => null),
      queryClient.fetchQuery({ queryKey: keys.products, queryFn: api.products, staleTime: 60_000 }).then((answer) => answer.items, (): Product[] => []),
    ]).then(([template, list]) => {
      if (opened.current !== item.id) return;
      setLastBatch(template?.lines.map((l) => l.name) ?? []);
      setForm(formFromTemplate(template, list));
    });
  };
  function close() {
    opened.current = null;
    setDish(null);
    setForm(null);
    setPicking(null);
    setStep('lines');
  }
  const edit = (apply: (current: Form) => Form) => {
    setForm((current) => (current ? apply(current) : current));
    setRef(newRef());
  };
  const known = products.data?.items ?? [];
  const voice = useBatchVoice(known);
  const startVoice = () => {
    voice.reset();
    setStep('voice');
  };
  const takeSpoken = () => {
    const spoken = voice.confirmed;
    edit((current) => ({ ...current, lines: withSpoken(current.lines, spoken) }));
    voice.reset();
    setStep('lines');
  };
  const changeLine = (index: number, patch: Pick<Partial<LineForm>, 'qty' | 'price'>) =>
    edit((current) => ({ ...current, lines: current.lines.map((line, i) => (i === index ? { ...line, ...patch } : line)) }));
  const startPicking = (index: number) => {
    setQuery('');
    setPicking(index);
  };
  const pick = (product: Product) => {
    if (picking !== null) edit((current) => ({ ...current, lines: current.lines.map((line, i) => (i === picking ? pickProduct(line, product) : line)) }));
    setPicking(null);
  };
  const removeLine = (index: number) =>
    edit((current) => {
      const lines = current.lines.filter((_, i) => i !== index);
      return { ...current, lines: lines.length > 0 ? lines : [emptyLine()] };
    });

  const request = dish && form ? toBatchRequest({ menuItemId: dish.id, pieces: form.pieces, lines: form.lines }, ref, withPrices, known) : null;
  // «Davom etish» once every product line is complete (the portions are asked next).
  const linesReady = dish !== null && form !== null && toBatchRequest({ menuItemId: dish.id, pieces: '1', lines: form.lines }, ref, withPrices, known) !== null;
  // Nothing bought yet: a batch has nothing to be made of (a failed request is a different banner, not this one).
  const noProducts = products.data !== undefined && known.length === 0;
  const piecesBad = form !== null && form.pieces !== '' && parseCount(form.pieces, 1, MAX_PIECES) === null;
  const unsupported = isApiError(batches.error) && batches.error.status === 404;
  const title = own ? `${t('batch.title')} · ${stations.nameOf(own)}` : t('batch.title');
  const today = batches.data?.batches ?? [];

  return (
    <Screen
      title={title}
      subtitle={saved.staff?.name}
      onBack={() => router.back()}
      toolbar={
        own ? undefined : (
          <ChipRow>
            <Chip label={t('station.all')} selected={station === null} onPress={() => setPicked('all')} />
            {stations.list.filter((s) => ZAGOTOVKA_STATIONS.includes(s.id)).map((s) => (
              <Chip key={s.id} label={stations.label(s)} selected={station === s.id} onPress={() => setPicked(s.id)} />
            ))}
          </ChipRow>
        )
      }
    >
      {unsupported ? <Banner tone="warning" message={t('batch.unsupported')} /> : null}
      {batches.error && !unsupported ? <Banner tone="danger" message={messageOf(batches.error, t)} /> : null}
      {/* The day's figures first: short (only dishes made today), and the cook's evening «Spisat» is not 25 dishes down. */}
      {allowed && !unsupported ? <SpisatSection station={station} /> : null}
      {allowed && !unsupported ? (
        <Box gap="sm">
          <SectionTitle title={t('batch.pick')} />
          <Text variant="footnote" tone="muted">
            {t('batch.hint')}
          </Text>
          {dishes.map((item) => (
            <Card key={item.id} onPress={() => open(item)} accessibilityLabel={nameOf(item)}>
              <Text variant="headline">{nameOf(item)}</Text>
            </Card>
          ))}
        </Box>
      ) : null}
      {batches.data ? (
        <Box gap="sm">
          <SectionTitle title={t('batch.today')} />
          {today.length === 0 ? <EmptyState icon="batch" message={t('batch.none')} /> : today.map((batch) => <BatchRow key={batch.id} batch={batch} />)}
        </Box>
      ) : null}

      <Sheet
        visible={dish !== null}
        title={picking !== null ? t('batch.pickProduct') : dish ? nameOf(dish) : ''}
        scrollKey={picking !== null ? 'picker' : step}
        // ✕ or a tap outside goes one step back (the picker, the voice list, the portions), so spoken or picked
        // products are not lost by a stray tap; from the products it closes.
        onClose={picking !== null ? () => setPicking(null) : step !== 'lines' ? () => setStep('lines') : close}
        footer={
          picking !== null ? (
            <Button title={t('batch.back')} icon="back" variant="secondary" block onPress={() => setPicking(null)} />
          ) : step === 'voice' ? (
            <Stack gap="sm">
              <Button title={t('batch.voiceAdd', { n: voice.confirmed.length })} icon="check" size="lg" block disabled={voice.confirmed.length === 0} onPress={takeSpoken} />
              <Button title={t('batch.back')} variant="ghost" block onPress={() => setStep('lines')} />
            </Stack>
          ) : step === 'pieces' ? (
            <Stack gap="sm">
              <Button
                title={t('batch.save')}
                icon="check"
                size="lg"
                block
                disabled={request === null}
                loading={save.isPending}
                onPress={() => request && save.mutate(request)}
              />
              <Button title={t('batch.back')} variant="ghost" block onPress={() => setStep('lines')} />
            </Stack>
          ) : (
            <Button title={t('batch.next')} icon="chevron" block disabled={!linesReady} onPress={() => setStep('pieces')} />
          )
        }
      >
        {save.error && picking === null && step === 'pieces' ? <Banner tone="danger" message={messageOf(save.error, t)} /> : null}
        {products.error ? <Banner tone="danger" message={messageOf(products.error, t)} /> : null}
        {picking !== null ? (
          <ProductPicker products={pickerList(known, lastBatch, today, query)} query={query} onQuery={setQuery} onPick={pick} />
        ) : form === null ? (
          <Text variant="body" tone="muted">
            {t('batch.loading')}
          </Text>
        ) : step === 'voice' ? (
          <BatchVoiceView voice={voice} products={known} />
        ) : step === 'pieces' ? (
          <BatchPieces value={form.pieces} invalid={piecesBad} onChange={(pieces) => edit((current) => ({ ...current, pieces }))} />
        ) : (
          <>
            <Text variant="section" tone="muted">
              {withPrices ? t('batch.productsPriced') : t('batch.products')}
            </Text>
            {noProducts ? (
              <Banner tone="warning" message={t('batch.noProducts')} />
            ) : (
              <>
                {voice.engine ? <Button title={t('batch.speak')} icon="mic" size="lg" variant="tinted" block onPress={startVoice} /> : null}
                {form.lines.map((line, index) => (
                  <BatchLineEditor
                    key={index}
                    line={line}
                    index={index}
                    withPrice={withPrices}
                    onPick={() => startPicking(index)}
                    onChange={(patch) => changeLine(index, patch)}
                    onRemove={() => removeLine(index)}
                  />
                ))}
                <Button
                  title={t('batch.addLine')}
                  icon="add"
                  variant="secondary"
                  block
                  onPress={() => edit((current) => ({ ...current, lines: [...current.lines, emptyLine()] }))}
                />
              </>
            )}
          </>
        )}
      </Sheet>
    </Screen>
  );
}

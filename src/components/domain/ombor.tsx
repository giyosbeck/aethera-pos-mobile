import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { Banner } from '@/components/molecules/banner';
import { Card, EmptyState, SectionTitle } from '@/components/molecules/basics';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { keys } from '@/data/api';
import { formatQty } from '@/data/batches';
import type { OmborCountRequest, OmborItem } from '@/data/contract';
import { canPurchase } from '@/data/hub';
import { stamp, toCountRequest, useOmborSupport } from '@/data/ombor';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/** Tier 3: one product's qoldiq — below zero the kassa's «zakupka yozilmagan: −N» — its last count and «Sanash». */
export function OmborRow({ item, onCount }: { item: OmborItem; onCount: () => void }) {
  const { t } = useT();
  const count = item.last_count;
  return (
    <Card>
      <Row gap="md" align="center">
        <Box flex shrink gap="xxs">
          <Text variant="headline">{item.name}</Text>
          {item.short ? (
            <Text variant="body" tone="danger">
              {item.short}
            </Text>
          ) : (
            <Text variant="body" tabular>{`${formatQty(item.qoldiq_milli)} ${item.unit}`}</Text>
          )}
          <Text variant="footnote" tone="muted">
            {count
              ? t('ombor.counted', { qty: formatQty(count.qty_milli), unit: item.unit, time: stamp(count.at), who: count.by })
              : t('ombor.notCounted')}
          </Text>
        </Box>
        <Button title={t('ombor.count')} size="sm" variant="secondary" onPress={onCount} />
      </Row>
    </Card>
  );
}

/**
 * Tier 3 organism inside «Zakupka» (kassa 0.1.13, manager / director): every product's qoldiq = zakupka − zagotovka
 * lines − raw spisat + counts, from the moment the kassa first ran 0.1.13 — so each product is counted once first
 * («Sanash (hozir bor)»). Hidden on an older kassa (404). No valuation: the price may be missing (null).
 */
export function OmborSection() {
  const { t } = useT();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const allowed = canPurchase(saved.staff);
  const support = useOmborSupport(allowed);
  const on = allowed && support !== 'no';
  const ombor = useQuery({ queryKey: keys.ombor, queryFn: api.ombor, retry: false, enabled: on });

  const [target, setTarget] = useState<OmborItem | null>(null);
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: (args: { id: string; body: OmborCountRequest }) => api.omborCount(args.id, args.body),
    onSuccess: () => setTarget(null),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.ombor }),
  });
  const open = (item: OmborItem) => {
    save.reset();
    setQty('');
    setNote('');
    setTarget(item);
  };

  if (!on) return null;
  const request = toCountRequest(qty, note);
  const items = ombor.data?.items ?? [];

  return (
    <Box gap="sm">
      <SectionTitle title={t('ombor.section')} />
      {ombor.error ? <Banner tone="danger" message={messageOf(ombor.error, t)} /> : null}
      {ombor.data ? (
        <Text variant="footnote" tone="muted">
          {t('ombor.hint', { since: stamp(ombor.data.since) })}
        </Text>
      ) : null}
      {ombor.data && items.length === 0 ? <EmptyState icon="cart" message={t('ombor.none')} /> : null}
      {items.map((item) => (
        <OmborRow key={item.id} item={item} onCount={() => open(item)} />
      ))}

      <Sheet
        visible={target !== null}
        title={target ? t('ombor.countTitle', { name: target.name }) : ''}
        onClose={() => setTarget(null)}
        footer={
          <Button
            title={t('common.save')}
            icon="check"
            block
            disabled={request === null}
            loading={save.isPending}
            onPress={() => target && request && save.mutate({ id: target.id, body: request })}
          />
        }
      >
        {save.error ? <Banner tone="danger" message={messageOf(save.error, t)} /> : null}
        {target ? (
          <>
            <Input
              large
              accessibilityLabel={t('ombor.countInput', { unit: target.unit })}
              placeholder={t('ombor.countInput', { unit: target.unit })}
              keyboardType="decimal-pad"
              value={qty}
              invalid={qty !== '' && request === null}
              onChangeText={setQty}
              maxLength={12}
            />
            <Input accessibilityLabel={t('ombor.note')} placeholder={t('ombor.note')} value={note} onChangeText={setNote} maxLength={200} />
            <Text variant="footnote" tone="muted">
              {t('ombor.countHint')}
            </Text>
          </>
        ) : null}
      </Sheet>
    </Box>
  );
}

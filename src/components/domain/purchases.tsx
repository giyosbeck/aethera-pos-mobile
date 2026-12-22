import { Chip } from '@/components/atoms/controls';
import { Input, SelectField } from '@/components/atoms/input';
import { Card, ChipRow } from '@/components/molecules/basics';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { formatQty, parseQtyMilli } from '@/data/batches';
import type { Product, Purchase } from '@/data/contract';
import { chosenProduct, PURCHASE_UNITS, pricePreview, unitOfForm, type PurchaseForm } from '@/data/purchases';
import { clock } from '@/data/sales';
import { useT } from '@/i18n';

/** Tier 3: one purchase of today — product, amount × price = total, who and when; a cancelled one stays, struck out. */
export function PurchaseRow({ purchase, onPress }: { purchase: Purchase; onPress?: () => void }) {
  const { t, sum } = useT();
  const { voided } = purchase;
  return (
    <Card onPress={voided ? undefined : onPress} accessibilityLabel={purchase.name}>
      <Row gap="md" justify="space-between">
        <Text variant="headline" strike={voided} shrink>
          {purchase.name}
        </Text>
        <Text variant="headline" tabular strike={voided} tone={voided ? 'faint' : 'default'}>
          {sum(purchase.total)}
        </Text>
      </Row>
      <Text variant="footnote" tone={voided ? 'faint' : 'default'}>
        {t('purchase.line', { qty: formatQty(purchase.qty_milli), unit: purchase.unit, price: sum(purchase.unit_price), total: sum(purchase.total) })}
      </Text>
      {purchase.note ? (
        <Text variant="footnote" tone="muted">
          {purchase.note}
        </Text>
      ) : null}
      <Text variant="footnote" tone={voided ? 'danger' : 'muted'}>
        {voided
          ? `${t('purchase.by', { name: purchase.staff_name, time: clock(purchase.created_at) })} · ${t('purchase.voided')}`
          : t('purchase.by', { name: purchase.staff_name, time: clock(purchase.created_at) })}
      </Text>
    </Card>
  );
}

/**
 * Tier 3: the «Zakupka» form — a product from the kassa's list (or a new one: name + unit), the amount in its unit, the
 * price per unit or for the whole line (the other one is shown), optional supplier and comment.
 */
export function PurchaseFormView({
  form,
  products,
  onPick,
  onChange,
}: {
  form: PurchaseForm;
  products: Product[];
  onPick: () => void;
  onChange: (patch: Partial<Omit<PurchaseForm, 'product' | 'isNew'>>) => void;
}) {
  const { t, sum } = useT();
  const known = chosenProduct(form, products);
  const unit = unitOfForm(form, products);
  const preview = pricePreview(form);
  const qtyBad = form.qty !== '' && parseQtyMilli(form.qty) === null;
  return (
    <>
      <SelectField
        accessibilityLabel={t('purchase.product')}
        placeholder={t('purchase.product')}
        value={form.product?.name ?? (form.isNew ? t('purchase.newProduct') : '')}
        onPress={onPick}
      />
      {form.isNew ? (
        <>
          <Input
            accessibilityLabel={t('purchase.newName')}
            placeholder={t('purchase.newName')}
            value={form.newName}
            onChangeText={(newName) => onChange({ newName })}
            maxLength={80}
          />
          {known ? (
            <Text variant="footnote" tone="muted">
              {t('purchase.known', { name: known.name, unit: known.unit })}
            </Text>
          ) : (
            <>
              <Text variant="section" tone="muted">
                {t('purchase.unit')}
              </Text>
              <ChipRow>
                {PURCHASE_UNITS.map((u) => (
                  <Chip key={u} label={u} selected={form.newUnit === u} onPress={() => onChange({ newUnit: u })} />
                ))}
              </ChipRow>
            </>
          )}
        </>
      ) : null}
      {unit ? (
        <>
          <Row gap="md">
            <Box flex>
              <Input
                accessibilityLabel={t('batch.qty', { unit })}
                placeholder={t('batch.qty', { unit })}
                keyboardType="decimal-pad"
                value={form.qty}
                onChangeText={(qty) => onChange({ qty })}
                invalid={qtyBad}
              />
            </Box>
            <Text variant="headline" tone="muted">
              {unit}
            </Text>
          </Row>
          <ChipRow>
            <Chip label={t('purchase.perUnit', { unit })} selected={form.priceMode === 'unit'} onPress={() => onChange({ priceMode: 'unit' })} />
            <Chip label={t('purchase.lineTotal')} selected={form.priceMode === 'total'} onPress={() => onChange({ priceMode: 'total' })} />
          </ChipRow>
          <Input
            accessibilityLabel={form.priceMode === 'unit' ? t('purchase.priceUnit', { unit }) : t('purchase.priceTotal')}
            placeholder={form.priceMode === 'unit' ? t('purchase.priceUnit', { unit }) : t('purchase.priceTotal')}
            keyboardType="number-pad"
            value={form.price}
            onChangeText={(price) => onChange({ price })}
          />
          {preview ? (
            <Text variant="callout" tabular>
              {t('purchase.preview', { unit, unitPrice: sum(preview.unitPrice), total: sum(preview.total) })}
            </Text>
          ) : null}
        </>
      ) : null}
      <Input
        accessibilityLabel={t('purchase.supplier')}
        placeholder={t('purchase.supplier')}
        value={form.supplier}
        onChangeText={(supplier) => onChange({ supplier })}
        maxLength={80}
      />
      <Input
        accessibilityLabel={t('purchase.note')}
        placeholder={t('purchase.note')}
        value={form.note}
        onChangeText={(note) => onChange({ note })}
        maxLength={300}
      />
    </>
  );
}

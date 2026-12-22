import { IconButton } from '@/components/atoms/controls';
import { Input, SelectField } from '@/components/atoms/input';
import { Card } from '@/components/molecules/basics';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { formatQty, parseQtyMilli, type LineForm } from '@/data/batches';
import type { Batch, Product } from '@/data/contract';
import { clock, parseCount } from '@/data/sales';
import { useT } from '@/i18n';

/**
 * Tier 3: one product line of a batch form — the product picked from the kassa's list (it brings its unit), then the
 * amount; the price only for the manager and director. Nothing here is a typed product name.
 */
export function BatchLineEditor({
  line,
  index,
  withPrice,
  onPick,
  onChange,
  onRemove,
}: {
  line: LineForm;
  index: number;
  withPrice: boolean;
  onPick: () => void;
  onChange: (patch: Pick<Partial<LineForm>, 'qty' | 'price'>) => void;
  onRemove: () => void;
}) {
  const { t } = useT();
  const qtyBad = line.qty.trim() !== '' && parseQtyMilli(line.qty) === null;
  const priceBad = withPrice && line.price.trim() !== '' && parseCount(line.price, 0, 1_000_000_000) === null;
  return (
    <Card>
      <Row gap="sm">
        <Box flex>
          <SelectField
            accessibilityLabel={t('batch.product', { n: index + 1 })}
            placeholder={t('batch.product', { n: index + 1 })}
            value={line.name}
            onPress={onPick}
          />
        </Box>
        <IconButton icon="close" label={t('batch.removeLine')} onPress={onRemove} />
      </Row>
      {line.name ? (
        // The unit stays beside the amount: the placeholder that names it is gone once a number is typed.
        <Row gap="md">
          <Box flex>
            <Input
              accessibilityLabel={t('batch.qty', { unit: line.unit })}
              placeholder={t('batch.qty', { unit: line.unit })}
              keyboardType="decimal-pad"
              value={line.qty}
              onChangeText={(qty) => onChange({ qty })}
              invalid={qtyBad}
            />
          </Box>
          <Text variant="headline" tone="muted">
            {line.unit}
          </Text>
        </Row>
      ) : null}
      {withPrice && line.name ? (
        <Input
          accessibilityLabel={t('batch.price', { unit: line.unit })}
          placeholder={t('batch.price', { unit: line.unit })}
          keyboardType="number-pad"
          value={line.price}
          onChangeText={(price) => onChange({ price })}
          invalid={priceBad}
        />
      ) : null}
    </Card>
  );
}

/** Tier 3: pick a batch product from the kassa's list — search on top, then the list (last batch, most used, A–Z). */
export function ProductPicker({ products, query, onQuery, onPick }: { products: Product[]; query: string; onQuery: (query: string) => void; onPick: (product: Product) => void }) {
  const { t } = useT();
  return (
    <>
      <Input accessibilityLabel={t('batch.search')} placeholder={t('batch.search')} value={query} onChangeText={onQuery} autoCorrect={false} />
      {products.length === 0 ? (
        <Text variant="body" tone="muted">
          {t('batch.notFound')}
        </Text>
      ) : (
        products.map((product) => (
          <Card key={product.id} onPress={() => onPick(product)} accessibilityLabel={product.name}>
            <Row gap="md" justify="space-between">
              <Text variant="headline" shrink>
                {product.name}
              </Text>
              <Text variant="callout" tone="muted">
                {product.unit}
              </Text>
            </Row>
          </Card>
        ))
      )}
    </>
  );
}

/** Tier 3: one batch of today — dish × pieces, who and when, the products; the cost only when the kassa sent it. */
export function BatchRow({ batch }: { batch: Batch }) {
  const { t, sum } = useT();
  const unpriced = batch.unpriced ?? [];
  return (
    <Card>
      <Row gap="md">
        <Box flex shrink gap="xxs">
          <Text variant="headline">{batch.name}</Text>
          <Text variant="footnote" tone="muted">
            {`${clock(batch.created_at)} · ${batch.staff_name}`}
          </Text>
        </Box>
        <Box align="center">
          <Text variant="title" tabular>
            {batch.pieces}
          </Text>
          <Text variant="caption" tone="muted">
            {t('batch.pieces')}
          </Text>
        </Box>
      </Row>
      <Text variant="footnote">{batch.lines.map((l) => `${l.name} ${formatQty(l.qty_milli)} ${l.unit}`).join(' · ')}</Text>
      {batch.total_cost !== undefined ? (
        <Text variant="footnote" tone="muted">
          {t('batch.cost', { total: sum(batch.total_cost), piece: sum(batch.unit_cost ?? 0) })}
        </Text>
      ) : null}
      {unpriced.length > 0 ? (
        <Text variant="footnote" tone="warning">
          {t('batch.unpriced', { names: unpriced.join(', ') })}
        </Text>
      ) : null}
    </Card>
  );
}

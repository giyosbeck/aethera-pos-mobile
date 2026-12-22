import { useMemo, useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Chip, IconButton } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { LiveMic } from '@/components/domain/live-mic';
import { Banner } from '@/components/molecules/banner';
import { Card } from '@/components/molecules/basics';
import { Box, Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { formatQty, parseQtyMilli, spokenLine, type LineForm } from '@/data/batches';
import type { Product } from '@/data/contract';
import { micAllowed, speechEngine } from '@/data/voice/engine';
import { parseProducts, parseSpokenCount, type ProductLine, type SpokenAmount } from '@/data/voice/products';
import { useT, type Key } from '@/i18n';

type Mic = 'idle' | 'on' | 'denied';

/** «5 kg», «0,5 kg», «30»: an amount as the cook said it. */
const amountText = (said: SpokenAmount | null) => (said ? `${formatQty(said.milli)}${said.unit ? ` ${said.unit}` : ''}` : '');

/** The mic on the phone (the waiter's voice path, nothing leaves the phone), its state and what it last said. */
function useMic() {
  const [engine] = useState(speechEngine);
  const [mic, setMic] = useState<Mic>('idle');
  const [problem, setProblem] = useState<Key | null>(null);
  const start = async () => {
    setProblem(null);
    if (await micAllowed()) setMic('on');
    else {
      setMic('denied');
      setProblem('voice.micDenied');
    }
  };
  const stop = (reason: Key | null) => {
    setMic((current) => (current === 'denied' ? current : 'idle'));
    setProblem(reason);
  };
  /** A fresh start (the step opens again): a mic refused before is offered again, so the step is never a dead end. */
  const clear = () => {
    setMic('idle');
    setProblem(null);
  };
  return { engine, mic, problem, start, stop, clear };
}

/** A spoken product the cook still checks: `line` once it names one product, the tied products until then. */
export type SpokenItem = { heard: string; said: SpokenAmount | null; candidates: Product[]; line: LineForm | null };

const toItem = (found: ProductLine): SpokenItem => ({
  heard: found.heard,
  said: found.said,
  candidates: found.candidates,
  line: found.sure && found.product ? spokenLine(found.product, found.said) : null,
});

/**
 * The «Gapirib qoʻshish» step of Zagotovka: speak → the listed products found, with amounts → the cook fixes amounts,
 * picks between look-alikes, removes lines → the confirmed lines go into the batch form (`confirmed`).
 */
export function useBatchVoice(products: Product[]) {
  const mic = useMic();
  const [items, setItems] = useState<SpokenItem[]>([]);
  const heard = (text: string) => {
    const found = parseProducts(text, products);
    // Nothing clearly on the list: no guesses, «Tushunmadim — qayta ayting» (the waiter's voice rule).
    mic.stop(found.length > 0 ? null : 'voice.failed');
    setItems((current) => [...current, ...found.map(toItem)]);
  };
  const change = (index: number, apply: (item: SpokenItem) => SpokenItem | null) =>
    setItems((current) =>
      current.flatMap((item, i) => {
        if (i !== index) return [item];
        const next = apply(item);
        return next ? [next] : [];
      }),
    );
  return {
    ...mic,
    items,
    heard,
    reset: () => {
      setItems([]);
      mic.clear();
    },
    choose: (index: number, product: Product) => change(index, (item) => ({ ...item, line: spokenLine(product, item.said) })),
    setQty: (index: number, qty: string) => change(index, (item) => (item.line ? { ...item, line: { ...item.line, qty } } : item)),
    remove: (index: number) => change(index, () => null),
    /** Lines that name one product; a tie left unpicked is not added (never silently). */
    confirmed: items.flatMap((item) => (item.line ? [item.line] : [])),
  };
}
export type BatchVoice = ReturnType<typeof useBatchVoice>;

/** What the words heard so far give, under the live text. */
function ProductPreview({ text, products }: { text: string; products: Product[] }) {
  const found = useMemo(() => (text === '' ? [] : parseProducts(text, products)), [text, products]);
  return (
    <>
      {found.map((line, index) => (
        <Text key={`${index}-${line.heard}`} variant="headline" tone={line.sure ? 'default' : 'warning'}>
          {`${amountText(line.said)} ${line.sure && line.product ? line.product.name : `«${line.heard}» ?`}`.trim()}
        </Text>
      ))}
    </>
  );
}

/** Tier 3: the voice step's body (its buttons are the sheet's footer). */
export function BatchVoiceView({ voice, products }: { voice: BatchVoice; products: Product[] }) {
  const { t } = useT();
  return (
    <Stack gap="md">
      {voice.problem ? <Banner tone="warning" message={t(voice.problem)} /> : null}
      <Text variant="footnote" tone="muted">
        {t('batch.speakHint')}
      </Text>
      {voice.engine && voice.mic === 'on' ? (
        <LiveMic engine={voice.engine} preview={(text) => <ProductPreview text={text} products={products} />} onText={voice.heard} onFail={voice.stop} />
      ) : voice.engine && voice.mic === 'idle' ? (
        <Button
          title={voice.items.length > 0 ? t('batch.speakMore') : t('voice.speak')}
          icon="mic"
          size="lg"
          variant="tinted"
          onPress={() => void voice.start()}
          block
        />
      ) : null}
      {voice.items.map((item, index) => (
        <SpokenItemEditor
          key={`${index}-${item.heard}`}
          item={item}
          onChoose={(product) => voice.choose(index, product)}
          onQty={(qty) => voice.setQty(index, qty)}
          onRemove={() => voice.remove(index)}
        />
      ))}
    </Stack>
  );
}

/** One spoken product: its name and amount to fix, or (two products fit) what was said and the products to pick from. */
function SpokenItemEditor({
  item,
  onChoose,
  onQty,
  onRemove,
}: {
  item: SpokenItem;
  onChoose: (product: Product) => void;
  onQty: (qty: string) => void;
  onRemove: () => void;
}) {
  const { t } = useT();
  const line = item.line;
  return (
    <Card>
      <Row gap="sm">
        <Box flex shrink>
          <Text variant="headline" tone={line ? 'default' : 'warning'}>
            {line ? line.name : t('voice.ambiguous', { text: item.heard })}
          </Text>
          {line ? null : (
            <Text variant="footnote" tone="muted">
              {amountText(item.said)}
            </Text>
          )}
        </Box>
        <IconButton icon="close" label={t('batch.removeLine')} onPress={onRemove} />
      </Row>
      {line ? (
        <Row gap="md">
          <Box flex>
            <Input
              accessibilityLabel={t('batch.qty', { unit: line.unit })}
              placeholder={t('batch.qty', { unit: line.unit })}
              keyboardType="decimal-pad"
              value={line.qty}
              onChangeText={onQty}
              invalid={line.qty.trim() === '' || parseQtyMilli(line.qty) === null}
            />
          </Box>
          <Text variant="headline" tone="muted">
            {line.unit}
          </Text>
        </Row>
      ) : (
        <Row wrap gap="sm">
          {item.candidates.map((product) => (
            <Chip key={product.id} label={product.name} onPress={() => onChoose(product)} />
          ))}
        </Row>
      )}
    </Card>
  );
}

/**
 * Tier 3: «Necha porsiya chiqdi?» — asked every batch (owner 2026-12-10), by keypad or by voice. Voice only fills the
 * field (one whole number, else «Tushunmadim»); saving stays the cook's own tap, a misheard count would go to «bor son».
 */
export function BatchPieces({ value, invalid, onChange }: { value: string; invalid: boolean; onChange: (pieces: string) => void }) {
  const { t } = useT();
  const mic = useMic();
  const heard = (text: string) => {
    const count = parseSpokenCount(text);
    mic.stop(count === null ? 'voice.failed' : null);
    if (count !== null) onChange(String(count));
  };
  return (
    <Stack gap="md">
      <Text variant="title">{t('batch.piecesAsk')}</Text>
      {mic.problem ? <Banner tone="warning" message={t(mic.problem)} /> : null}
      <Input
        large
        accessibilityLabel={t('batch.piecesInput')}
        placeholder={t('batch.piecesInput')}
        keyboardType="number-pad"
        value={value}
        onChangeText={onChange}
        invalid={invalid}
      />
      {mic.engine && mic.mic === 'on' ? (
        <LiveMic
          engine={mic.engine}
          preview={(text) => {
            const count = text === '' ? null : parseSpokenCount(text);
            return count === null ? null : <Text variant="headline">{`${count} ${t('batch.pieces')}`}</Text>;
          }}
          onText={heard}
          onFail={mic.stop}
        />
      ) : mic.engine && mic.mic === 'idle' ? (
        <Button title={t('batch.sayPieces')} icon="mic" variant="tinted" onPress={() => void mic.start()} block />
      ) : null}
    </Stack>
  );
}

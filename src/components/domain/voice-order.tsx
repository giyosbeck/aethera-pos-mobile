import { useMemo, useState } from 'react';
import type { ImageSourcePropType } from 'react-native';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Chip, Stepper } from '@/components/atoms/controls';
import { Input } from '@/components/atoms/input';
import { DishThumb } from '@/components/atoms/photo';
import { LiveMic } from '@/components/domain/live-mic';
import { Banner } from '@/components/molecules/banner';
import { Sheet } from '@/components/molecules/sheet';
import { Box, Row, Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import type { CartLine } from '@/data/cart';
import type { MenuItem } from '@/data/contract';
import { micAllowed, speechEngine } from '@/data/voice/engine';
import { parseOrder, type VoiceLine } from '@/data/voice/parse';
import { useT, type Key } from '@/i18n';
import { usePlain } from '@/theme/plain';

type Mic = 'idle' | 'on' | 'denied';

/** A line can go to the cart once it names one orderable dish and a portion. */
const ready = (line: VoiceLine): line is VoiceLine & { item: MenuItem; portionId: string } =>
  line.item !== null && line.sure && line.portionId !== null && line.item.stopped !== true;

export type VoiceOrderSheetProps = {
  visible: boolean;
  items: MenuItem[];
  /** A dish's photo by id (`menuPhotos`): shown beside a line once it names one dish; absent = no photos. */
  photoOf?: (menuItemId: string) => ImageSourcePropType | null;
  onClose: () => void;
  onAdd: (lines: Omit<CartLine, 'key'>[]) => void;
};

/**
 * Tier 3: voice order. Speak (recognised on the phone, live, Uzbek) or type → the dishes found on the menu → the
 * waiter fixes counts, picks between look-alikes, removes lines → «Savatga qoʻshish». Nothing is sent from here: the
 * cart's usual «Oshxonaga yuborish» sends it.
 */
export function VoiceOrderSheet({ visible, items, photoOf, onClose, onAdd }: VoiceOrderSheetProps) {
  const { t } = useT();
  const [engine] = useState(speechEngine);
  const [text, setText] = useState('');
  const [lines, setLines] = useState<VoiceLine[] | null>(null);
  const [mic, setMic] = useState<Mic>('idle');
  const [problem, setProblem] = useState<Key | null>(null);

  /** Every close starts the next voice order clean. */
  const reset = () => {
    setText('');
    setLines(null);
    setMic('idle');
    setProblem(null);
  };
  const close = () => {
    reset();
    onClose();
  };

  const check = (value: string) => {
    const found = parseOrder(value, items);
    // Nothing clearly on the menu: no list of guesses, back to the mic with «qayta ayting» (owner 2026-12-10).
    setLines(found.length > 0 ? found : null);
    setProblem(found.length > 0 ? null : 'voice.failed');
  };

  const startMic = async () => {
    setProblem(null);
    if (await micAllowed()) setMic('on');
    else {
      setMic('denied');
      setProblem('voice.micDenied');
    }
  };

  const heard = (spoken: string) => {
    setMic('idle');
    const joined = text.trim() === '' ? spoken : `${text.trim()}, ${spoken}`;
    setText(joined);
    check(joined);
  };

  const update = (index: number, change: Partial<VoiceLine>) =>
    setLines((current) => current?.map((l, i) => (i === index ? { ...l, ...change } : l)) ?? null);
  const remove = (index: number) => setLines((current) => current?.filter((_, i) => i !== index) ?? null);

  const toAdd = (lines ?? []).filter(ready);
  const add = () => {
    reset();
    onAdd(
      toAdd.map((l) => {
        const portion = l.item.portions.find((p) => p.id === l.portionId) ?? l.item.portions[0];
        return {
          menuItemId: l.item.id, portionId: portion.id, nameUz: l.item.name_uz, nameRu: l.item.name_ru,
          label: portion.label, price: portion.price, qty: l.qty, comment: '',
        };
      }),
    );
  };

  const footer =
    lines === null ? (
      <Button title={t('voice.check')} icon="check" size="lg" disabled={text.trim() === ''} onPress={() => check(text)} block />
    ) : (
      <Stack gap="sm">
        <Button title={t('voice.add', { n: toAdd.length })} icon="cart" size="lg" disabled={toAdd.length === 0} onPress={add} block />
        <Button title={t('voice.edit')} variant="ghost" onPress={() => setLines(null)} block />
      </Stack>
    );

  return (
    <Sheet visible={visible} title={t('voice.title')} onClose={close} footer={footer}>
      {problem ? <Banner tone="warning" message={t(problem)} /> : null}
      {lines === null ? (
        <Stack gap="md">
          <Text variant="footnote" tone="muted">
            {t('voice.hint')}
          </Text>
          {engine && mic === 'on' ? (
            <LiveMic engine={engine} preview={(spoken) => <OrderPreview text={spoken} items={items} />} onText={heard} onFail={(reason) => { setMic('idle'); setProblem(reason); }} />
          ) : engine && mic === 'idle' ? (
            <Button title={t('voice.speak')} icon="mic" size="lg" variant="tinted" onPress={() => void startMic()} block />
          ) : null}
          <Input
            accessibilityLabel={t('voice.text')}
            placeholder={t('voice.text')}
            value={text}
            onChangeText={setText}
            multiline
            autoCorrect={false}
          />
        </Stack>
      ) : (
        <Stack gap="md">
          {lines.map((line, index) => (
            <VoiceLineEditor
              key={`${index}-${line.heard}`}
              line={line}
              photo={line.item && line.sure ? (photoOf?.(line.item.id) ?? null) : null}
              onChange={(change) => update(index, change)}
              onRemove={() => remove(index)}
            />
          ))}
        </Stack>
      )}
    </Sheet>
  );
}

/** The dishes the words heard so far name, under the live text. */
function OrderPreview({ text, items }: { text: string; items: MenuItem[] }) {
  const { nameOf } = useT();
  const found = useMemo(() => (text === '' ? [] : parseOrder(text, items)), [text, items]);
  return (
    <>
      {found.map((line, index) => (
        <Text key={`${index}-${line.heard}`} variant="headline" tone={line.item && line.sure ? 'default' : 'warning'}>
          {line.item && line.sure ? `${line.qty} × ${nameOf(line.item)}` : `${line.qty} × «${line.heard}» ?`}
        </Text>
      ))}
    </>
  );
}

/** One found dish: name (or, when dishes tie, what was said and the tied dishes to pick from), portion, count; 0 removes it. */
function VoiceLineEditor({
  line,
  photo,
  onChange,
  onRemove,
}: {
  line: VoiceLine;
  photo: ImageSourcePropType | null;
  onChange: (change: Partial<VoiceLine>) => void;
  onRemove: () => void;
}) {
  const { t, sum, nameOf } = useT();
  // On the grey card the unselected portion and the +/− (grey too) do not read as buttons.
  const card = usePlain() ? 'border-2 border-separator bg-surface' : 'bg-surface-sunken';
  const item = line.item;
  const portion = item?.portions.find((p) => p.id === line.portionId);
  const pick = (candidate: MenuItem) => onChange({ item: candidate, portionId: candidate.portions[0]?.id ?? null, sure: true });
  const name = item && line.sure ? nameOf(item) : t('voice.ambiguous', { text: line.heard });
  const text = (
    <Box flex shrink>
      <Text variant="headline">{name}</Text>
      {item && line.sure && portion ? (
        <Text variant="footnote" tone="muted">
          {portion.label} · {sum(portion.price * line.qty)}
        </Text>
      ) : null}
    </Box>
  );
  return (
    <Box radius="lg" p="md" gap="sm" className={ready(line) ? card : 'border-2 border-warning bg-warning/15'}>
      <Row justify="space-between" align="flex-start">
        {photo ? (
          <Row flex shrink gap="md" align="flex-start">
            <DishThumb source={photo} label={name} />
            {text}
          </Row>
        ) : (
          text
        )}
        {item?.stopped ? <Badge label={t('menu.stopped')} tone="danger" /> : null}
      </Row>
      {!line.sure && line.candidates.length > 0 ? (
        <Row wrap gap="sm">
          {line.candidates.map((c) => (
            <Chip key={c.id} label={nameOf(c)} onPress={() => pick(c)} />
          ))}
        </Row>
      ) : null}
      {item && line.sure && item.portions.length > 1 ? (
        <Row wrap gap="sm">
          {item.portions.map((p) => (
            <Chip key={p.id} label={`${p.label} · ${sum(p.price)}`} selected={p.id === line.portionId} onPress={() => onChange({ portionId: p.id })} />
          ))}
        </Row>
      ) : null}
      <Stepper value={line.qty} min={0} onChange={(n) => (n === 0 ? onRemove() : onChange({ qty: n }))} label={t('menu.qty')} />
    </Box>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Linking, type ImageSourcePropType } from 'react-native';

import { Badge } from '@/components/atoms/badge';
import { Button } from '@/components/atoms/button';
import { Chip, Stepper } from '@/components/atoms/controls';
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

/** `asking`: the phone is asked for its microphone; `idle`: nothing was understood, the next press speaks again. */
type Mic = 'asking' | 'on' | 'idle' | 'denied';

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
 * Tier 3: voice order. Opens listening (recognised on the phone, live, Uzbek) → the dishes found on the menu → the waiter
 * fixes counts, picks between look-alikes, removes lines → «Savatga qoʻshish». Nothing is sent from here: the cart's
 * usual «Oshxonaga yuborish» sends it. Speaking only (owner 2026-12-29: «prosta gapirish turadi»): what the voice did
 * not find is on the menu behind this sheet, with its search.
 */
export function VoiceOrderSheet({ visible, items, photoOf, onClose, onAdd }: VoiceOrderSheetProps) {
  const { t } = useT();
  const [engine] = useState(speechEngine);
  const [lines, setLines] = useState<VoiceLine[] | null>(null);
  const [mic, setMic] = useState<Mic>('asking');
  const [problem, setProblem] = useState<Key | null>(null);
  /** Goes up with every «Gapirish»: the microphone is asked for anew. */
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    if (!visible || engine === null) return undefined;
    // An answer that comes after the sheet closed must not turn the microphone on.
    let current = true;
    void micAllowed().then((allowed) => {
      if (!current) return;
      setMic(allowed ? 'on' : 'denied');
      if (!allowed) setProblem('voice.micDenied');
    });
    return () => {
      current = false;
    };
  }, [visible, engine, turn]);

  /** Every close starts the next voice order clean. */
  const reset = () => {
    setLines(null);
    setMic('asking');
    setProblem(null);
  };
  const close = () => {
    reset();
    onClose();
  };
  const speak = () => {
    setProblem(null);
    setMic('asking');
    setTurn((n) => n + 1);
  };

  /** Each time only what was said this time: words not understood before must not come back with the next try. */
  const heard = (spoken: string) => {
    const found = parseOrder(spoken, items);
    setMic('idle');
    // Nothing clearly on the menu: no list of guesses, the mic again with «qayta ayting» (owner 2026-12-10).
    setLines(found.length > 0 ? found : null);
    setProblem(found.length > 0 ? null : 'voice.failed');
  };

  const update = (index: number, change: Partial<VoiceLine>) =>
    setLines((current) => current?.map((l, i) => (i === index ? { ...l, ...change } : l)) ?? null);
  /** The last line removed: back to the mic, never an empty list. */
  const remove = (index: number) =>
    setLines((current) => {
      const left = current?.filter((_, i) => i !== index) ?? [];
      return left.length > 0 ? left : null;
    });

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
    lines === null ? undefined : (
      <Button title={t('voice.add', { n: toAdd.length })} icon="cart" size="lg" disabled={toAdd.length === 0} onPress={add} block />
    );

  return (
    <Sheet visible={visible} title={t('voice.title')} onClose={close} footer={footer}>
      {problem ? <Banner tone="warning" message={t(problem)} /> : null}
      {lines !== null ? (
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
      ) : engine && mic === 'on' ? (
        <LiveMic
          engine={engine}
          preview={(spoken) => <OrderPreview text={spoken} items={items} />}
          onText={heard}
          onFail={(reason) => {
            setMic(reason === 'voice.micDenied' ? 'denied' : 'idle');
            setProblem(reason);
          }}
        />
      ) : mic === 'asking' ? (
        <Button title={t('voice.starting')} icon="mic" size="lg" variant="destructive" loading onPress={() => undefined} block />
      ) : (
        <Stack gap="sm">
          {mic === 'denied' ? (
            <Button title={t('voice.openSettings')} icon="settings" size="lg" onPress={() => void Linking.openSettings().catch(() => undefined)} block />
          ) : null}
          <Button title={t('voice.speak')} icon="mic" size="lg" variant={mic === 'denied' ? 'secondary' : 'primary'} onPress={speak} block />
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
  // White under the choices: on a grey or amber card the unselected portion and the +/− (grey too) do not read as buttons.
  return (
    <Box radius="lg" p="md" gap="sm" className={`border-2 bg-surface ${ready(line) ? 'border-separator' : 'border-warning'}`}>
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
            <Chip key={p.id} wrap label={`${p.label} · ${sum(p.price)}`} selected={p.id === line.portionId} onPress={() => onChange({ portionId: p.id })} />
          ))}
        </Row>
      ) : null}
      <Stepper value={line.qty} min={0} onChange={(n) => (n === 0 ? onRemove() : onChange({ qty: n }))} label={t('menu.qty')} />
    </Box>
  );
}

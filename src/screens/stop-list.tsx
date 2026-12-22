import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';

import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { DishThumb } from '@/components/atoms/photo';
import { Banner } from '@/components/molecules/banner';
import { SectionTitle } from '@/components/molecules/basics';
import { Box, Row } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { keys } from '@/data/api';
import type { MenuItem } from '@/data/contract';
import { fold, hasStopList } from '@/data/menu';
import { menuPhotos } from '@/data/menu-photo';
import { useSession } from '@/data/session';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/** Dishes the kassa has switched on (orderable or only stop-listed); the admin's own «off» ones are not listed. */
const listed = (item: MenuItem) => item.portions.length > 0 && (item.active || item.stopped === true);

/**
 * Stop-list (kassa 0.1.3): the kitchen, the manager or the director marks a dish sold out — waiters see it greyed
 * within seconds (`menu.updated`) — and switches it back on. Sold-out dishes are listed first.
 */
export default function StopListScreen() {
  const { t, nameOf } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { api, saved } = useSession();
  const [query, setQuery] = useState('');
  const menu = useQuery({ queryKey: keys.menu, queryFn: api.menu, staleTime: 10_000 });
  const photoOf = useMemo(() => menuPhotos(menu.data, saved), [menu.data, saved]);

  const toggle = useMutation({
    mutationFn: (item: MenuItem) => api.setStopped(item.id, item.stopped !== true),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.menu }),
  });

  const sections = useMemo(() => {
    const q = fold(query.trim());
    return (menu.data?.categories ?? [])
      .slice()
      .sort((a, b) => a.sort - b.sort)
      .map((c) => ({
        category: c,
        items: c.items
          .filter(listed)
          .filter((i) => q === '' || fold(i.name_uz).includes(q) || fold(i.name_ru).includes(q))
          .sort((a, b) => Number(b.stopped === true) - Number(a.stopped === true)),
      }))
      .filter((s) => s.items.length > 0);
  }, [menu.data, query]);

  return (
    <Screen
      title={t('stop.title')}
      onBack={() => router.back()}
      toolbar={
        <Box px="lg">
          <Input accessibilityLabel={t('menu.search')} placeholder={t('menu.search')} value={query} onChangeText={setQuery} autoCorrect={false} />
        </Box>
      }
    >
      {menu.error ? <Banner tone="danger" message={messageOf(menu.error, t)} /> : null}
      {toggle.error ? <Banner tone="danger" message={messageOf(toggle.error, t)} /> : null}
      {menu.data && !hasStopList(menu.data) ? <Banner tone="warning" message={t('stop.unsupported')} /> : null}
      <Text variant="footnote" tone="muted">
        {t('stop.hint')}
      </Text>
      {sections.map(({ category, items }) => (
        <Box key={category.id} gap="sm">
          <SectionTitle title={nameOf(category)} />
          {items.map((item) => {
            const stopped = item.stopped === true;
            return (
              <Row key={item.id} gap="md" className={`min-h-control rounded-lg px-lg py-sm ${stopped ? 'bg-danger/15' : 'bg-surface'}`}>
                <DishThumb source={photoOf(item.id)} label={nameOf(item)} />
                <Box flex shrink>
                  <Text variant="headline" strike={stopped}>
                    {nameOf(item)}
                  </Text>
                  <Text variant="footnote" tone={stopped ? 'danger' : 'muted'}>
                    {stopped ? t('menu.stopped') : t('stop.available')}
                  </Text>
                </Box>
                <Button
                  title={stopped ? t('stop.resume') : t('stop.stop')}
                  size="sm"
                  variant={stopped ? 'success' : 'destructive'}
                  loading={toggle.isPending && toggle.variables?.id === item.id}
                  disabled={!menu.data || !hasStopList(menu.data)}
                  onPress={() => toggle.mutate(item)}
                />
              </Row>
            );
          })}
        </Box>
      ))}
    </Screen>
  );
}

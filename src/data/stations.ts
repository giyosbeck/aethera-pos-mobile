import { useQuery } from '@tanstack/react-query';

import { useT, type Key } from '@/i18n';
import { uz } from '@/i18n/dictionary';

import { keys } from './api';
import type { StationInfo } from './contract';
import { useSession } from './session';

/** Kassa 0.1.2 has no `/v1/stations` (and no salat station): these are the ones it knows. */
export const FALLBACK_STATIONS: StationInfo[] = ['oshxona', 'kabob', 'tandir', 'bar'].map((id) => ({ id, name_uz: '', name_ru: '' }));

/** The kassa's stations with their names in the app's language (the kassa's own names first, then ours). */
export function useStations() {
  const { t, locale } = useT();
  const { api } = useSession();
  const stations = useQuery({ queryKey: keys.stations, queryFn: api.stations, retry: false, staleTime: 10 * 60_000 });
  const list = stations.data?.stations ?? FALLBACK_STATIONS;
  const label = (station: StationInfo) => {
    const fromKassa = locale === 'ru' ? station.name_ru : station.name_uz;
    const key = `station.${station.id}`;
    return fromKassa || (key in uz ? t(key as Key) : station.id);
  };
  const nameOf = (id: string) => label(list.find((s) => s.id === id) ?? { id, name_uz: '', name_ru: '' });
  return { list, label, nameOf };
}

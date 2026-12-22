import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Banner } from '@/components/molecules/banner';
import { Card, EmptyState } from '@/components/molecules/basics';
import { Text } from '@/components/primitives/text';
import { Screen } from '@/components/templates/screen';
import { AUDIT_ACTIONS, type AuditRow } from '@/data/cloud-home';
import { clock } from '@/data/sales';
import { useCloud } from '@/data/use-cloud';
import { useT } from '@/i18n';
import { messageOf } from '@/i18n/errors';

/** «18.12.2026 19:55» before today, «19:55» today (the phone's day, as the kassa's). */
const when = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const today = new Date();
  const same = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
  return same ? clock(iso) : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} ${clock(iso)}`;
};

/** «Jurnal» (super admin, as in the Mini App): the cloud's last 100 actions — who did what, newest first. */
export default function JournalScreen() {
  const { t } = useT();
  const router = useRouter();
  const cloud = useCloud();
  const allowed = cloud?.remote.user.role === 'superadmin';
  const audit = useQuery({ queryKey: ['home', 'audit'], queryFn: () => cloud?.home.audit() ?? [], enabled: allowed });
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    void audit.refetch().finally(() => setRefreshing(false));
  };
  const label = (row: AuditRow) => {
    const key = AUDIT_ACTIONS[row.action as keyof typeof AUDIT_ACTIONS];
    const action = key ? t(key) : row.action;
    return row.details.length > 0 ? `${action} — ${row.details.join(', ')}` : action;
  };

  return (
    <Screen title={t('home.journal')} subtitle={t('journal.subtitle')} onBack={() => router.back()} onRefresh={allowed ? refresh : undefined} refreshing={refreshing}>
      {!allowed ? <EmptyState icon="receipt" message={t('owners.onlySuperadmin')} /> : null}
      {audit.error ? <Banner tone="danger" message={messageOf(audit.error, t)} /> : null}
      {audit.data && audit.data.length === 0 ? <EmptyState icon="receipt" message={t('journal.empty')} /> : null}
      {(audit.data ?? []).map((row) => (
        <Card key={row.id}>
          <Text variant="subhead">{label(row)}</Text>
          <Text variant="footnote" tone="muted">
            {[when(row.at), row.actor ?? '—', row.impersonator ? t('journal.via', { name: row.impersonator }) : null].filter(Boolean).join(' · ')}
          </Text>
        </Card>
      ))}
    </Screen>
  );
}

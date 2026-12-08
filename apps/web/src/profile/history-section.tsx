import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SectionCard } from '../components/section-card';
import { ErrorState, LoadingState } from '../components/states';
import { formatDate } from '../missions/format';
import { Pager } from './pager';
import { useMissionHistory } from './queries';

const PAGE_SIZE = 10;

/**
 * Historial de misiones (RF-809, boceto 15): solo lectura, las misiones cerradas en las que el coordinador confirmó la participación
 * (RN-19). Lo calcula el servidor; aquí solo se pinta. Con `userId`, el de esa persona en su ficha de administración.
 */
export function HistorySection({ userId }: { userId?: string }) {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(1);
  const history = useMissionHistory(userId, page, PAGE_SIZE);
  const data = history.data;
  return (
    <SectionCard title={t(userId ? 'admin.history.title' : 'profile.history.title')} icon="clock">
      <p className="form-note">{t(userId ? 'admin.history.intro' : 'profile.history.intro')}</p>
      {history.isPending && <LoadingState />}
      {history.isError && <ErrorState error={history.error} onRetry={() => void history.refetch()} />}
      {data && data.items.length === 0 && <p className="form-note">{t('profile.history.empty')}</p>}
      {data && data.items.length > 0 && (
        <>
          <ul className="history-list" aria-busy={history.isFetching}>
            {data.items.map((item) => (
              <li key={item.missionId} className="history-item">
                <p className="history-action">{item.missionName}</p>
                <p className="history-meta">
                  {t('profile.history.dates', {
                    from: item.activatedAt ? formatDate(item.activatedAt, i18n.language) : t('profile.history.activatedUnknown'),
                    to: formatDate(item.closedAt, i18n.language),
                  })}{' '}
                  · {item.team ? t('profile.history.team', { name: item.team.name, locality: item.team.locality }) : t('profile.history.noTeam')}
                </p>
              </li>
            ))}
          </ul>
          <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </SectionCard>
  );
}

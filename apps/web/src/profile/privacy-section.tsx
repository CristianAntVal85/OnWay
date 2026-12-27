import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { personLabel } from '../components/person-label';
import { SectionCard } from '../components/section-card';
import { ErrorState, LoadingState } from '../components/states';
import { useDemoMode } from '../demo/demo-mode';
import { DemoRestrictedNote } from '../demo/demo-restricted';
import { saveBlob } from '../library/download';
import { formatDateTime } from '../missions/format';
import { DeleteDataDialog } from './delete-data-dialog';
import { Pager } from './pager';
import { useExportMyData, useMyAccessLog } from './queries';

const PAGE_SIZE = 10;

/**
 * «Mis datos y privacidad» (RF-812, boceto 15): quién ha accedido a mis datos sensibles o a mis certificados (por alias y rol, D-P2),
 * descargar todo lo que se guarda de mí (D-P3) y eliminar mis datos (INV-22).
 */
export function PrivacySection() {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState(false);
  const log = useMyAccessLog(page, PAGE_SIZE);
  const download = useExportMyData();
  const demo = useDemoMode();
  const data = log.data;

  const onDownload = () => {
    if (download.isPending) return;
    download.mutate(undefined, { onSuccess: (blob) => saveBlob(blob, 'onway-mis-datos.json') });
  };

  return (
    <SectionCard title={t('profile.privacy.title')} icon="shield">
      <p className="form-note">{t('profile.privacy.intro')}</p>

      <h3 className="section-subtitle">{t('profile.privacy.accessTitle')}</h3>
      {log.isPending && <LoadingState />}
      {log.isError && <ErrorState error={log.error} onRetry={() => void log.refetch()} />}
      {data && data.items.length === 0 && <p className="form-note">{t('profile.privacy.accessEmpty')}</p>}
      {data && data.items.length > 0 && (
        <>
          <ul className="history-list" aria-busy={log.isFetching}>
            {data.items.map((item, index) => (
              <li key={`${item.occurredAt}-${index}`} className="history-item">
                <p className="history-action">{t(`profile.privacy.actions.${item.action}`)}</p>
                <p className="history-meta">
                  <time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt, i18n.language)}</time> ·{' '}
                  {t('profile.privacy.accessLine', {
                    who: item.actor ? personLabel(item.actor, t) : t('missionDetail.history.system'),
                    role: t(`profile.privacy.roles.${item.actorRole ?? 'unknown'}`),
                  })}
                </p>
              </li>
            ))}
          </ul>
          <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}

      <div className="privacy-actions">
        <div>
          <button type="button" className="button button-secondary" aria-disabled={download.isPending} onClick={onDownload}>
            {download.isPending ? t('profile.privacy.downloading') : t('profile.privacy.download')}
          </button>
          <p className="form-note">{t('profile.privacy.downloadHint')}</p>
          <div role="alert" className="form-alert">
            {download.isError && <p>{t('profile.privacy.downloadFailed')}</p>}
          </div>
        </div>
        <div>
          {demo ? (
            <DemoRestrictedNote />
          ) : (
            <button type="button" className="button button-secondary" onClick={() => setDeleting(true)}>
              {t('profile.privacy.delete')}
            </button>
          )}
        </div>
      </div>
      {deleting && <DeleteDataDialog onClose={() => setDeleting(false)} />}
    </SectionCard>
  );
}

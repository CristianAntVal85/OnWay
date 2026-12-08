import { useTranslation } from 'react-i18next';

/** Anterior / página N de M / siguiente, solo si hay más de una página. Los botones no se desactivan: `aria-disabled` conserva el foco. */
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const { t } = useTranslation();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="pager" aria-label={t('missions.pagination.label')}>
      <button type="button" className="button button-secondary" aria-disabled={page <= 1} onClick={() => page > 1 && onPage(page - 1)}>
        {t('missions.pagination.previous')}
      </button>
      <span>{t('missions.pagination.page', { page, pages })}</span>
      <button type="button" className="button button-secondary" aria-disabled={page >= pages} onClick={() => page < pages && onPage(page + 1)}>
        {t('missions.pagination.next')}
      </button>
    </nav>
  );
}

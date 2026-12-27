import { useTranslation } from 'react-i18next';

/** Aviso permanente (R-03, R-10): no sirve para rescates reales ni para datos reales. En todas las vistas, con y sin sesión. */
export function UseNotice() {
  const { t } = useTranslation();
  return (
    <p className="use-notice" role="note">
      {t('app.useNotice')}
    </p>
  );
}

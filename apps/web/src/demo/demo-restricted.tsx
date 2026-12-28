import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AuthFrame } from '../components/auth-frame';
import { usePageTitle } from '../components/use-page-title';
import { PATHS } from '../nav/navigation';
import { useDemoMode } from './demo-mode';

/** Explica, en el sitio de la acción, por qué no se puede hacer en la demostración. */
export function DemoRestrictedNote() {
  const { t } = useTranslation();
  return <p className="form-note demo-restricted">{t('errors.DEMO_RESTRICTED')}</p>;
}

function DemoRestrictedView({ title }: { title: string }) {
  const { t } = useTranslation();
  usePageTitle(title);
  return (
    <>
      <h1>{title}</h1>
      <DemoRestrictedNote />
      <Link className="button button-primary" to={PATHS.login}>
        {t('recovery.backToLogin')}
      </Link>
    </>
  );
}

/** Vista pública (registro, recuperar contraseña) que la demostración desactiva: en su lugar, el motivo y la vuelta al acceso. */
export function DemoGatedAuthPage({ title, children }: { title: string; children: ReactNode }) {
  const demo = useDemoMode();
  return <AuthFrame>{demo ? <DemoRestrictedView title={title} /> : children}</AuthFrame>;
}

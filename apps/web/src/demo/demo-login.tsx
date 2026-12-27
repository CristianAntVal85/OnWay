import { useTranslation } from 'react-i18next';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demo-mode';

/** Acceso de un clic (S7): una cuenta compartida por rol. Entra por el mismo `login` que el formulario. */
export function DemoLogin({ busy, onEnter }: { busy: boolean; onEnter: (input: { email: string; password: string }) => void }) {
  const { t } = useTranslation();
  return (
    <section className="demo-login" aria-labelledby="demo-login-title">
      <h2 id="demo-login-title">{t('demo.enterTitle')}</h2>
      <p className="form-note">{t('demo.enterIntro')}</p>
      <div className="demo-login-buttons">
        {DEMO_ACCOUNTS.map(({ role, email }) => (
          <button key={role} type="button" className="button button-primary button-block" aria-disabled={busy} onClick={() => !busy && onEnter({ email, password: DEMO_PASSWORD })}>
            {t(`demo.enterAs.${role}`)}
          </button>
        ))}
      </div>
    </section>
  );
}

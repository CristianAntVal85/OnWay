import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@onway/contracts/client';
import { Dialog } from '../components/dialog';
import { TextField } from '../components/text-field';
import { errorMessage } from '../i18n/error-message';
import { useDataDeleted } from '../session/session';
import { useDeleteMyData } from './queries';

const WORD = 'ELIMINAR';

/**
 * «Eliminar mis datos» (RF-812, INV-22, doc 03 §8.10): dice qué se borra y qué queda anonimizado, pide la contraseña y escribir
 * ELIMINAR. El foco empieza en «Cancelar» (es irreversible). Al terminar, la sesión ya no existe y el acceso explica por qué.
 */
export function DeleteDataDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const remove = useDeleteMyData();
  const done = useDataDeleted();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  const wrongPassword = remove.error instanceof ApiError && remove.error.code === 'INVALID_CREDENTIALS';
  const passwordError = errors.password ?? (wrongPassword ? errorMessage(t, remove.error) : null);
  const otherError = remove.isError && !wrongPassword ? errorMessage(t, remove.error) : null;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (remove.isPending) return;
    const next: typeof errors = {};
    if (!password) next.password = t('profile.privacy.passwordRequired');
    if (confirm !== WORD) next.confirm = t('profile.privacy.confirmMismatch');
    setErrors(next);
    if (next.password) return passwordRef.current?.focus();
    if (next.confirm) return confirmRef.current?.focus();
    remove.mutate(
      { password, confirm: WORD },
      {
        onSuccess: done,
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') passwordRef.current?.focus();
        },
      },
    );
  };

  return (
    <Dialog
      title={t('profile.privacy.deleteTitle')}
      description={
        <>
          <p>{t('profile.privacy.deleteBody')}</p>
          <p>{t('profile.privacy.deleteKeeps')}</p>
        </>
      }
      onClose={() => !remove.isPending && onClose()}
    >
      <form noValidate onSubmit={onSubmit}>
        <TextField
          id="delete-password"
          type="password"
          autoComplete="current-password"
          required
          label={t('profile.privacy.password')}
          value={password}
          inputRef={passwordRef}
          error={passwordError}
          onChange={(event) => {
            setPassword(event.target.value);
            setErrors((current) => ({ ...current, password: undefined }));
          }}
        />
        <TextField
          id="delete-confirm"
          required
          autoComplete="off"
          spellCheck={false}
          label={t('profile.privacy.confirmLabel')}
          value={confirm}
          inputRef={confirmRef}
          error={errors.confirm ?? null}
          onChange={(event) => {
            setConfirm(event.target.value);
            setErrors((current) => ({ ...current, confirm: undefined }));
          }}
        />
        <div role="alert" className="form-alert">
          {otherError && <p>{otherError}</p>}
        </div>
        <div className="dialog-actions">
          <button type="submit" className="button button-primary" aria-disabled={remove.isPending}>
            {remove.isPending ? t('profile.privacy.deleting') : t('profile.privacy.deleteSubmit')}
          </button>
          <button type="button" data-autofocus className="button button-secondary" disabled={remove.isPending} onClick={onClose}>
            {t('profile.privacy.cancel')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

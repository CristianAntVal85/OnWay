import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, type OperationOutput } from '@onway/contracts/client';
import { Dialog } from '../components/dialog';
import { errorMessage } from '../i18n/error-message';
import { addressText } from '../profile/profile-view';
import { useReadUserSensitive } from './queries';

type SensitiveRead = OperationOutput<'readUserSensitive'>;

/**
 * «Ver datos sensibles» (RF-810, INV-19, boceto 13): primero avisa de que la consulta queda registrada; al confirmar, enseña documento
 * y dirección completos. No pasan por la caché de consultas: viven en la mutación de este diálogo y desaparecen al cerrarlo.
 */
export function SensitiveDialog({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'es';
  const read = useReadUserSensitive(userId);
  const data: SensitiveRead | undefined = read.data;
  const notFound = read.error instanceof ApiError && read.error.code === 'NOT_FOUND';
  const closeRef = useRef<HTMLButtonElement>(null);
  const done = Boolean(data) || notFound;

  // «Ver los datos» desaparece con la respuesta: el foco pasa a «Cerrar» y no se pierde fuera del diálogo (Escape sigue cerrándolo).
  useEffect(() => {
    if (done) closeRef.current?.focus();
  }, [done]);

  return (
    <Dialog title={t('admin.sensitive.dialogTitle', { name })} description={data ? undefined : <p>{t('admin.sensitive.dialogBody')}</p>} onClose={() => !read.isPending && onClose()}>
      {data && (
        <dl className="facts">
          <div>
            <dt>{t('admin.sensitive.document')}</dt>
            <dd className="sensitive-value">
              {data.document ? `${t(`profile.documentTypes.${data.document.type}`)} · ${data.document.number}` : t('admin.sensitive.noData')}
            </dd>
          </div>
          <div>
            <dt>{t('admin.sensitive.address')}</dt>
            <dd className="sensitive-value">{data.address ? addressText(data.address, locale) : t('admin.sensitive.noData')}</dd>
          </div>
        </dl>
      )}
      {read.isError && (
        <p className="field-error" role="alert">
          {notFound ? t('admin.sensitive.notAvailable') : errorMessage(t, read.error)}
        </p>
      )}
      <div className="dialog-actions">
        {done ? (
          <button ref={closeRef} type="button" className="button button-secondary" onClick={onClose}>
            {t('admin.sensitive.close')}
          </button>
        ) : (
          <>
            <button type="button" className="button button-primary" disabled={read.isPending} onClick={() => read.mutate()}>
              {read.isPending ? t('admin.sensitive.working') : t('admin.sensitive.confirm')}
            </button>
            {/* El foco empieza en «Cancelar»: cada consulta queda registrada y no se hace con un Intro sin pensar. */}
            <button type="button" className="button button-secondary" data-autofocus="" disabled={read.isPending} onClick={onClose}>
              {t('admin.sensitive.cancel')}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

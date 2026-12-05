import { useTranslation } from 'react-i18next';
import { Dialog } from '../components/dialog';

interface Props {
  /** Cuántos aceptados se quitan: es el `expectedCount` que se envía (doc 03 §8.6.7). */
  count: number;
  /** Más de 500: no se podrán volver a aceptar desde el aviso (la selección por ids tiene ese tope). */
  noUndo: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * «Quitar de la misión» (doc 02 §3.7, D-V3, D-V4): confirma con el número de afectados y avisa de que se puede deshacer (vuelven a
 * Aceptado) salvo la marca «participó» de un cierre anterior. Si mientras tanto la cifra cambia, el servidor no quita a nadie (409).
 */
export function RemoveDialog({ count, noUndo, busy, error, onConfirm, onClose }: Props) {
  const { t } = useTranslation();
  return (
    <Dialog
      title={t('volunteers.remove.title')}
      description={
        <>
          <p>{t('volunteers.remove.description', { count })}</p>
          {noUndo && <p className="dialog-warning">{t('volunteers.remove.noUndo')}</p>}
        </>
      }
      onClose={() => !busy && onClose()}
    >
      {error && (
        <div role="alert" className="form-alert">
          <p>{error}</p>
        </div>
      )}
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" data-autofocus onClick={onClose} disabled={busy}>
          {t('volunteers.remove.cancel')}
        </button>
        <button type="button" className="button button-danger" onClick={onConfirm} disabled={busy} aria-busy={busy}>
          {busy ? t('volunteers.actions.working') : t('volunteers.remove.confirm', { count })}
        </button>
      </div>
    </Dialog>
  );
}

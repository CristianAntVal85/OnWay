import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../components/dialog';
import { ErrorState, LoadingState } from '../components/states';
import { useAttendanceCandidates } from './queries';
import { teamsText } from './volunteer-card';
import { personLabel } from '../components/person-label';

export type Attendance = { participationId: string; participated: boolean }[];

interface Props {
  missionId: string;
  busy: boolean;
  error: string | null;
  onConfirm: (attendance: Attendance) => void;
  onCancel: () => void;
}

/**
 * Cerrar la misión confirmando quién participó (RF-208, doc 02 §4.5, boceto 8, INV-27): los aceptados, todos marcados de entrada, con
 * «Marcar todos», «Desmarcar todos» y el resumen en vivo. Se envía la asistencia de todos (los desmarcados en `false`). Sin aceptados, solo
 * pide confirmar. Si alguien fue aceptado mientras tanto (`ATTENDANCE_INCOMPLETE`), la página relee la lista y aquel sale marcado.
 */
export function AttendanceDialog({ missionId, busy, error, onConfirm, onCancel }: Props) {
  const { t } = useTranslation();
  const listId = useId();
  const candidates = useAttendanceCandidates(missionId);
  // Se guardan los desmarcados: quien llegue al releer la lista entra marcado.
  const [unmarked, setUnmarked] = useState<ReadonlySet<string>>(new Set());
  const items = candidates.data?.items ?? [];
  const marked = items.filter((item) => !unmarked.has(item.participationId)).length;

  const toggle = (id: string) =>
    setUnmarked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const confirm = () => {
    if (busy || !candidates.data) return;
    onConfirm(items.map((item) => ({ participationId: item.participationId, participated: !unmarked.has(item.participationId) })));
  };

  const withPeople = items.length > 0;
  return (
    <Dialog
      title={withPeople ? t('volunteers.attendance.title') : t('missionDetail.lifecycle.closeDialog.title')}
      description={
        <>
          <p>{t('missionDetail.lifecycle.closeDialog.body')}</p>
          {candidates.data && !withPeople && <p>{t('missionDetail.lifecycle.closeDialog.noParticipants')}</p>}
          {withPeople && <p className="dialog-warning">{t('volunteers.attendance.notice')}</p>}
        </>
      }
      onClose={() => !busy && onCancel()}
    >
      {candidates.isPending && <LoadingState label={t('volunteers.attendance.loading')} />}
      {candidates.isError && <ErrorState error={candidates.error} onRetry={() => void candidates.refetch()} />}
      {withPeople && (
        <fieldset className="attendance-list" aria-busy={candidates.isFetching}>
          <legend id={listId}>{t('volunteers.attendance.listLabel')}</legend>
          <div className="attendance-tools">
            <button type="button" className="button-link" onClick={() => setUnmarked(new Set())}>
              {t('volunteers.attendance.markAll')}
            </button>
            <button type="button" className="button-link" onClick={() => setUnmarked(new Set(items.map((item) => item.participationId)))}>
              {t('volunteers.attendance.unmarkAll')}
            </button>
          </div>
          <ul>
            {items.map((item) => (
              <li key={item.participationId}>
                <label className="check-row">
                  <input type="checkbox" checked={!unmarked.has(item.participationId)} onChange={() => toggle(item.participationId)} />
                  <span>
                    <span className="attendance-alias">{personLabel(item, t)}</span>
                    <span className="attendance-teams">{teamsText(item.teams, t)}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <p className="selection-count" role="status">
            {t('volunteers.attendance.summary', { count: marked, total: items.length })}
          </p>
        </fieldset>
      )}
      <div role="alert" className="form-alert">
        {error && <p>{error}</p>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button button-primary" aria-disabled={busy || !candidates.data} onClick={confirm}>
          {busy ? t('missionDetail.lifecycle.closing') : t('missionDetail.lifecycle.closeDialog.confirm')}
        </button>
        <button type="button" data-autofocus className="button button-secondary" onClick={onCancel}>
          {t('missionDetail.lifecycle.closeDialog.cancel')}
        </button>
      </div>
    </Dialog>
  );
}

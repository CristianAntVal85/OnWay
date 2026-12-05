import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OperationOutput } from '@onway/contracts/client';
import { Dialog } from '../components/dialog';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { writeFailureMessage } from '../missions/errors';
import { useActiveTeams, useAddMissionTeams } from './queries';

interface Props {
  missionId: string;
  /** Los ya asignados: salen marcados y no se pueden elegir. */
  assigned: ReadonlySet<string>;
  onClose: () => void;
  onDone: (result: OperationOutput<'addMissionTeams'>) => void;
}

/**
 * Asignar equipos a la misión (RF-802, D-V6, D-V7): los equipos activos de la organización. Sus miembros con el perfil completo entran
 * como Aceptados; el resultado dice cuántos entraron y cuántos ya estaban. Quién puede entrar lo decide el servidor.
 */
export function AddTeamsDialog({ missionId, assigned, onClose, onDone }: Props) {
  const { t } = useTranslation();
  const teams = useActiveTeams();
  const add = useAddMissionTeams(missionId);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const items = teams.data?.items ?? [];

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const confirm = () => {
    if (add.isPending || selected.size === 0) return;
    add.mutate([...selected], { onSuccess: onDone });
  };

  return (
    <Dialog title={t('volunteers.addTeams.title')} description={<p>{t('volunteers.addTeams.description')}</p>} onClose={() => !add.isPending && onClose()}>
      {teams.isPending && <LoadingState />}
      {teams.isError && <ErrorState error={teams.error} onRetry={() => void teams.refetch()} />}
      {teams.data && items.length === 0 && <EmptyState>{t('volunteers.addTeams.empty')}</EmptyState>}
      {items.length > 0 && (
        <ul className="picker-list" aria-label={t('volunteers.addTeams.listLabel')}>
          {items.map((team) => {
            const already = assigned.has(team.id);
            const id = `add-team-${team.id}`;
            return (
              <li key={team.id} className="picker-row">
                <input
                  id={id}
                  type="checkbox"
                  className="signup-check"
                  checked={already || selected.has(team.id)}
                  disabled={already}
                  onChange={() => toggle(team.id)}
                  aria-describedby={`${id}-info`}
                />
                <label htmlFor={id} className="signup-info">
                  <span className="signup-name">{t('volunteers.list.team', { name: team.name, locality: team.locality })}</span>
                  <span id={`${id}-info`} className="signup-date">
                    {already ? t('volunteers.addTeams.assigned') : t('volunteers.addTeams.members', { count: team.memberCount })}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <p className="selection-hint" role="status">
        {selected.size === 0 ? t('volunteers.addTeams.hint') : t('volunteers.addTeams.count', { count: selected.size })}
      </p>
      {add.isError && (
        <p className="field-error" role="alert">
          {writeFailureMessage(t, add.error)}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="button button-primary" disabled={add.isPending || selected.size === 0} onClick={confirm}>
          {add.isPending ? t('volunteers.addTeams.working') : t('volunteers.addTeams.confirm')}
        </button>
        <button type="button" className="button button-secondary" disabled={add.isPending} onClick={onClose}>
          {t('volunteers.addTeams.cancel')}
        </button>
      </div>
    </Dialog>
  );
}

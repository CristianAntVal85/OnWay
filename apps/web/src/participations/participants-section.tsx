import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { OperationOutput } from '@onway/contracts/client';
import { Dialog } from '../components/dialog';
import { SectionCard } from '../components/section-card';
import { writeFailureMessage } from '../missions/errors';
import { volunteersPath } from '../nav/navigation';
import { AddParticipantsDialog } from './add-participants-dialog';
import { AddTeamsDialog } from './add-teams-dialog';
import { useRemoveMissionTeam } from './queries';

type Mission = OperationOutput<'getMission'>;
type Team = Mission['teams'][number];

/**
 * «Voluntarios y participantes» en el detalle de la misión (doc 02 §3.7 y §4.4, D-V9): los recuentos, el enlace a la bandeja y los equipos
 * asignados. El coordinador, con la misión abierta (`actions.manageParticipants`), añade equipos o rescatistas sueltos y quita la
 * asignación de un equipo, que pide confirmación y no saca a sus miembros ya aceptados.
 */
export function ParticipantsSection({ mission }: { mission: Mission }) {
  const { t } = useTranslation();
  const canManage = mission.actions.manageParticipants;
  const remove = useRemoveMissionTeam(mission.id);
  const [dialog, setDialog] = useState<'teams' | 'people' | null>(null);
  const [removing, setRemoving] = useState<Team | null>(null);
  const [done, setDone] = useState('');
  const doneRef = useRef<HTMLParagraphElement>(null);

  const announce = (message: string) => {
    setDone(message);
    requestAnimationFrame(() => doneRef.current?.focus());
  };
  const added = (result: { added: number; alreadyPresent: number }) => {
    setDialog(null);
    announce(t('volunteers.section.added', result));
  };
  const confirmRemove = () => {
    if (!removing || remove.isPending) return;
    const team = removing;
    remove.mutate(team.id, {
      onSuccess: () => {
        setRemoving(null);
        announce(t('volunteers.section.teamRemoved', { name: team.name }));
      },
    });
  };

  return (
    <SectionCard
      title={t('volunteers.section.title')}
      icon="team"
      className="detail-people"
      actions={
        canManage && (
          <>
            <button type="button" className="button button-secondary" onClick={() => setDialog('teams')}>
              {t('volunteers.section.addTeams')}
            </button>
            <button type="button" className="button button-secondary" onClick={() => setDialog('people')}>
              {t('volunteers.section.addParticipants')}
            </button>
          </>
        )
      }
    >
      <div role="status" className="notice-slot">
        {done && (
          <p ref={doneRef} className="notice" tabIndex={-1}>
            {done}
          </p>
        )}
      </div>
      <dl className="facts-grid">
        <div>
          <dt>{t('volunteers.section.accepted')}</dt>
          <dd>{mission.participants.accepted}</dd>
        </div>
        <div>
          <dt>{t('volunteers.section.pending')}</dt>
          <dd>{mission.participants.pending}</dd>
        </div>
      </dl>
      <p>
        <Link className="button button-secondary participants-open" to={volunteersPath(mission.id)}>
          {t('volunteers.section.open')}
        </Link>
      </p>

      <h3>{t('volunteers.section.teamsTitle')}</h3>
      {mission.teams.length === 0 ? (
        <p className="form-note">{t('volunteers.section.noTeams')}</p>
      ) : (
        <ul className="mission-teams">
          {mission.teams.map((team) => (
            <li key={team.id}>
              <span>{t('volunteers.list.team', { name: team.name, locality: team.locality })}</span>
              {canManage && (
                <button
                  type="button"
                  className="button-link mission-team-remove"
                  aria-label={t('volunteers.section.removeTeamFor', { name: team.name })}
                  onClick={() => {
                    remove.reset();
                    setRemoving(team);
                  }}
                >
                  {t('volunteers.section.removeTeam')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {dialog === 'teams' && <AddTeamsDialog missionId={mission.id} assigned={new Set(mission.teams.map((team) => team.id))} onClose={() => setDialog(null)} onDone={added} />}
      {dialog === 'people' && <AddParticipantsDialog missionId={mission.id} onClose={() => setDialog(null)} onDone={added} />}
      {removing && (
        <Dialog title={t('volunteers.removeTeam.title')} description={<p>{t('volunteers.removeTeam.body', { name: removing.name })}</p>} onClose={() => !remove.isPending && setRemoving(null)}>
          <div role="alert" className="form-alert">
            {remove.isError && <p>{writeFailureMessage(t, remove.error)}</p>}
          </div>
          <div className="dialog-actions">
            <button type="button" className="button button-primary" disabled={remove.isPending} onClick={confirmRemove}>
              {remove.isPending ? t('volunteers.removeTeam.working') : t('volunteers.removeTeam.confirm')}
            </button>
            <button type="button" data-autofocus className="button button-secondary" disabled={remove.isPending} onClick={() => setRemoving(null)}>
              {t('volunteers.removeTeam.cancel')}
            </button>
          </div>
        </Dialog>
      )}
    </SectionCard>
  );
}

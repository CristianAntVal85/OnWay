import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, type OperationOutput } from '@onway/contracts/client';
import { ErrorState, LoadingState } from '../components/states';
import { formatDate, formatDateTime } from '../missions/format';
import { writeFailureMessage } from '../missions/errors';
import { PopupBlockedError, useOpenCertificate } from '../profile/skills';
import { useBulkParticipations, useParticipationCard } from './queries';

type Card = OperationOutput<'getParticipationCard'>;
type Skill = Card['skills'][number];
type TeamRef = Card['participation']['teams'][number];

const dateOnly = (value: string, locale: string) => formatDate(`${value}T12:00:00Z`, locale);

export const teamsText = (teams: readonly TeamRef[], t: (key: string, options?: Record<string, unknown>) => string) =>
  teams.length === 0 ? t('volunteers.list.noTeam') : teams.map((team) => t('volunteers.list.team', { name: team.name, locality: team.locality })).join(', ');

/** El alias (D-35). El servidor lo garantiza (D-V7); si llegara vacío, un texto genérico y nunca otro dato de la persona. */
export const aliasText = (alias: string, t: (key: string) => string) => (alias.trim() === '' ? t('volunteers.list.noAlias') : alias);

interface Props {
  missionId: string;
  participationId: string;
  /** Solo el coordinador, con la misión abierta, decide desde la ficha (`actions.manageParticipants`). */
  canManage: boolean;
  onClose: () => void;
  /** Tras aceptar o rechazar desde la ficha: el mensaje lo anuncia la página. */
  onDecided: (message: string) => void;
}

/**
 * Ficha del voluntario (doc 02 §3.7, D-35, INV-28): el nombre real (solo aquí), alias, equipos, cursos con su certificado, el contacto
 * mientras la oferta está Pendiente o Aceptada, y su estado en esta misión. Nunca documento, dirección ni historial: el pie lo recuerda.
 * Al abrirse recibe el foco; «Cerrar la ficha» lo devuelve a la fila (lo hace la página).
 */
export function VolunteerCard({ missionId, participationId, canManage, onClose, onDecided }: Props) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'es';
  const card = useParticipationCard(missionId, participationId);
  const bulk = useBulkParticipations(missionId);
  const open = useOpenCertificate();
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
    setFailure(null);
    setNotice('');
  }, [participationId]);

  const openCertificate = (skill: Skill) => {
    setNotice('');
    setOpeningId(skill.id);
    open.mutate(skill.id, {
      onError: (error) => setNotice(error instanceof PopupBlockedError ? t('profile.skills.popupBlocked') : t('profile.skills.openFailed')),
      onSettled: () => setOpeningId(null),
    });
  };

  const decide = (action: 'accept' | 'reject', alias: string) => {
    setFailure(null);
    bulk.mutate(
      { action, selection: { mode: 'ids', ids: [participationId] } },
      {
        onSuccess: (result) => {
          if (result.affected === 0) setFailure(t('volunteers.result.stale'));
          else onDecided(t(action === 'accept' ? 'volunteers.card.accepted' : 'volunteers.card.rejected', { alias }));
        },
        onError: (error) => setFailure(writeFailureMessage(t, error)),
      },
    );
  };

  const header = (
    <div className="volunteer-card-head">
      <h2 ref={headingRef} tabIndex={-1}>
        {card.data ? card.data.fullName : t('volunteers.card.title')}
      </h2>
      <button type="button" className="button button-secondary" onClick={onClose}>
        {t('volunteers.card.close')}
      </button>
    </div>
  );

  if (card.isPending)
    return (
      <aside className="volunteer-card" aria-label={t('volunteers.card.title')}>
        {header}
        <LoadingState label={t('volunteers.card.loading')} />
      </aside>
    );
  if (card.isError) {
    const gone = card.error instanceof ApiError && card.error.code === 'NOT_FOUND';
    return (
      <aside className="volunteer-card" aria-label={t('volunteers.card.title')}>
        {header}
        {gone ? (
          <p className="notice" role="alert">
            {t('volunteers.card.gone')}
          </p>
        ) : (
          <ErrorState error={card.error} onRetry={() => void card.refetch()} />
        )}
      </aside>
    );
  }

  const { participation, skills, contact } = card.data;
  return (
    <aside className="volunteer-card" aria-label={t('volunteers.card.title')}>
      {header}
      <dl className="facts-grid">
        <div>
          <dt>{t('volunteers.card.alias')}</dt>
          <dd>{aliasText(participation.alias, t)}</dd>
        </div>
        <div>
          <dt>{t('volunteers.card.teams')}</dt>
          <dd>{teamsText(participation.teams, t)}</dd>
        </div>
        <div>
          <dt>{t('volunteers.card.status')}</dt>
          <dd>{t(`myMissions.participation.status.${participation.status}`)}</dd>
        </div>
        <div>
          <dt>{t('volunteers.card.origin')}</dt>
          <dd>{t(`volunteers.list.origin.${participation.origin}`)}</dd>
        </div>
        {participation.offeredAt && (
          <div>
            <dt>{t('volunteers.card.offeredAt')}</dt>
            <dd>{formatDateTime(participation.offeredAt, locale)}</dd>
          </div>
        )}
      </dl>

      <h3>{t('volunteers.card.contact')}</h3>
      {contact ? (
        <dl className="facts-grid">
          <div>
            <dt>{t('volunteers.card.phone')}</dt>
            <dd>
              <a href={`tel:${contact.phone.replace(/\s+/g, '')}`}>{contact.phone}</a>
            </dd>
          </div>
          <div>
            <dt>{t('volunteers.card.email')}</dt>
            <dd>
              <a href={`mailto:${contact.email}`} aria-label={contact.email}>
                {/* Si no cabe, se parte antes de la arroba y no en mitad del dominio. */}
                {contact.email.split('@')[0]}
                <wbr />@{contact.email.split('@').slice(1).join('@')}
              </a>
            </dd>
          </div>
        </dl>
      ) : (
        <p className="form-note">{t('volunteers.card.noContact')}</p>
      )}

      <h3>{t('volunteers.card.skills')}</h3>
      <div role="status" className="notice-slot">
        {notice && <p className="notice">{notice}</p>}
      </div>
      {skills.length === 0 ? (
        <p className="form-note">{t('volunteers.card.noSkills')}</p>
      ) : (
        <ul className="skill-list">
          {skills.map((skill) => (
            <li key={skill.id} className="skill-item">
              <div className="skill-main">
                <p className="skill-name">{skill.name}</p>
                <p className="skill-meta">
                  <span className="skill-kind">{t(`profile.skills.kind.${skill.kind}`)}</span>
                  {skill.issuer && <span>{t('profile.skills.issuer', { issuer: skill.issuer })}</span>}
                  {skill.issuedOn && <span>{t('profile.skills.issuedOn', { date: dateOnly(skill.issuedOn, locale) })}</span>}
                  {skill.expiresOn && <span>{t('profile.skills.expiresOn', { date: dateOnly(skill.expiresOn, locale) })}</span>}
                </p>
              </div>
              {skill.hasCertificate && (
                <div className="point-row-actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    aria-label={t('profile.skills.openFor', { name: skill.name })}
                    disabled={openingId === skill.id}
                    onClick={() => openCertificate(skill)}
                  >
                    {t('profile.skills.openCertificate')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {canManage && participation.status === 'pending' && (
        <div className="lifecycle-actions volunteer-card-actions">
          <button type="button" className="button button-primary" disabled={bulk.isPending} onClick={() => decide('accept', aliasText(participation.alias, t))}>
            {bulk.isPending ? t('volunteers.card.working') : t('volunteers.card.accept')}
          </button>
          <button type="button" className="button button-secondary" disabled={bulk.isPending} onClick={() => decide('reject', aliasText(participation.alias, t))}>
            {t('volunteers.card.reject')}
          </button>
        </div>
      )}
      {failure && (
        <div role="alert" className="form-alert">
          <p>{failure}</p>
        </div>
      )}

      <p className="volunteer-card-footer">{t('volunteers.card.footer')}</p>
    </aside>
  );
}

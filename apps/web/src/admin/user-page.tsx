import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ApiError, type OperationOutput } from '@onway/contracts/client';
import { PageHeader } from '../components/page-header';
import { SectionCard } from '../components/section-card';
import { ErrorState, LoadingState } from '../components/states';
import { usePageTitle } from '../components/use-page-title';
import { useDemoMode } from '../demo/demo-mode';
import { DemoRestrictedNote } from '../demo/demo-restricted';
import { formatDate, formatDateTime } from '../missions/format';
import { landingPath, PATHS } from '../nav/navigation';
import { HistorySection } from '../profile/history-section';
import { PopupBlockedError, useOpenCertificate } from '../profile/skills';
import { useCurrentUser, useRefreshSelf, useSelfDisabled } from '../session/session';
import { useUser } from './queries';
import { SensitiveDialog } from './sensitive-dialog';
import { ChangeRoleDialog, DisableDialog, ReactivateDialog, type Role } from './user-dialogs';
import { ROLE_LABEL } from './users-section';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Skill = OperationOutput<'getUser'>['skills'][number];

/** Una fecha sin hora («2026-03-01») se escribe como la del idioma, sin pasarla por la zona horaria. */
const dateOnly = (value: string, locale: string) => formatDate(`${value}T12:00:00Z`, locale);

/**
 * Ficha de una persona de la organización (RF-813, RF-808, D-U7, doc 06 §7.1): contacto, rol y estado, cursos y habilidades con su
 * certificado, y equipos en solo lectura. Documento y dirección solo salen por la lectura auditada, «Ver datos sensibles» (RF-810,
 * INV-19), y de un rescatista, igual que su historial de misiones (RF-809). «Abrir certificado» también queda registrado (INV-26). La vuelta a la lista conserva sus filtros (`state.from`, la búsqueda de la dirección).
 */
export function UserPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'es';
  const { userId = '' } = useParams();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '';
  const back = { to: `${PATHS.admin}${from}`, label: t('admin.user.back') };
  const validId = UUID.test(userId);
  const me = useCurrentUser();
  const demo = useDemoMode();
  const navigate = useNavigate();
  const refreshSelf = useRefreshSelf();
  const selfDisabled = useSelfDisabled();
  const person = useUser(userId, validId);
  const open = useOpenCertificate();
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState<'role' | 'disable' | 'reactivate' | 'sensitive' | null>(null);
  const [done, setDone] = useState('');
  const [focusDone, setFocusDone] = useState(0);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const openDialog = (next: 'role' | 'disable' | 'reactivate' | 'sensitive') => {
    setDone('');
    setDialog(next);
  };
  usePageTitle(person.data?.displayName ?? t('admin.users.title'));

  // Desactivar o reactivar cambia el botón que abrió el diálogo y ya no existe: el foco pasa al aviso del resultado.
  useEffect(() => {
    if (focusDone > 0) doneRef.current?.focus();
  }, [focusDone]);

  if (validId && person.isPending) return <LoadingState label={t('admin.user.loading')} />;
  if (!validId || person.isError) {
    const notFound = !validId || (person.error instanceof ApiError && person.error.code === 'NOT_FOUND');
    return (
      <>
        <p>
          <Link className="page-back" to={back.to}>
            {back.label}
          </Link>
        </p>
        {notFound ? (
          <section className="state state-empty" role="alert">
            <h1>{t('admin.user.notFound')}</h1>
          </section>
        ) : (
          <ErrorState error={person.error!} onRetry={() => void person.refetch()} />
        )}
      </>
    );
  }
  const data = person.data!;
  const target = { id: data.userId, name: data.displayName, role: data.role, openMissions: data.hasMissionsAsResponsible, self: data.userId === me.id };

  const openCertificate = (skill: Skill) => {
    setNotice('');
    setOpeningId(skill.id);
    open.mutate(skill.id, {
      onError: (error) => setNotice(error instanceof PopupBlockedError ? t('profile.skills.popupBlocked') : t('profile.skills.openFailed')),
      onSettled: () => setOpeningId(null),
    });
  };

  return (
    <>
      <PageHeader
        title={data.displayName}
        icon="user"
        back={back}
        badges={
          <>
            <span className="status-badge">{t(ROLE_LABEL[data.role])}</span>
            <span className="status-badge" data-signup={data.accountStatus === 'disabled' ? 'rejected' : 'approved'}>
              {t(`admin.users.status.${data.accountStatus}`)}
            </span>
          </>
        }
      />
      <div className="user-sections">
        <SectionCard title={t('admin.user.contact')} icon="user">
          <dl className="facts-grid">
            <div>
              <dt>{t('admin.user.email')}</dt>
              <dd>{data.email}</dd>
            </div>
            <div>
              <dt>{t('admin.user.phone')}</dt>
              <dd>{data.phone ?? t('admin.user.noPhone')}</dd>
            </div>
            <div>
              <dt>{t('admin.user.role')}</dt>
              <dd>{t(ROLE_LABEL[data.role])}</dd>
            </div>
            <div>
              <dt>{t('admin.user.status')}</dt>
              <dd>{t(`admin.users.status.${data.accountStatus}`)}</dd>
            </div>
            <div>
              <dt>{t('admin.user.lastLogin')}</dt>
              <dd>{data.lastLoginAt ? formatDateTime(data.lastLoginAt, locale) : t('admin.user.neverLoggedIn')}</dd>
            </div>
            <div>
              <dt>{t('admin.user.createdAt')}</dt>
              <dd>{formatDateTime(data.createdAt, locale)}</dd>
            </div>
          </dl>
        </SectionCard>

        <SectionCard title={t('admin.user.manage')} icon="shield">
          <div role="status" className="notice-slot">
            {done && (
              <p ref={doneRef} className="notice" tabIndex={-1}>
                {done}
              </p>
            )}
          </div>
          {demo ? (
            <DemoRestrictedNote />
          ) : (
            <div className="point-row-actions">
              <button type="button" className="button button-secondary" onClick={() => openDialog('role')}>
                {t('admin.user.changeRole')}
              </button>
              {data.accountStatus === 'active' ? (
                <button type="button" className="button button-secondary" onClick={() => openDialog('disable')}>
                  {t('admin.user.disable')}
                </button>
              ) : (
                <button type="button" className="button button-secondary" onClick={() => openDialog('reactivate')}>
                  {t('admin.user.reactivate')}
                </button>
              )}
            </div>
          )}
        </SectionCard>

        <SectionCard title={t('admin.user.skills')} icon="document">
          <div role="status" className="notice-slot">
            {notice && <p className="notice">{notice}</p>}
          </div>
          {data.skills.length === 0 ? (
            <p className="form-note">{t('admin.user.noSkills')}</p>
          ) : (
            <>
              <p className="form-note">{t('admin.user.certificateNotice')}</p>
              <ul className="skill-list">
                {data.skills.map((skill) => (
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
            </>
          )}
        </SectionCard>

        <SectionCard title={t('admin.user.teams')} icon="team">
          {data.teams.length === 0 ? (
            <p className="form-note">{t('admin.user.noTeams')}</p>
          ) : (
            <ul className="user-teams">
              {data.teams.map((team) => (
                <li key={team.id}>{t('admin.user.locality', { name: team.name, locality: team.locality })}</li>
              ))}
            </ul>
          )}
        </SectionCard>

        {data.role === 'rescuer' && (
          <SectionCard title={t('admin.sensitive.title')} icon="shield">
            <p className="form-note">{t('admin.sensitive.intro')}</p>
            <div className="point-row-actions">
              <button type="button" className="button button-secondary" onClick={() => openDialog('sensitive')}>
                {t('admin.sensitive.show')}
              </button>
            </div>
          </SectionCard>
        )}
        {data.role === 'rescuer' && <HistorySection userId={data.userId} />}
        <p>
          <Link className="page-back" to={`${PATHS.admin}?audit.user=${data.userId}`}>
            {t('admin.user.auditLink')}
          </Link>
        </p>
      </div>

      {dialog === 'sensitive' && <SensitiveDialog userId={data.userId} name={data.displayName} onClose={() => setDialog(null)} />}
      {dialog === 'role' && (
        <ChangeRoleDialog
          target={target}
          onClose={() => setDialog(null)}
          onDone={(role: Role) => {
            setDialog(null);
            if (target.self) {
              // Pierde Administración: la sesión se refresca y se va a la pantalla del nuevo rol, con el aviso allí.
              void refreshSelf((user) => navigate(landingPath(user), { replace: true, state: { flash: { roleChangedSelf: role } } }));
              return;
            }
            setDone(t('admin.user.done.roleChanged', { role: t(ROLE_LABEL[role]) }));
            setFocusDone((n) => n + 1);
          }}
        />
      )}
      {dialog === 'disable' && (
        <DisableDialog
          target={target}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            if (target.self) {
              // La cuenta propia ya no vale: se cierra la sesión y el acceso lo explica (el aviso `ACCOUNT_DISABLED`).
              selfDisabled();
              return;
            }
            setDone(t('admin.user.done.disabled'));
            setFocusDone((n) => n + 1);
          }}
        />
      )}
      {dialog === 'reactivate' && (
        <ReactivateDialog
          target={target}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            setDone(t('admin.user.done.reactivated'));
            setFocusDone((n) => n + 1);
          }}
        />
      )}
    </>
  );
}

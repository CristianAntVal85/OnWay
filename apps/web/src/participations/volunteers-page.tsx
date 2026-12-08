import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import { ApiError, type OperationInput, type OperationOutput } from '@onway/contracts/client';
import { PageHeader } from '../components/page-header';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { usePageTitle } from '../components/use-page-title';
import { formatDateTime } from '../missions/format';
import { writeFailureMessage } from '../missions/errors';
import { MissionTabs, Pager, useListState } from '../missions/list-controls';
import { missionPath } from '../nav/navigation';
import { useApi } from '../session/api-context';
import { RemoveDialog } from './remove-dialog';
import { teamsText, VolunteerCard } from './volunteer-card';
import { contractFilter, idsOfFilter, LIST_STATUSES, useActiveTeams, useBulkParticipations, useParticipations, useStaffMission, type ListStatus, type VolunteersFilter } from './queries';
import { personLabel } from '../components/person-label';

type Item = OperationOutput<'listParticipations'>['items'][number];
type Action = OperationInput<'bulkParticipations'>['body']['action'];

/** Lo que cada pestaña permite hacer en bloque (D-V3, D-V5): cada acción solo cambia filas en su estado de partida. */
const ACTIONS: Record<ListStatus, readonly Action[]> = { pending: ['accept', 'reject'], accepted: ['remove'], not_selected: ['reconsider'] };
/** Tope de la selección por ids (contrato): por encima, un «Quitar» sobre los N resultados no se puede deshacer desde el aviso. */
const UNDO_LIMIT = 500;

/** La selección, como en el correo: ids sueltos de la página, o «los N resultados» del filtro menos los desmarcados. */
type Chosen = { mode: 'ids'; ids: ReadonlySet<string> } | { mode: 'filter'; except: ReadonlySet<string> };
const NONE: Chosen = { mode: 'ids', ids: new Set() };

interface Done {
  message: string;
  /** Tras quitar: los ids que «Deshacer» vuelve a aceptar (D-V4). */
  undo?: string[];
}

/**
 * Bandeja de voluntarios y participantes de una misión (RF-803, doc 02 §3.7, boceto 7, D-V9): pestañas por estado con sus contadores,
 * búsqueda por alias y filtros por equipo y localidad, selección de la página o de todos los resultados, acciones en bloque y la ficha.
 * Las filas llevan solo alias, equipos y fechas (RN-21, D-35). Todo lo que se puede hacer lo dice el servidor (`actions.manageParticipants`).
 */
export function VolunteersPage() {
  const { t } = useTranslation();
  const { missionId = '' } = useParams();
  const mission = useStaffMission(missionId);
  usePageTitle(mission.data ? `${t('volunteers.title')} · ${mission.data.name}` : t('volunteers.title'));

  if (mission.isPending) return <LoadingState />;
  if (mission.isError) {
    const notFound = mission.error instanceof ApiError && mission.error.code === 'NOT_FOUND';
    return <ErrorState error={mission.error} {...(notFound ? {} : { onRetry: () => void mission.refetch() })} />;
  }
  return <Inbox mission={mission.data} />;
}

function Inbox({ mission }: { mission: OperationOutput<'getMission'> }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'es';
  const api = useApi();
  const [params] = useSearchParams();
  const { tab, q, page, draft, setDraft, update, submit } = useListState(LIST_STATUSES, 'pending');
  const teamId = params.get('team') ?? '';
  const locality = params.get('locality') ?? '';
  const cardId = params.get('p');
  const filter: VolunteersFilter = { status: tab, teamId, locality, q };
  const list = useParticipations(mission.id, filter, page);
  const teams = useActiveTeams();
  const bulk = useBulkParticipations(mission.id);
  const canManage = mission.actions.manageParticipants;
  const searchId = useId();
  const teamSelectId = useId();
  const localitySelectId = useId();

  const [chosen, setChosen] = useState<Chosen>(NONE);
  const [done, setDone] = useState<Done | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ count: number; error: string | null; busy: boolean } | null>(null);
  const [focusDone, setFocusDone] = useState(0);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  // Otra pestaña, otro filtro u otra página: la selección empieza de cero (la acción en bloque es sobre lo que se ve).
  const listKey = JSON.stringify([tab, teamId, locality, q, page]);
  useEffect(() => setChosen(NONE), [listKey]);
  useEffect(() => {
    if (focusDone > 0) doneRef.current?.focus();
  }, [focusDone]);

  const data = list.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = Boolean(q || teamId || locality);
  const isChecked = (id: string) => (chosen.mode === 'ids' ? chosen.ids.has(id) : !chosen.except.has(id));
  const count = chosen.mode === 'ids' ? chosen.ids.size : total - chosen.except.size;
  const pageChecked = items.length > 0 && items.every((item) => isChecked(item.id));
  const pageSome = items.some((item) => isChecked(item.id));
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = pageSome && !pageChecked;
  }, [pageSome, pageChecked]);

  const toggle = (id: string) =>
    setChosen((current) => {
      if (current.mode === 'ids') {
        const ids = new Set(current.ids);
        if (ids.has(id)) ids.delete(id);
        else ids.add(id);
        return { mode: 'ids', ids };
      }
      const except = new Set(current.except);
      if (except.has(id)) except.delete(id);
      else except.add(id);
      return except.size >= total ? NONE : { mode: 'filter', except };
    });
  const togglePage = () => setChosen(pageChecked ? NONE : { mode: 'ids', ids: new Set(items.map((item) => item.id)) });

  const selection = (): OperationInput<'bulkParticipations'>['body']['selection'] =>
    chosen.mode === 'ids' ? { mode: 'ids', ids: [...chosen.ids] } : { mode: 'filter', filter: contractFilter(filter), exceptIds: [...chosen.except] };

  const announce = (next: Done) => {
    setDone(next);
    setFocusDone((n) => n + 1);
  };
  const resultMessage = (action: Action, result: OperationOutput<'bulkParticipations'>) =>
    [t(`volunteers.result.${action}`, { count: result.affected }), result.skipped.length > 0 ? t('volunteers.result.skipped', { count: result.skipped.length }) : ''].filter(Boolean).join(' ');

  const run = (action: Exclude<Action, 'remove'>) => {
    setDone(null);
    setFailure(null);
    bulk.mutate(
      { action, selection: selection() },
      {
        onSuccess: (result) => {
          setChosen(NONE);
          announce({ message: resultMessage(action, result) });
        },
        onError: (error) => setFailure(writeFailureMessage(t, error)),
      },
    );
  };

  const confirmRemove = async () => {
    if (!removing) return;
    setRemoving({ ...removing, busy: true, error: null });
    // Para poder deshacer, los ids de lo que se quita: los marcados o, con «los N resultados», los del filtro menos los desmarcados.
    let undo: string[] | null = null;
    if (chosen.mode === 'ids') undo = [...chosen.ids];
    else if (removing.count <= UNDO_LIMIT) {
      try {
        const all = await idsOfFilter(api, mission.id, filter, UNDO_LIMIT + chosen.except.size);
        undo = all ? all.filter((id) => !chosen.except.has(id)) : null;
      } catch {
        undo = null;
      }
    }
    bulk.mutate(
      { action: 'remove', selection: selection(), expectedCount: removing.count },
      {
        onSuccess: (result) => {
          setRemoving(null);
          setChosen(NONE);
          const skipped = new Set(result.skipped.map((row) => row.id));
          const back = undo?.filter((id) => !skipped.has(id)) ?? [];
          announce({ message: resultMessage('remove', result), ...(back.length > 0 && back.length <= UNDO_LIMIT ? { undo: back } : {}) });
        },
        onError: (error) => {
          const stale = error instanceof ApiError && error.code === 'STALE_RESOURCE';
          if (stale) void list.refetch();
          setRemoving((current) => current && { ...current, busy: false, error: stale ? t('volunteers.result.stale') : writeFailureMessage(t, error) });
        },
      },
    );
  };

  const undoRemove = (ids: string[]) => {
    setFailure(null);
    bulk.mutate(
      { action: 'accept', selection: { mode: 'ids', ids } },
      {
        onSuccess: (result) => announce({ message: t('volunteers.result.undone', { count: result.affected }) }),
        onError: (error) => setFailure(writeFailureMessage(t, error)),
      },
    );
  };

  const openCard = (id: string) => update({ p: id });
  const closeCard = () => {
    const id = cardId;
    update({ p: null });
    requestAnimationFrame(() => document.getElementById(`open-${id}`)?.focus());
  };

  const localities = [...new Set((teams.data?.items ?? []).map((team) => team.locality))].sort((a, b) => a.localeCompare(b, locale));
  const counts = data?.counts;
  const tabCount = (id: ListStatus) => (counts ? (id === 'not_selected' ? counts.notSelected : counts[id]) : '–');
  const emptyText = filtered ? t('volunteers.empty.filtered') : tab === 'pending' && mission.status === 'planning' ? t('volunteers.empty.planning') : t(`volunteers.empty.${tab}`);

  return (
    <div className="page-wide">
      <PageHeader
        title={t('volunteers.title')}
        icon="team"
        subtitle={mission.name}
        back={{ to: missionPath(mission.id), label: t('volunteers.back') }}
        actions={
          <button type="button" className="button button-secondary" aria-busy={list.isFetching} onClick={() => void list.refetch()}>
            {list.isFetching && !list.isPending ? t('volunteers.refreshing') : t('volunteers.refresh')}
          </button>
        }
      />
      {!canManage && <p className="notice">{mission.status === 'closed' ? t('volunteers.readOnlyClosed') : t('volunteers.readOnlyRole')}</p>}

      <MissionTabs
        tabs={LIST_STATUSES}
        tab={tab}
        label={t('volunteers.tabsLabel')}
        tabLabel={(id) => t(`volunteers.tabs.${id}`, { count: tabCount(id) })}
        onSelect={(id) => update({ tab: id === 'pending' ? null : id, page: null, p: null })}
        idPrefix="volunteers"
      />

      <div className="volunteers-layout" data-card={cardId ? '' : undefined}>
        <div id="volunteers-panel" role="tabpanel" aria-labelledby={`volunteers-tab-${tab}`} className="volunteers-panel">
          <form className="search-bar users-filters" role="search" onSubmit={submit}>
            <div className="field">
              <label htmlFor={searchId}>{t('volunteers.filters.searchLabel')}</label>
              <div className="field-row">
                <input id={searchId} type="search" autoComplete="off" spellCheck={false} maxLength={120} value={draft} onChange={(event) => setDraft(event.target.value)} />
                <button type="submit" className="button button-secondary">
                  {t('volunteers.filters.searchSubmit')}
                </button>
              </div>
            </div>
            <div className="users-selects">
              <div className="field">
                <label htmlFor={teamSelectId}>{t('volunteers.filters.team')}</label>
                <select id={teamSelectId} value={teamId} onChange={(event) => update({ team: event.target.value, page: null })}>
                  <option value="">{t('volunteers.filters.allTeams')}</option>
                  {(teams.data?.items ?? []).map((team) => (
                    <option key={team.id} value={team.id}>
                      {t('volunteers.list.team', { name: team.name, locality: team.locality })}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor={localitySelectId}>{t('volunteers.filters.locality')}</label>
                <select id={localitySelectId} value={locality} onChange={(event) => update({ locality: event.target.value, page: null })}>
                  <option value="">{t('volunteers.filters.allLocalities')}</option>
                  {localities.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </form>

          <div role="status" className="admin-result">
            {done && (
              <div className="notice volunteers-done">
                <p ref={doneRef} tabIndex={-1}>
                  {done.message}
                </p>
                {done.undo && canManage && (
                  <button type="button" className="button button-secondary" disabled={bulk.isPending} onClick={() => undoRemove(done.undo!)}>
                    {t('volunteers.result.undo')}
                  </button>
                )}
              </div>
            )}
          </div>
          {failure && (
            <div role="alert" className="form-alert">
              <p>{failure}</p>
            </div>
          )}

          {list.isPending && <LoadingState />}
          {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
          {data && items.length === 0 && (
            <EmptyState
              action={
                filtered ? (
                  <button type="button" className="button button-secondary" onClick={() => update({ q: null, team: null, locality: null, page: null })}>
                    {t('volunteers.filters.clear')}
                  </button>
                ) : undefined
              }
            >
              {emptyText}
            </EmptyState>
          )}
          {data && items.length > 0 && (
            <>
              <p className="result-count" role="status">
                {t('volunteers.summary', { total: data.total })}
              </p>
              {canManage && (
                <>
                  <label className="check-row signup-select-all">
                    <input ref={selectAllRef} type="checkbox" checked={pageChecked} onChange={togglePage} />
                    <span>{t('volunteers.selection.page')}</span>
                  </label>
                  {chosen.mode === 'ids' && pageChecked && total > items.length && (
                    <p className="selection-hint">
                      {t('volunteers.selection.pageSelected', { count: items.length })}{' '}
                      <button type="button" className="button-link" onClick={() => setChosen({ mode: 'filter', except: new Set() })}>
                        {t('volunteers.selection.selectAll', { total })}
                      </button>
                    </p>
                  )}
                  {chosen.mode === 'filter' && <p className="selection-hint">{t('volunteers.selection.allSelected', { count })}</p>}
                  {count > 0 && (
                    <div className="selection-bar" role="group" aria-label={t('volunteers.actions.label')}>
                      <p className="selection-count" role="status">
                        {t('volunteers.selection.count', { count })}
                      </p>
                      <div className="selection-buttons">
                        {ACTIONS[tab].map((action, index) => (
                          <button
                            key={action}
                            type="button"
                            className={index === 0 ? 'button button-primary' : 'button button-secondary'}
                            disabled={bulk.isPending}
                            onClick={() => (action === 'remove' ? setRemoving({ count, error: null, busy: false }) : run(action))}
                          >
                            {bulk.isPending && action !== 'remove' ? t('volunteers.actions.working') : t(`volunteers.actions.${action}`)}
                          </button>
                        ))}
                        <button type="button" className="button button-secondary" onClick={() => setChosen(NONE)}>
                          {t('volunteers.selection.none')}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
              <ul className="signup-list" aria-label={t('volunteers.list.label')} aria-busy={list.isFetching}>
                {items.map((item) => (
                  <VolunteerRow
                    key={item.id}
                    item={item}
                    locale={locale}
                    selectable={canManage}
                    checked={isChecked(item.id)}
                    current={item.id === cardId}
                    onToggle={() => toggle(item.id)}
                    onOpen={() => openCard(item.id)}
                  />
                ))}
              </ul>
              <Pager page={page} pages={pages} onPage={(next) => update({ page: String(next) })} />
            </>
          )}
        </div>

        {cardId && <VolunteerCard missionId={mission.id} participationId={cardId} canManage={canManage} onClose={closeCard} onDecided={(message) => announce({ message })} />}
      </div>

      {removing && (
        <RemoveDialog
          count={removing.count}
          noUndo={removing.count > UNDO_LIMIT}
          busy={removing.busy}
          error={removing.error}
          onConfirm={() => void confirmRemove()}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}

interface RowProps {
  item: Item;
  locale: string;
  selectable: boolean;
  checked: boolean;
  current: boolean;
  onToggle: () => void;
  onOpen: () => void;
}

/** Una fila: casilla, alias (abre la ficha), equipos con su localidad, estado y fecha. Ningún otro dato personal (RN-21). */
function VolunteerRow({ item, locale, selectable, checked, current, onToggle, onOpen }: RowProps) {
  const { t } = useTranslation();
  const alias = personLabel(item, t);
  // «Se ofreció el …» ya dice cómo entró; los demás llevan cómo entraron y, si la hay, la fecha de la decisión.
  const decided = item.decidedAt ? t('volunteers.list.decidedAt', { date: formatDateTime(item.decidedAt, locale) }) : '';
  const when =
    item.origin === 'volunteer' && item.offeredAt
      ? t('volunteers.list.offeredAt', { date: formatDateTime(item.offeredAt, locale) })
      : [t(`volunteers.list.origin.${item.origin}`), decided].filter(Boolean).join(' · ');
  return (
    <li className="signup-row volunteer-row" data-checked={checked && selectable ? '' : undefined} data-current={current ? '' : undefined}>
      {selectable && <input type="checkbox" className="signup-check" checked={checked} onChange={onToggle} aria-label={t('volunteers.list.select', { alias })} />}
      <div className="signup-info">
        <button id={`open-${item.id}`} type="button" className="button-link signup-name" aria-label={t('volunteers.list.open', { alias })} aria-current={current ? 'true' : undefined} onClick={onOpen}>
          {alias}
        </button>
        <span className="signup-email">{teamsText(item.teams, t)}</span>
        <span className="signup-date">{when}</span>
      </div>
      <span className="status-badge" data-participation={item.status}>
        {t(`myMissions.participation.status.${item.status}`)}
      </span>
    </li>
  );
}

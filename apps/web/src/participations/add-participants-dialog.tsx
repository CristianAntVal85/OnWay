import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { OperationOutput } from '@onway/contracts/client';
import { Dialog } from '../components/dialog';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { writeFailureMessage } from '../missions/errors';
import { Pager } from '../missions/list-controls';
import { useRescuers } from '../teams/queries';
import { useAddParticipants } from './queries';
import { personLabel } from '../components/person-label';

/** Lo máximo que admite `addParticipants` de una vez (doc 06). */
const MAX_SELECTION = 200;

interface Props {
  missionId: string;
  onClose: () => void;
  onDone: (result: OperationOutput<'addParticipants'>) => void;
}

/**
 * Añadir rescatistas sueltos a la misión (RF-804, D-V6, D-V7): el selector de `listRescuers` (perfiles completos, sin contacto), con la
 * persona por su alias (D-35). La elección se conserva al cambiar de página y de búsqueda. Entran como Aceptados; el resultado dice cuántos
 * entraron y cuántos ya estaban.
 */
export function AddParticipantsDialog({ missionId, onClose, onDone }: Props) {
  const { t } = useTranslation();
  const searchId = useId();
  const add = useAddParticipants(missionId);
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const rescuers = useRescuers({ q, page });
  const data = rescuers.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const full = selected.size >= MAX_SELECTION;

  const search = (event: FormEvent) => {
    event.preventDefault();
    setQ(draft.trim());
    setPage(1);
  };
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
    <Dialog title={t('volunteers.addParticipants.title')} description={<p>{t('volunteers.addParticipants.description')}</p>} onClose={() => !add.isPending && onClose()}>
      <form className="search-bar" role="search" onSubmit={search}>
        <div className="field">
          <label htmlFor={searchId}>{t('volunteers.addParticipants.searchLabel')}</label>
          <div className="field-row">
            <input id={searchId} type="search" autoComplete="off" spellCheck={false} maxLength={120} data-autofocus="" value={draft} onChange={(event) => setDraft(event.target.value)} />
            <button type="submit" className="button button-secondary">
              {t('volunteers.addParticipants.searchSubmit')}
            </button>
          </div>
        </div>
      </form>

      {rescuers.isPending && <LoadingState />}
      {rescuers.isError && <ErrorState error={rescuers.error} onRetry={() => void rescuers.refetch()} />}
      {data && data.items.length === 0 && <EmptyState>{q ? t('volunteers.addParticipants.emptySearch', { query: q }) : t('volunteers.addParticipants.empty')}</EmptyState>}
      {data && data.items.length > 0 && (
        <>
          <ul className="picker-list" aria-label={t('volunteers.addParticipants.listLabel')} aria-busy={rescuers.isFetching}>
            {data.items.map((item) => {
              const checked = selected.has(item.userId);
              const id = `${searchId}-${item.userId}`;
              return (
                <li key={item.userId} className="picker-row">
                  <input id={id} type="checkbox" className="signup-check" checked={checked} disabled={!checked && full} onChange={() => toggle(item.userId)} aria-describedby={`${id}-info`} />
                  <label htmlFor={id} className="signup-info">
                    {/* El alias (D-35); un perfil completo siempre lo tiene. */}
                    <span className="signup-name">{personLabel(item, t)}</span>
                    <span id={`${id}-info`} className="signup-date">
                      {item.teams.length > 0 ? item.teams.map((team) => t('volunteers.list.team', { name: team.name, locality: team.locality })).join(', ') : t('volunteers.addParticipants.noTeams')}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <Pager page={page} pages={pages} onPage={setPage} />
        </>
      )}

      <p className="selection-hint" role="status">
        {selected.size === 0
          ? t('volunteers.addParticipants.hint')
          : full
            ? t('volunteers.addParticipants.full', { count: MAX_SELECTION })
            : t('volunteers.addParticipants.count', { count: selected.size })}
      </p>
      {add.isError && (
        <p className="field-error" role="alert">
          {writeFailureMessage(t, add.error)}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="button button-primary" disabled={add.isPending || selected.size === 0} onClick={confirm}>
          {add.isPending ? t('volunteers.addParticipants.working') : t('volunteers.addParticipants.confirm')}
        </button>
        <button type="button" className="button button-secondary" disabled={add.isPending} onClick={onClose}>
          {t('volunteers.addParticipants.cancel')}
        </button>
      </div>
    </Dialog>
  );
}

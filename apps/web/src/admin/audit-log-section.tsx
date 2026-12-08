import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { AuditAction } from '@onway/contracts';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { formatDateTime } from '../missions/format';
import { Pager } from '../profile/pager';
import { useAuditLog, useUser, type AuditQuery } from './queries';

const ACTIONS = AuditAction.options;
// Parámetros propios de la sección (`audit.…`): la página comparte la dirección con las altas y los usuarios.
const KEYS = { user: 'audit.user', action: 'audit.action', from: 'audit.from', to: 'audit.to', all: 'audit.all', page: 'audit.page' } as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un día del calendario, en la hora local, como instante ISO: el principio del día para «Desde» y el final para «Hasta». */
const dayStart = (day: string) => (DAY.test(day) ? new Date(`${day}T00:00:00`).toISOString() : '');
const dayEnd = (day: string) => (DAY.test(day) ? new Date(`${day}T23:59:59.999`).toISOString() : '');

/**
 * Registro de accesos (RF-813, boceto 13, D-P7, D-AL1): fecha, acción, quién y de quién, con los nombres (lo ve solo el administrador).
 * Filtros de persona (desde su ficha), acción y fechas, y «Solo accesos a datos personales» activado por defecto; todo en la dirección (`?audit.…`).
 * Es de solo lectura: no hay ninguna acción sobre las filas.
 */
export function AuditLogSection() {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'es';
  const [params, setParams] = useSearchParams();
  const userId = UUID.test(params.get(KEYS.user) ?? '') ? params.get(KEYS.user)! : '';
  const action = ACTIONS.find((a) => a === params.get(KEYS.action)) ?? '';
  const from = DAY.test(params.get(KEYS.from) ?? '') ? params.get(KEYS.from)! : '';
  const to = DAY.test(params.get(KEYS.to) ?? '') ? params.get(KEYS.to)! : '';
  const onlyPersonal = params.get(KEYS.all) !== '1';
  const rawPage = Number(params.get(KEYS.page));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const query: AuditQuery = { userId, action, from: dayStart(from), to: dayEnd(to), onlyPersonal, page };
  const log = useAuditLog(query);
  // La persona del filtro llega desde su ficha («Ver su registro de accesos»): aquí solo se nombra y se puede quitar.
  const person = useUser(userId, Boolean(userId));
  const ids = { action: useId(), from: useId(), to: useId(), only: useId() };
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Desde la ficha («Ver su registro de accesos») el registro se lleva a la vista y recibe el foco.
  // Tras el foco que `Shell` da a `main` al navegar (su efecto corre después del de esta sección), por eso en la tarea siguiente.
  useEffect(() => {
    if (!userId) return;
    const timer = setTimeout(() => {
      titleRef.current?.scrollIntoView?.({ block: 'start' });
      titleRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [userId]);

  const update = (changes: Record<string, string | null>) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(changes)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        // Cualquier cambio de filtro vuelve a la primera página.
        if (!(KEYS.page in changes)) next.delete(KEYS.page);
        return next;
      },
      { replace: true },
    );

  const data = log.data;
  // «Solo accesos a datos personales» es la vista por defecto, no un filtro que quitar.
  const filtered = Boolean(userId || action || from || to);

  return (
    <section className="admin-section" aria-labelledby="audit-title">
      <h2 id="audit-title" ref={titleRef} tabIndex={-1}>
        {t('admin.audit.title')}
      </h2>
      <p className="form-note">{t('admin.audit.intro')}</p>

      <div className="audit-filters">
        {userId && (
          <p className="audit-person">
            <span>{t('admin.audit.personFilter', { name: person.data?.displayName ?? '…' })}</span>
            <button type="button" className="button button-secondary" onClick={() => update({ [KEYS.user]: null })}>
              {t('admin.audit.allPeople')}
            </button>
          </p>
        )}
        <div className="field">
          <label htmlFor={ids.action}>{t('admin.audit.actionLabel')}</label>
          <select id={ids.action} value={action} onChange={(event) => update({ [KEYS.action]: event.target.value })}>
            <option value="">{t('admin.audit.actionAll')}</option>
            {ACTIONS.map((id) => (
              <option key={id} value={id}>
                {t(`admin.audit.actions.${id}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={ids.from}>{t('admin.audit.fromLabel')}</label>
          <input id={ids.from} type="date" value={from} max={to || undefined} onChange={(event) => update({ [KEYS.from]: event.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={ids.to}>{t('admin.audit.toLabel')}</label>
          <input id={ids.to} type="date" value={to} min={from || undefined} onChange={(event) => update({ [KEYS.to]: event.target.value })} />
        </div>
        <label className="check-row audit-only" htmlFor={ids.only}>
          <input id={ids.only} type="checkbox" checked={onlyPersonal} onChange={(event) => update({ [KEYS.all]: event.target.checked ? null : '1' })} />
          <span>{t('admin.audit.onlyPersonal')}</span>
        </label>
      </div>

      {log.isPending && <LoadingState />}
      {log.isError && <ErrorState error={log.error} onRetry={() => void log.refetch()} />}
      {data && data.items.length === 0 && (
        <EmptyState
          action={
            filtered ? (
              <button type="button" className="button button-secondary" onClick={() => update({ [KEYS.user]: null, [KEYS.action]: null, [KEYS.from]: null, [KEYS.to]: null, [KEYS.all]: null })}>
                {t('admin.audit.clearFilters')}
              </button>
            ) : undefined
          }
        >
          {filtered ? t('admin.audit.emptyFiltered') : t('admin.audit.empty')}
        </EmptyState>
      )}
      {data && data.items.length > 0 && (
        <>
          <p className="result-count" role="status">
            {t('admin.audit.summary', { total: data.total })}
          </p>
          <ul className="history-list audit-list" aria-busy={log.isFetching}>
            {data.items.map((item) => (
              <li key={item.id} className="history-item">
                <p className="history-action">{t(`admin.audit.actions.${item.action}`)}</p>
                <dl className="audit-facts">
                  <div>
                    <dt>{t('admin.audit.date')}</dt>
                    <dd>
                      <time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt, locale)}</time>
                    </dd>
                  </div>
                  <div>
                    <dt>{t('admin.audit.actor')}</dt>
                    <dd>{item.actor ? item.actor.displayName : t('admin.audit.system')}</dd>
                  </div>
                  <div>
                    <dt>{t('admin.audit.subject')}</dt>
                    <dd>{item.subject ? item.subject.displayName : t('admin.audit.nobody')}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
          <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={(next) => update({ [KEYS.page]: String(next) })} />
        </>
      )}
    </section>
  );
}

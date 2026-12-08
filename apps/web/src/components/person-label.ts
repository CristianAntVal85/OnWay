import type { TFunction } from 'i18next';

/** Una persona tal como sale en una lista (D-35): su alias, nunca el nombre. */
export interface PersonLike {
  alias: string | null;
  /** Ausente en los selectores, que solo listan cuentas activas: una cuenta anonimizada no vuelve a estarlo. */
  anonymized?: boolean;
}

/**
 * El texto de una persona en cualquier lista: su alias; «Participante anónimo» si eliminó sus datos (INV-22, D-P1); «Sin alias» si aún
 * no tiene (un rescatista con el perfil incompleto). Un alias vacío cuenta como ninguno.
 */
export function personLabel(person: PersonLike, t: TFunction | ((key: string) => string)): string {
  if (person.anonymized) return t('common.anonymous');
  const alias = person.alias?.trim();
  return alias ? alias : t('common.noAlias');
}

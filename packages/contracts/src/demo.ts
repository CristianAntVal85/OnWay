// Modo demostración (D-36): la versión pública usa cuentas compartidas. Una sola lista de lo que se bloquea; la aplica el servidor
// (`DEMO_RESTRICTED`) y la web la usa solo para ocultar o explicar.
import type { OperationId } from './endpoints.js';

/** Operaciones que `DEMO_MODE=true` rechaza siempre: estropearían una cuenta compartida o meterían datos reales. */
export const DEMO_RESTRICTED_OPERATIONS = [
  'register',
  'forgotPassword',
  'resetPassword',
  'changePassword',
  'updateMe',
  'updateMyProfile',
  'deleteMyData',
  'getInviteCode',
  'rotateInviteCode',
  'decideSignupRequests',
  'updateUser',
] as const satisfies readonly OperationId[];

const RESTRICTED: ReadonlySet<string> = new Set(DEMO_RESTRICTED_OPERATIONS);

/**
 * Si el modo demostración rechaza la operación. `uploadFile` depende del cuerpo: subir un certificado está bloqueado e importar un GPX o KML no.
 * Sin cuerpo (todavía no leído) solo decide por la operación.
 */
export function isDemoRestricted(operationId: string, body?: unknown): boolean {
  if (RESTRICTED.has(operationId)) return true;
  return operationId === 'uploadFile' && (body as { purpose?: unknown } | undefined)?.purpose === 'certificate';
}

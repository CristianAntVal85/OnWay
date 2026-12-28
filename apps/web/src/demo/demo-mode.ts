// Modo demostración (D-36). El servidor lo dice en `getHealth.demoMode` y es quien rechaza lo restringido (`DEMO_RESTRICTED`); aquí solo
// sirve para ocultar o explicar lo que no se puede hacer.
import { useQuery, type QueryKey } from '@tanstack/react-query';
import type { MemberRole } from '@onway/contracts';
import { useApi } from '../session/api-context';

/** No es un dato de la persona: sobrevive al cierre de sesión (ver `dropPrivateData`). */
export const DEMO_MODE_KEY: QueryKey = ['demo-mode'];

/** `false` mientras no se sabe o si no se puede preguntar: la web se comporta como siempre y el servidor decide. */
export function useDemoMode(): boolean {
  const api = useApi();
  return useQuery({ queryKey: DEMO_MODE_KEY, queryFn: async ({ signal }) => (await api.getHealth({ signal })).demoMode === true, staleTime: Infinity }).data ?? false;
}

/** Contraseña pública y ficticia de todas las cuentas de la semilla (data/seed/README.md): no es un secreto. */
export const DEMO_PASSWORD = 'OnWay-demo-ficticia-2026';

/** Cuentas de «Entrar como…», en el orden de los botones (S7). */
export const DEMO_ACCOUNTS: readonly { role: MemberRole; email: string }[] = [
  { role: 'coordinator', email: 'coordinador@example.org' },
  { role: 'rescuer', email: 'rescatista1@example.org' },
  { role: 'admin', email: 'admin@example.org' },
];

// Estado de sesión de la web. La cookie es HttpOnly: la web no la toca; solo pregunta a `getMe` quién es.
// El token CSRF lo recuerda el cliente generado a partir de `login` y `getMe`.
import { createContext, useContext } from 'react';
import { QueryCache, MutationCache, QueryClient, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { ApiError, type ApiClient, type OperationInput, type OperationOutput } from '@onway/contracts/client';
import type { ErrorCode } from '@onway/contracts';
import { DEMO_MODE_KEY } from '../demo/demo-mode';
import { useApi } from './api-context';

export type SessionUser = OperationOutput<'getMe'>['user'];

/** Motivo por el que no hay sesión y conviene decírselo a la persona en el acceso. */
/** Why there is no session: an error of the server, or `DATA_DELETED` when the person has just deleted their data (RF-812). */
export type SessionNotice = Extract<ErrorCode, 'SESSION_EXPIRED' | 'ACCOUNT_DISABLED' | 'ACCOUNT_REJECTED'> | 'DATA_DELETED';

export type SessionState = { status: 'anonymous'; notice: SessionNotice | null } | { status: 'authenticated'; user: SessionUser };

export const SESSION_KEY: QueryKey = ['session'];

const NOTICES: readonly ErrorCode[] = ['SESSION_EXPIRED', 'ACCOUNT_DISABLED', 'ACCOUNT_REJECTED'];

const authenticated = (user: SessionUser): SessionState => ({ status: 'authenticated', user });
const anonymous = (notice: SessionNotice | null = null): SessionState => ({ status: 'anonymous', notice });

/** Vacía la caché al perder o cerrar la sesión. Quedan el estado de la sesión y el modo demostración, que no son datos de nadie. */
function dropPrivateData(client: QueryClient): void {
  client.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== SESSION_KEY[0] && queryKey[0] !== DEMO_MODE_KEY[0] });
}

/**
 * Actualiza los datos de quien está dentro. Una respuesta que llega cuando la sesión ya se cerró, o cuando ha entrado otra persona,
 * se descarta: solo `login` y `getMe` pueden abrir la sesión en la web.
 */
function refreshUser(client: QueryClient, user: SessionUser): void {
  client.setQueryData<SessionState>(SESSION_KEY, (current) => (current?.status === 'authenticated' && current.user.id === user.id ? authenticated(user) : current));
}

/** ¿Este error significa «ya no hay sesión válida»? */
export function endsSession(error: unknown): error is ApiError {
  return error instanceof ApiError && (error.code === 'UNAUTHENTICATED' || error.code === 'SESSION_EXPIRED');
}

function noticeOf(error: ApiError): SessionNotice | null {
  return NOTICES.includes(error.code) ? (error.code as SessionNotice) : null;
}

/**
 * Cliente de consultas con la regla de «sesión caducada» (doc 02 §8): si cualquier consulta o acción responde que la sesión
 * ya no vale, se vacía la caché y la vista de acceso conserva la dirección a la que se iba.
 */
export function createQueryClient(): QueryClient {
  const onSessionLost = (error: unknown) => {
    if (!endsSession(error)) return;
    dropPrivateData(client);
    client.setQueryData(SESSION_KEY, anonymous(error.code === 'SESSION_EXPIRED' ? 'SESSION_EXPIRED' : null));
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: onSessionLost }),
    mutationCache: new MutationCache({ onError: onSessionLost }),
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } },
  });
  return client;
}

async function loadSession(api: ApiClient, signal: AbortSignal): Promise<SessionState> {
  try {
    const { user } = await api.getMe({ signal });
    return { status: 'authenticated', user };
  } catch (error) {
    if (endsSession(error)) return anonymous(noticeOf(error));
    // Cuenta rechazada o desactivada con la sesión viva: no hay datos que mostrar, solo el motivo en el acceso.
    if (error instanceof ApiError && (error.code === 'ACCOUNT_DISABLED' || error.code === 'ACCOUNT_REJECTED')) return anonymous(noticeOf(error));
    throw error;
  }
}

export function useSession() {
  const api = useApi();
  return useQuery({ queryKey: SESSION_KEY, queryFn: ({ signal }) => loadSession(api, signal), staleTime: Infinity });
}

/**
 * Usuario de la sesión. Lo entrega por contexto `RequireSession`: así ninguna vista se pinta con una sesión ya perdida
 * mientras su guarda aún no ha retirado la vista (varios suscriptores se actualizan por separado).
 */
export const CurrentUserContext = createContext<SessionUser | null>(null);

export function useCurrentUser(): SessionUser {
  const user = useContext(CurrentUserContext);
  if (!user) throw new Error('useCurrentUser solo se usa bajo RequireSession');
  return user;
}

export function useLogin() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) => api.login({ body: input }),
    onSuccess: ({ user }) => {
      queryClient.setQueryData(SESSION_KEY, authenticated(user));
    },
  });
}

/**
 * Tras cambiarse el propio rol: vuelve a leer quién es la persona, pasa a la pantalla de inicio de su nuevo rol y recién entonces
 * actualiza la sesión, para que ninguna guarda enseñe «sin acceso» a mitad de camino. Si no puede leerla, deja que las guardas decidan.
 */
export function useRefreshSelf() {
  const api = useApi();
  const queryClient = useQueryClient();
  return async (go: (user: SessionUser) => void) => {
    try {
      const { user } = await api.getMe();
      go(user);
      refreshUser(queryClient, user);
    } catch {
      await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
    }
  };
}

/** La propia cuenta se acaba de desactivar: no hay sesión y el acceso lo explica. */
export function useSelfDisabled() {
  const queryClient = useQueryClient();
  return () => {
    dropPrivateData(queryClient);
    queryClient.setQueryData(SESSION_KEY, anonymous('ACCOUNT_DISABLED'));
  };
}

/** The person has just deleted their data (RF-812): the server closed every session; the access screen says why. */
export function useDataDeleted() {
  const queryClient = useQueryClient();
  return () => {
    dropPrivateData(queryClient);
    queryClient.setQueryData(SESSION_KEY, anonymous('DATA_DELETED'));
  };
}

export function useLogout() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.logout(),
    // Solo si el servidor confirma el cierre: si falla, la persona sigue dentro y ve el error.
    onSuccess: () => {
      dropPrivateData(queryClient);
      queryClient.setQueryData(SESSION_KEY, anonymous());
    },
  });
}

/** Solicitud de alta (RF-104): no abre sesión ni concede rol (RN-25); la persona queda pendiente de aprobación. */
export function useRegister() {
  const api = useApi();
  return useMutation({ mutationFn: (body: OperationInput<'register'>['body']) => api.register({ body }) });
}

/** Pide el enlace para restablecer la contraseña; el servidor responde igual exista o no el correo. */
export function useForgotPassword() {
  const api = useApi();
  return useMutation({ mutationFn: (body: OperationInput<'forgotPassword'>['body']) => api.forgotPassword({ body }) });
}

/** Cambia la contraseña con el token del enlace. El servidor cierra todas las sesiones: aquí no queda ninguna en la caché. */
export function useResetPassword() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: OperationInput<'resetPassword'>['body']) => api.resetPassword({ body }),
    onSuccess: () => {
      dropPrivateData(queryClient);
      queryClient.setQueryData(SESSION_KEY, anonymous());
    },
  });
}

/** `updateMe` (H5-perfil, D-P6): nombre visible e idioma de la cuenta. Si la sesión sigue abierta, la caché pasa a tener lo que devuelve el servidor. */
export function useUpdateMe() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: OperationInput<'updateMe'>['body']) => api.updateMe({ body }),
    onSuccess: ({ user }) => refreshUser(queryClient, user),
  });
}

/** `changePassword` (D-P5): la sesión actual sigue; el servidor cierra las demás. */
export function useChangePassword() {
  const api = useApi();
  return useMutation({ mutationFn: (body: OperationInput<'changePassword'>['body']) => api.changePassword({ body }) });
}

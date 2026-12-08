// Perfil propio del rescatista (H5-perfil). Las reglas las decide el servidor; aquí solo se leen y se envían.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OperationInput } from '@onway/contracts/client';
import { useApi } from '../session/api-context';
import { SESSION_KEY } from '../session/session';

export const PROFILE_KEY = ['my-profile'] as const;
const SENSITIVE_KEY = ['my-profile', 'sensitive'] as const;

export function useMyProfile() {
  const api = useApi();
  return useQuery({ queryKey: PROFILE_KEY, queryFn: ({ signal }) => api.getMyProfile({ signal }) });
}

/**
 * Documento y dirección sin ocultar, solo cuando la persona los pide (doc 02 §3.9). No se guardan en la caché más allá de la vista que
 * los pidió: `gcTime: 0` los retira al dejar de mostrarse.
 */
export function useMySensitive(enabled: boolean) {
  const api = useApi();
  return useQuery({ queryKey: SENSITIVE_KEY, queryFn: ({ signal }) => api.getMySensitive({ signal }), enabled, gcTime: 0, staleTime: 0 });
}

/**
 * Al guardar se vuelve a leer la sesión ANTES de poner el perfil nuevo en la caché: si el alta quedó completa, `nextStep` ya no la pide
 * cuando la vista ve el perfil completo y lleva a Mis misiones (el guardia no la devuelve al alta).
 */
export function useUpdateMyProfile() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: OperationInput<'updateMyProfile'>['body']) => api.updateMyProfile({ body }),
    onSuccess: async (profile) => {
      queryClient.removeQueries({ queryKey: SENSITIVE_KEY });
      await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
      queryClient.setQueryData(PROFILE_KEY, profile);
    },
  });
}

/** Mi historial de misiones (RF-809): lo calcula el servidor a partir de las participaciones confirmadas al cerrar (INV-21). */
/**
 * Historial de misiones (RF-809): el propio, o el de una persona si lo pide el administrador (`userId`, `listUserHistory`). Es la
 * misma consulta en el servidor y el mismo resultado.
 */
export function useMissionHistory(userId: string | undefined, page: number, pageSize: number) {
  const api = useApi();
  return useQuery({
    queryKey: userId ? ['admin', 'users', 'history', userId, page, pageSize] : ['my-profile', 'history', page, pageSize],
    queryFn: ({ signal }) =>
      userId ? api.listUserHistory({ params: { userId }, query: { page, pageSize } }, { signal }) : api.listMyHistory({ query: { page, pageSize } }, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** Quién ha leído mis datos sensibles o abierto mis certificados (INV-19, INV-26): por alias y rol (D-P2). */
export function useMyAccessLog(page: number, pageSize: number) {
  const api = useApi();
  return useQuery({
    queryKey: ['my-profile', 'access-log', page, pageSize],
    queryFn: ({ signal }) => api.listMyAccessLog({ query: { page, pageSize } }, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** Mis datos en un JSON (RF-812, D-P3): llevan documento y dirección completos, así que no pasan por la caché de consultas. */
export function useExportMyData() {
  const api = useApi();
  return useMutation({ mutationFn: () => api.exportMyData() });
}

/** Eliminar mis datos (RF-812, INV-22): el servidor cierra todas las sesiones; la vista lleva al acceso con el aviso. */
export function useDeleteMyData() {
  const api = useApi();
  return useMutation({ mutationFn: (body: OperationInput<'deleteMyData'>['body']) => api.deleteMyData({ body }) });
}

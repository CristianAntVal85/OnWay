// Consultas y acciones de la participación en misiones (RF-605 y RF-803, `H6-voluntariado`). Nada de reglas aquí: las decide el servidor.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiClient, OperationInput } from '@onway/contracts/client';
import { useApi } from '../session/api-context';

const MY_MISSIONS_KEY = ['my-missions'] as const;

/** El rescatista se ofrece a una misión activa: al terminar, el detalle (con su oferta y lo que puede hacer) se vuelve a leer. */
export function useOfferToMission(missionId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.offerToMission({ params: { missionId } }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: MY_MISSIONS_KEY }),
  });
}

/** Retira la oferta Pendiente; después puede volver a ofrecerse (S-01). */
export function useWithdrawOffer(missionId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.withdrawOffer({ params: { missionId } }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: MY_MISSIONS_KEY }),
  });
}

// ---------- Bandeja de voluntarios del personal (RF-803, doc 02 §3.7) ----------

export const VOLUNTEERS_PAGE_SIZE = 25;

export type ListStatus = 'pending' | 'accepted' | 'not_selected';
export const LIST_STATUSES: readonly ListStatus[] = ['pending', 'accepted', 'not_selected'];

export interface VolunteersFilter {
  status: ListStatus;
  teamId: string;
  locality: string;
  q: string;
}

/** El filtro tal como lo pide el contrato: sin los campos vacíos. Es el mismo para la lista y para «Seleccionar los N resultados». */
export const contractFilter = (filter: VolunteersFilter) => ({
  status: filter.status,
  ...(filter.teamId ? { teamId: filter.teamId } : {}),
  ...(filter.locality ? { locality: filter.locality } : {}),
  ...(filter.q ? { q: filter.q } : {}),
});

const participationsKey = (missionId: string) => ['participations', missionId] as const;

/** La bandeja se vuelve a leer sola cada minuto, además del botón «Actualizar»: así no queda obsoleta sin avisar (doc 02 §3.7). */
export function useParticipations(missionId: string, filter: VolunteersFilter, page: number) {
  const api = useApi();
  return useQuery({
    queryKey: [...participationsKey(missionId), 'list', filter, page],
    queryFn: ({ signal }) => api.listParticipations({ params: { missionId }, query: { ...contractFilter(filter), page, pageSize: VOLUNTEERS_PAGE_SIZE } }, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

export function useParticipationCard(missionId: string, participationId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: [...participationsKey(missionId), 'card', participationId],
    queryFn: ({ signal }) => api.getParticipationCard({ params: { missionId, participationId: participationId! } }, { signal }),
    enabled: participationId !== null,
    retry: false,
  });
}

/** Los ids de todos los resultados de un filtro (páginas de 200), para poder deshacer un «Quitar» hecho sobre los N resultados. */
export async function idsOfFilter(api: ApiClient, missionId: string, filter: VolunteersFilter, limit: number): Promise<string[] | null> {
  const ids: string[] = [];
  for (let page = 1; ; page++) {
    const result = await api.listParticipations({ params: { missionId }, query: { ...contractFilter(filter), page, pageSize: 200 } });
    ids.push(...result.items.map((item) => item.id));
    if (ids.length > limit) return null;
    if (page * result.pageSize >= result.total) return ids;
  }
}

/** Aceptar, rechazar, reconsiderar o quitar en bloque: después se vuelven a leer la bandeja, las fichas y el detalle de la misión. */
export function useBulkParticipations(missionId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: OperationInput<'bulkParticipations'>['body']) => api.bulkParticipations({ params: { missionId }, body }),
    onSettled: () => Promise.all([queryClient.invalidateQueries({ queryKey: participationsKey(missionId) }), queryClient.invalidateQueries({ queryKey: ['missions'] })]),
  });
}

/** Equipos activos de la organización, para los filtros de equipo y de localidad. */
export function useActiveTeams() {
  const api = useApi();
  return useQuery({
    queryKey: ['teams', 'list', { status: 'active', all: true }],
    queryFn: ({ signal }) => api.listTeams({ query: { status: 'active', page: 1, pageSize: 200 } }, { signal }),
  });
}

/** La misión (del personal), con su estado y lo que se puede hacer: comparte la consulta del detalle. */
export function useStaffMission(missionId: string) {
  const api = useApi();
  return useQuery({ queryKey: ['missions', 'detail', missionId], queryFn: ({ signal }) => api.getMission({ params: { missionId } }, { signal }) });
}

// ---------- Equipos y rescatistas en la misión, y «¿Quién participó?» (RF-802, RF-804, RF-208) ----------

/** Tras añadir o quitar: la misión (recuentos, equipos asignados, preparación), la bandeja y los aceptados se vuelven a leer. */
function useInvalidateMission(missionId: string) {
  const queryClient = useQueryClient();
  return () => Promise.all([queryClient.invalidateQueries({ queryKey: ['missions'] }), queryClient.invalidateQueries({ queryKey: participationsKey(missionId) })]);
}

export function useAddMissionTeams(missionId: string) {
  const api = useApi();
  const invalidate = useInvalidateMission(missionId);
  return useMutation({ mutationFn: (teamIds: string[]) => api.addMissionTeams({ params: { missionId }, body: { teamIds } }), onSuccess: invalidate });
}

export function useRemoveMissionTeam(missionId: string) {
  const api = useApi();
  const invalidate = useInvalidateMission(missionId);
  return useMutation({ mutationFn: (teamId: string) => api.removeMissionTeam({ params: { missionId, teamId } }), onSettled: invalidate });
}

export function useAddParticipants(missionId: string) {
  const api = useApi();
  const invalidate = useInvalidateMission(missionId);
  return useMutation({ mutationFn: (userIds: string[]) => api.addParticipants({ params: { missionId }, body: { userIds } }), onSuccess: invalidate });
}

/** Los aceptados, para las casillas del cierre. Comparte la clave de la bandeja: una decisión en bloque también la renueva. */
export function useAttendanceCandidates(missionId: string) {
  const api = useApi();
  return useQuery({
    queryKey: [...participationsKey(missionId), 'attendance'],
    queryFn: ({ signal }) => api.listAttendanceCandidates({ params: { missionId } }, { signal }),
  });
}

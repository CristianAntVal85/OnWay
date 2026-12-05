// Consultas y acciones de la participación en misiones (RF-605 y RF-803, `H6-voluntariado`). Nada de reglas aquí: las decide el servidor.
import { useMutation, useQueryClient } from '@tanstack/react-query';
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

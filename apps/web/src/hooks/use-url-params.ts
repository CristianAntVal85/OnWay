import { useLayoutEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';

export type UrlChanges = Record<string, string | null>;

/**
 * Estado de una vista guardado en la dirección. `update` cambia solo los parámetros que recibe; un valor vacío o `null` los quita.
 *
 * `setSearchParams` no encola los cambios como `setState`: su forma con función parte de la dirección del último render. Por eso aquí cada
 * cambio parte de lo último que se pidió, y dos seguidos (buscar y, enseguida, elegir un filtro) no se pisan aunque aún no se haya pintado.
 */
export function useUrlParams() {
  const [params, setParams] = useSearchParams();
  const latest = useRef(params);
  // Lo pedido que aún no ha llegado a pintarse, en orden.
  const pending = useRef<string[]>([]);

  useLayoutEffect(() => {
    const arrived = pending.current.lastIndexOf(params.toString());
    // Si llega algo que no se pidió aquí («atrás», un enlace), manda la dirección; si llega un cambio propio, siguen valiendo los posteriores.
    pending.current = arrived === -1 ? [] : pending.current.slice(arrived + 1);
    if (pending.current.length === 0) latest.current = params;
  }, [params]);

  const replace = (next: URLSearchParams) => {
    latest.current = next;
    pending.current.push(next.toString());
    setParams(next, { replace: true });
  };

  const update = (changes: UrlChanges) => {
    const next = new URLSearchParams(latest.current);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    replace(next);
  };

  return { params, update, replace };
}

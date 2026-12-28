import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useUrlParams } from '../src/hooks/use-url-params';

const setup = (route: string) =>
  renderHook(() => ({ url: useUrlParams(), search: useLocation().search, navigate: useNavigate() }), {
    wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>,
  });

describe('useUrlParams', () => {
  it('dos cambios seguidos, sin pintar entre uno y otro, no se pisan', () => {
    const { result } = setup('/admin?tab=pending');
    act(() => {
      result.current.url.update({ q: 'rescatista1' });
      result.current.url.update({ role: 'rescuer' });
    });
    expect(result.current.search).toBe('?tab=pending&q=rescatista1&role=rescuer');
  });

  it('un cambio lanzado desde un render anterior (un temporizador) conserva lo que se eligió después', () => {
    const { result } = setup('/admin');
    const stale = result.current.url.update;
    act(() => result.current.url.update({ role: 'rescuer' }));
    act(() => stale({ q: 'rescatista1' }));
    expect(result.current.search).toBe('?role=rescuer&q=rescatista1');
  });

  it('un valor vacío o nulo quita el parámetro', () => {
    const { result } = setup('/admin?q=a&role=rescuer&page=2');
    act(() => result.current.url.update({ q: '', page: null }));
    expect(result.current.search).toBe('?role=rescuer');
  });

  it('tras cambiar la dirección por fuera, el siguiente cambio parte de la nueva', () => {
    const { result } = setup('/admin?q=a');
    act(() => result.current.url.update({ role: 'rescuer' }));
    act(() => void result.current.navigate('/admin?q=b'));
    act(() => result.current.url.update({ page: '2' }));
    expect(result.current.search).toBe('?q=b&page=2');
  });
});

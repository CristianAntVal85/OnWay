// Modo demostración en la web (D-36, S7 y S8 de odd/tasks/h7-despliegue.md): acceso por rol, aviso permanente y lo restringido explicado.
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { es, fr } from '@onway/i18n';
import { admin, json, pending, renderApp, rescuer, sessionServer, sessionUser } from './support';
import type { SessionUser } from '../src/session/session';

const health = (demoMode: boolean) => ({ 'GET /health': () => json(200, { status: 'ok', checks: { database: true, routingEngine: false, weatherProvider: true }, demoMode }) });
const server = (demoMode: boolean, user: SessionUser | null = null, extra = {}) => sessionServer({ user }, { ...health(demoMode), ...extra });
const complete = () => rescuer({ profileStatus: 'complete', nextStep: 'home' });

describe('acceso de un clic (S7)', () => {
  it.each([
    ['coordinator', 'coordinador@example.org', () => sessionUser()],
    ['rescuer', 'rescatista1@example.org', complete],
    ['admin', 'admin@example.org', admin],
  ] as const)('«Entrar como…» %s inicia sesión con su cuenta compartida', async (role, email, account) => {
    const { api, state } = server(true);
    state.accounts.set(email, account());
    const { user } = renderApp({ route: '/login', fetch: api.fetch });
    await user.click(await screen.findByRole('button', { name: es.demo.enterAs[role] }));
    await waitFor(() => expect(screen.getByTestId('path').textContent).not.toBe('/login'));
    expect(api.calls.filter((c) => c.path === '/auth/login').map((c) => (c.body as { email: string }).email)).toEqual([email]);
  });

  it('en francés, y sin enlaces a crear cuenta ni a recuperar la contraseña', async () => {
    window.localStorage.setItem('onway.locale', 'fr');
    renderApp({ route: '/login', fetch: server(true).api.fetch, language: 'fr' });
    for (const name of Object.values(fr.demo.enterAs)) expect(await screen.findByRole('button', { name })).toBeTruthy();
    expect(screen.queryByRole('link', { name: fr.login.createAccount })).toBeNull();
    expect(screen.queryByRole('link', { name: fr.login.forgotPassword })).toBeNull();
  });

  it('sin modo demostración, el acceso es el de siempre', async () => {
    const { api } = server(false);
    renderApp({ route: '/login', fetch: api.fetch });
    expect(await screen.findByRole('link', { name: es.login.createAccount })).toBeTruthy();
    await waitFor(() => expect(api.calls.some((c) => c.path === '/health')).toBe(true));
    expect(screen.getByRole('link', { name: es.login.forgotPassword })).toBeTruthy();
    expect(screen.queryByRole('button', { name: es.demo.enterAs.coordinator })).toBeNull();
  });
});

describe('aviso de uso (S8)', () => {
  it.each([
    ['el acceso', '/login', null],
    ['la espera', '/waiting', pending()],
    ['una vista con sesión', '/account', sessionUser()],
  ] as const)('se ve en %s, también sin modo demostración', async (_name, route, user) => {
    renderApp({ route, fetch: server(false, user).api.fetch });
    expect((await screen.findByRole('note')).textContent).toBe(es.app.useNotice);
  });
});

describe('lo restringido se explica y no se ofrece', () => {
  const restricted = es.errors.DEMO_RESTRICTED;

  it.each([
    ['/register', es.register.title],
    ['/forgot-password', es.recovery.forgotTitle],
    ['/reset-password', es.recovery.resetTitle],
  ])('%s no muestra el formulario', async (route, title) => {
    renderApp({ route, fetch: server(true).api.fetch });
    expect(await screen.findByText(restricted)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('Cuenta: sin cambiar la contraseña ni el nombre; el idioma cambia solo en este navegador', async () => {
    const { api } = server(true, sessionUser());
    const { user } = renderApp({ route: '/account', fetch: api.fetch });
    expect(await screen.findByText(restricted)).toBeTruthy();
    expect(screen.queryByLabelText(es.account.password.current)).toBeNull();
    expect(screen.queryByRole('button', { name: es.account.saveName })).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Français' }));
    expect(await screen.findByRole('heading', { level: 1, name: fr.account.title })).toBeTruthy();
    expect(api.calls.filter((call) => call.method === 'PATCH')).toEqual([]);
  });

  it('Mi perfil: sin corregir datos, sin eliminarlos y sin adjuntar certificados; añadir un curso sigue', async () => {
    const { api } = server(true, complete());
    const { user } = renderApp({ route: '/profile', fetch: api.fetch });
    expect((await screen.findAllByText(restricted)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: es.profile.edit })).toBeNull();
    expect(screen.queryByRole('button', { name: es.profile.privacy.delete })).toBeNull();
    await user.click(await screen.findByRole('button', { name: es.profile.skills.add }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(restricted)).toBeTruthy();
    expect(within(dialog).queryByLabelText(es.profile.skills.fields.certificate)).toBeNull();
    expect(within(dialog).getByRole('button', { name: es.profile.skills.save })).toBeTruthy();
  });

  it('Mi perfil incompleto: el motivo en lugar del formulario de alta', async () => {
    renderApp({ route: '/profile', fetch: server(true, rescuer()).api.fetch });
    expect(await screen.findByText(restricted)).toBeTruthy();
    expect(screen.queryByLabelText(es.profile.fields.phone)).toBeNull();
  });

  it('Administración: las solicitudes se ven sin poder decidirlas y el código de invitación no se muestra', async () => {
    const item = { userId: '33333333-3333-4333-8333-333333333333', displayName: 'Persona Ficticia', email: 'ficticia@example.org', status: 'pending', requestedAt: '2026-12-01T10:00:00.000Z' };
    const { api } = server(true, admin(), {
      'GET /admin/signup-requests': () => json(200, { items: [item], page: 1, pageSize: 25, total: 1, counts: { pending: 1, approved: 0, rejected: 0 } }),
    });
    renderApp({ route: '/admin', fetch: api.fetch });
    expect(await screen.findByText('Persona Ficticia')).toBeTruthy();
    expect(await screen.findAllByText(restricted)).toHaveLength(2);
    expect(within(screen.getByRole('region', { name: es.admin.signups.title })).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: es.admin.inviteCode.rotate })).toBeNull();
  });
});

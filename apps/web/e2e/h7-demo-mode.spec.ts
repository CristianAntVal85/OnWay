// H7 (D-36, S1, S7 y S8 de odd/tasks/h7-despliegue.md): la pila publicada, con cuentas compartidas. La `api` se recrea con `DEMO_MODE=true`
// y vuelve a como estaba al terminar. Corre la última (proyecto `demo-mode`): mientras dura, nadie puede registrarse ni gestionar usuarios.
import { expect, test } from '@playwright/test';
import { ACCOUNTS, es, expectNoHorizontalOverflow, fr } from './support/app';
import { setDemoMode } from './support/stack';

test.describe.configure({ mode: 'serial' });

test('without the mode, the access screen offers the usual links and no shared accounts', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('link', { name: es.login.createAccount })).toBeVisible();
  await expect(page.getByRole('note')).toHaveText(es.app.useNotice);
  for (const name of Object.values(es.demo.enterAs)) await expect(page.getByRole('button', { name })).toHaveCount(0);
});

test('Chrome finds nothing that prevents installing the app (S9)', async ({ page }) => {
  await page.goto('/login');
  const session = await page.context().newCDPSession(page);
  const manifest = await session.send('Page.getAppManifest');
  expect(manifest.errors).toEqual([]);
  expect(manifest.url).toMatch(/\/manifest\.webmanifest$/);
  // Un contexto de Playwright es de incógnito, y ahí Chrome nunca ofrece instalar: es lo único que puede faltar.
  const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
  expect(installabilityErrors.map((error) => error.errorId).filter((id) => id !== 'in-incognito')).toEqual([]);
});

test.describe('with DEMO_MODE=true', () => {
  test.setTimeout(120_000);
  test.beforeAll(() => setDemoMode(true));
  test.afterAll(() => setDemoMode(false));

  for (const [role, heading] of [
    ['coordinator', ACCOUNTS.coordinator.email],
    ['rescuer', ACCOUNTS.rescuer.email],
    ['admin', ACCOUNTS.admin.email],
  ] as const) {
    test(`«${es.demo.enterAs[role]}» signs in with one click and the notice stays in sight`, async ({ page }) => {
      await page.goto('/login');
      await page.getByRole('button', { name: es.demo.enterAs[role] }).click();
      await page.waitForURL((url) => !url.pathname.endsWith('/login'));
      await expect(page.getByRole('note')).toHaveText(es.app.useNotice);
      // De lado a lado, sin el ancho máximo de los párrafos.
      const [strip, header] = await Promise.all([page.getByRole('note').boundingBox(), page.getByRole('banner').boundingBox()]);
      expect(strip!.width).toBe(header!.width);
      await page.goto('/account');
      await expect(page.getByText(heading, { exact: true })).toBeVisible();
      await expect(page.getByText(es.errors.DEMO_RESTRICTED)).toBeVisible();
      await expect(page.getByLabel(es.account.password.current)).toHaveCount(0);
    });
  }

  test('at 375 px and in French the access screen fits, with no registration or recovery', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'fr-FR', viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    await page.goto('/login');
    for (const name of Object.values(fr.demo.enterAs)) await expect(page.getByRole('button', { name })).toBeVisible();
    await expect(page.getByRole('link', { name: fr.login.createAccount })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await page.goto('/register');
    await expect(page.getByText(fr.errors.DEMO_RESTRICTED)).toBeVisible();
    await context.close();
  });

  test('the server refuses what the web hides', async ({ request }) => {
    const response = await request.post('/api/v1/auth/password/forgot', { data: { email: ACCOUNTS.rescuer.email } });
    expect(response.status()).toBe(403);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe('DEMO_RESTRICTED');
  });
});

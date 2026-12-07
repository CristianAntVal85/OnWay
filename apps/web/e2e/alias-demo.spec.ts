// Demostración de la issue B-07 (`specs/alias/`, D-35) contra la pila `compose.yml` + `infra/compose.e2e.yml`, en escritorio y en 375 px.
// Las listas construidas antes de H6 enseñan el ALIAS de cada persona, nunca su nombre. La historia, solo con datos de la semilla:
//   1. Un coordinador ve el alias del responsable en la lista de misiones y en el detalle de una misión.
//   2. En el detalle de una ruta, «Creada por» y «Validada por» llevan el alias.
//   3. En un equipo, los miembros salen por su alias; «Añadir miembros» busca por alias y por el nombre no encuentra a nadie (D-AL3).
//   4. El selector «Coordinador responsable» de «Crear misión» ofrece alias (D-AL2).
//   5. El administrador sigue viendo los nombres en su lista de usuarios (D-AL1).
//   6. Una pasada solo con teclado y en francés por el detalle de un equipo y su selector.
// En ninguna de esas vistas aparece el nombre de un miembro de la semilla. No crea ni cambia nada.
import type { Page } from '@playwright/test';
import { ACCOUNTS, fr, heading } from './support/app';
import { es, expect, expectNoHorizontalOverflow, login, openSession, tabTo, test } from './support/demo';
import { demo, seedAlias } from './support/stack';

const MISSION = 'Simulacro ficticio · Circo de Piedrafita'; // en planificación, responsable `coordinador@example.org`
const ROUTE = 'Pradera a la Brecha (ficticia)'; // validada, de `coordinador@example.org`
const TEAM = demo.teams.find((t) => t.name === 'Equipo Valle de Tena')!; // miembros: rescatista2 y rescatista4
const SEED_NAMES = demo.members.map((m) => m.displayName);
const fill = (template: string, vars: Record<string, string | number>) => template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(vars[key]));

test.describe.configure({ mode: 'serial', timeout: 90_000 });

/** Lo que se ve de la página no lleva el nombre de ningún miembro de la semilla (D-35). */
async function expectNoSeedName(scope: ReturnType<Page['locator']>): Promise<void> {
  for (const name of SEED_NAMES) await expect(scope).not.toContainText(name);
}

/** El id de un recurso de la semilla por la API de lectura (sin CSRF: solo GET). */
async function idOf(page: Page, path: string, name: string): Promise<string> {
  const response = await page.request.get(`/api/v1${path}${path.includes('?') ? '&' : '?'}q=${encodeURIComponent(name)}`);
  expect(response.status()).toBe(200);
  const items = ((await response.json()) as { items: { id: string; name: string }[] }).items;
  const found = items.find((item) => item.name === name);
  expect(found, name).toBeTruthy();
  return found!.id;
}

test('the coordinator sees aliases, never names, for the responsible of a mission and the authors of a route', async ({ page }) => {
  const coordinatorAlias = await seedAlias(ACCOUNTS.coordinator.email);
  await login(page, ACCOUNTS.coordinator);

  await page.goto(`/missions?q=${encodeURIComponent(MISSION)}`);
  const card = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: MISSION, exact: true }) });
  await expect(card).toContainText(coordinatorAlias);
  await expectNoSeedName(page.locator('main'));
  await expectNoHorizontalOverflow(page);

  await page.goto(`/missions/${await idOf(page, '/missions?status=planning', MISSION)}`);
  await expect(heading(page, MISSION)).toBeVisible();
  await expect(page.locator('main')).toContainText(coordinatorAlias);
  await expectNoSeedName(page.locator('main'));

  await page.goto(`/routes/${await idOf(page, '/routes', ROUTE)}`);
  await expect(heading(page, ROUTE)).toBeVisible();
  const createdBy = new RegExp(fill(es.routeDetail.versions.createdBy, { name: coordinatorAlias, date: '.+' }));
  await expect(page.getByText(createdBy).first()).toBeVisible();
  await expect(page.getByText(new RegExp(fill(es.routeDetail.versions.validatedBy, { name: coordinatorAlias, date: '.+' }))).first()).toBeVisible();
  await expectNoSeedName(page.locator('main'));
  await expectNoHorizontalOverflow(page);
});

test('a team lists its members by alias, and «Añadir miembros» searches by alias only', async ({ page }) => {
  const D = es.teams.detail;
  const members = [await seedAlias('rescatista2@example.org'), await seedAlias('rescatista4@example.org')];
  await login(page, ACCOUNTS.coordinator);
  await page.goto(`/teams/${await idOf(page, '/teams', TEAM.name)}`);
  await expect(heading(page, TEAM.name)).toBeVisible();
  const region = page.getByRole('region', { name: D.members, exact: true });
  for (const alias of members) await expect(region.getByText(alias, { exact: true })).toBeVisible();
  await expectNoSeedName(page.locator('main'));
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: D.addMembers }).click();
  const dialog = page.getByRole('dialog', { name: fill(es.teams.add.title, { name: TEAM.name }) });
  const search = async (query: string) => {
    await dialog.getByRole('searchbox', { name: es.teams.add.searchLabel }).fill(query);
    await dialog.getByRole('button', { name: es.teams.searchSubmit }).click();
  };
  const aitor = demo.members.find((m) => m.email === ACCOUNTS.rescuer.email)!;
  await search(aitor.displayName.split(' ')[0]!); // por el nombre: nadie (D-AL3)
  await expect(dialog.getByText(fill(es.teams.add.emptySearch, { query: aitor.displayName.split(' ')[0]! }))).toBeVisible();
  const aitorAlias = await seedAlias(ACCOUNTS.rescuer.email);
  await search(aitorAlias);
  await expect(dialog.getByRole('checkbox', { name: new RegExp(`^${aitorAlias}`) })).toBeVisible();
  await expectNoSeedName(dialog);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('«Coordinador responsable» offers aliases, and the administrator still sees names in the user list', async ({ page, roleContext }) => {
  await login(page, ACCOUNTS.coordinator);
  await page.goto('/missions/new');
  const select = page.getByLabel(es.createMission.coordinator);
  await expect(select).toHaveValue(/.+/);
  for (const email of [ACCOUNTS.coordinator.email, ACCOUNTS.coordinatorFr.email]) await expect(select.getByRole('option', { name: await seedAlias(email), exact: true })).toHaveCount(1);
  await expectNoSeedName(select);
  await expectNoHorizontalOverflow(page);

  const admin = await openSession(roleContext, ACCOUNTS.admin);
  await admin.goto('/admin');
  const users = admin.getByRole('region', { name: es.admin.users.title, exact: true });
  await users.getByRole('searchbox', { name: es.admin.users.searchLabel }).fill('coordinador@example.org');
  await users.getByRole('button', { name: es.admin.users.searchSubmit }).click();
  const coordinator = demo.members.find((m) => m.email === ACCOUNTS.coordinator.email)!;
  await expect(users.getByRole('link', { name: coordinator.displayName, exact: true })).toBeVisible(); // D-AL1
});

test('keyboard only, in French: the members of a team and the picker show aliases', async ({ page }) => {
  const D = fr.teams.detail;
  const memberAlias = await seedAlias('rescatista2@example.org');
  await login(page, ACCOUNTS.coordinatorFr);
  await page.goto(`/teams/${await idOf(page, '/teams', TEAM.name)}`);
  await expect(heading(page, TEAM.name)).toBeVisible();
  await expect(page.getByRole('region', { name: D.members, exact: true }).getByText(memberAlias, { exact: true })).toBeVisible();
  await expectNoSeedName(page.locator('main'));

  const open = page.getByRole('button', { name: D.addMembers });
  await tabTo(page, open);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: fill(fr.teams.add.title, { name: TEAM.name }) });
  const searchbox = dialog.getByRole('searchbox', { name: fr.teams.add.searchLabel });
  await expect(searchbox).toBeFocused();
  const aitorAlias = await seedAlias(ACCOUNTS.rescuer.email);
  await page.keyboard.type(aitorAlias);
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('checkbox', { name: new RegExp(`^${aitorAlias}`) })).toBeVisible();
  await expectNoSeedName(dialog);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});

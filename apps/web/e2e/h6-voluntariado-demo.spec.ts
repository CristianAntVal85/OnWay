// Demostración de `H6-voluntariado` (doc 07 §3, plan §1) contra la pila `compose.yml` + `infra/compose.e2e.yml`, en escritorio y en 375 px.
// Todo es ficticio. La historia:
//   1. Un rescatista con el perfil completo abre una misión «E2E …» activa, se ofrece, retira la oferta y se vuelve a ofrecer. Uno con el
//      perfil incompleto no puede (`PROFILE_INCOMPLETE`).
//   2. El coordinador abre «Voluntarios y participantes»: cada fila lleva solo alias, equipos, estado y fecha (D-35). Busca por alias y
//      filtra por equipo.
//   3. Selecciona la página y acepta en bloque; uno retiró su oferta mientras tanto y sale como omitido.
//   4. La ficha: nombre real, teléfono y correo; ni documento ni dirección, y el pie lo recuerda.
//   5. Añade un equipo y un rescatista suelto (entran como aceptados), quita a uno con la confirmación y lo deshace.
//   6. Cierra con «¿Quién participó?»: todos marcados, desmarca a uno; en la base queda `participated` en true y en false.
//   7. Una pasada solo con teclado y en francés: acepta a un voluntario y abre y cierra su ficha.
// Crea por ejecución y formato siete cuentas `e2e-<d|m>-<sello>-v…@example.org` («E2E …»), un equipo «E2E … Voluntariado» y dos misiones
// «E2E … Voluntariado» y «E2E … Voluntariado fr». Al terminar: misiones CERRADAS, equipo ARCHIVADO (código libre) y cuentas DESACTIVADAS.
import type { APIRequestContext, Page } from '@playwright/test';
import { ACCOUNTS, fr, heading } from './support/app';
import { es, expect, expectNoHorizontalOverflow, login, openSession, tabTo, test } from './support/demo';
import { archiveLeftoverE2eTeams, closeLeftoverE2eMissions, createApprovedAccount, createE2eMission, memberAlias, missionAttendance, retireE2eAccounts } from './support/stack';

const STAMP = Date.now().toString(36).slice(-6);
const V = es.volunteers;
const O = es.myMissions.offer;
const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const fill = (template: string, vars: Record<string, string | number>) => template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(vars[key]));

test.describe.configure({ mode: 'serial', timeout: 150_000 });

const tagOf = (info: { project: { name: string } }) => (info.project.name === 'desktop' ? 'd' : 'm');

function dniFor(seed: string): string {
  let n = 0;
  for (const char of seed) n = (n * 31 + char.charCodeAt(0)) % 89_999_999;
  const number = 10_000_000 + n;
  return `${number}${DNI_LETTERS[number % 23]}`;
}

/** Las personas: tres voluntarios, dos del equipo, una que se añade suelta y una con el perfil incompleto. Nombres distintos en la segunda palabra, para que sus alias no se parezcan. */
const PEOPLE = { ana: 'Ana', bea: 'Bea', ciro: 'Ciro', dora: 'Dora', eva: 'Eva', fede: 'Fede', gil: 'Gil' } as const;
type Key = keyof typeof PEOPLE;
const COMPLETE: readonly Key[] = ['ana', 'bea', 'ciro', 'dora', 'eva', 'fede'];
const password = `OnWay-voluntariado-${STAMP}-a`;
const run = {
  tag: 'd' as 'd' | 'm',
  baseURL: 'http://localhost:8080',
  mission: '',
  missionId: '',
  frMission: '',
  frMissionId: '',
  team: '',
  teamId: '',
  people: {} as Record<Key, { email: string; name: string; dni: string; alias: string; userId: string }>,
};

/** Una sesión de API de una persona «E2E …», con su CSRF. */
async function apiAs(playwright: { request: { newContext: (options: { baseURL: string }) => Promise<APIRequestContext> } }, email: string) {
  const api = await playwright.request.newContext({ baseURL: run.baseURL });
  const login = await api.post('/api/v1/auth/login', { data: { email, password } });
  expect(login.status(), `login ${email}`).toBe(200);
  const csrf = ((await login.json()) as { csrfToken: string }).csrfToken;
  const send = async (method: 'POST' | 'PATCH' | 'DELETE' | 'GET', url: string, data?: unknown) => {
    const response = await api.fetch(`/api/v1${url}`, { method, headers: { 'X-CSRF-Token': csrf }, ...(data === undefined ? {} : { data }) });
    const text = await response.text();
    return { status: response.status(), body: (text ? JSON.parse(text) : null) as Record<string, unknown> };
  };
  return { send, dispose: () => api.dispose() };
}

async function apiSend<T>(page: Page, method: 'POST' | 'PATCH' | 'GET', url: string, body?: unknown): Promise<{ status: number; body: T }> {
  const me = (await (await page.request.get('/api/v1/auth/me')).json()) as { csrfToken: string };
  const response = await page.request.fetch(`/api/v1${url}`, { method, data: body, headers: { 'X-CSRF-Token': me.csrfToken } });
  const text = await response.text();
  return { status: response.status(), body: (text ? JSON.parse(text) : null) as T };
}

test.beforeAll(async ({ playwright, browser }, info) => {
  const tag = tagOf(info);
  run.tag = tag;
  run.baseURL = info.project.use.baseURL ?? 'http://localhost:8080';
  run.mission = `E2E ${tag} ${STAMP} Voluntariado`;
  run.frMission = `E2E ${tag} ${STAMP} Voluntariado fr`;
  run.team = `E2E ${tag} ${STAMP} Voluntariado`;
  for (const key of Object.keys(PEOPLE) as Key[]) {
    const email = `e2e-${tag}-${STAMP}-v${key}@example.org`;
    const name = `E2E ${PEOPLE[key]} ${tag}${STAMP}`;
    const dni = dniFor(`${tag}${STAMP}${key}`);
    await createApprovedAccount(email, name, password, 'rescuer');
    run.people[key] = { email, name, dni, alias: '', userId: '' };
    if (!COMPLETE.includes(key)) continue;
    const api = await apiAs(playwright, email);
    const update = await api.send('PATCH', '/my/profile', {
      phone: '+34600000998',
      document: { type: 'dni', number: dni },
      address: { street: 'Calle Inventada', number: '7', postalCode: '22000', locality: 'Ciudad Ficticia', province: 'Huesca', country: 'ES' },
    });
    expect(update.status, JSON.stringify(update.body)).toBe(200);
    await api.dispose();
    run.people[key].alias = await memberAlias(email);
  }

  // El coordinador prepara el equipo (Dora y Eva) y las dos misiones, activas.
  const context = await browser.newContext({ baseURL: run.baseURL });
  const page = await context.newPage();
  await login(page, ACCOUNTS.coordinator);
  for (const key of COMPLETE) {
    const found = await apiSend<{ items: { userId: string; alias: string | null }[] }>(page, 'GET', `/rescuers?q=${encodeURIComponent(run.people[key].alias)}`);
    run.people[key].userId = found.body.items.find((item) => item.alias === run.people[key].alias)!.userId;
  }
  const code = `V${tag.toUpperCase()}${STAMP.slice(-1).toUpperCase()}`;
  const team = await apiSend<{ id: string }>(page, 'POST', '/teams', { name: run.team, locality: 'Jaca', code });
  expect(team.status, JSON.stringify(team.body)).toBe(201);
  run.teamId = team.body.id;
  expect((await apiSend(page, 'POST', `/teams/${run.teamId}/members`, { userIds: [run.people.dora.userId, run.people.eva.userId] })).status).toBeLessThan(300);
  // Al entrar en su primer equipo, el alias gana el código del equipo (Q-36): se vuelve a leer.
  for (const key of ['dora', 'eva'] as const) run.people[key].alias = await memberAlias(run.people[key].email);
  run.missionId = await createE2eMission(page, run.mission);
  run.frMissionId = await createE2eMission(page, run.frMission);
  for (const id of [run.missionId, run.frMissionId]) expect((await apiSend(page, 'POST', `/missions/${id}/activate`, { confirmWithoutValidatedRoute: true })).status).toBeLessThan(300);
  await context.close();
});

// eslint-disable-next-line no-empty-pattern -- Playwright exige desestructurar el primer argumento aunque no se use ninguno
test.afterAll(async ({}, info) => {
  const tag = tagOf(info);
  await closeLeftoverE2eMissions(`E2E ${tag} ${STAMP} %`);
  await archiveLeftoverE2eTeams(`E2E ${tag} ${STAMP} %`);
  await retireE2eAccounts(`e2e-${tag}-${STAMP}-%@example.org`);
});

const inbox = (page: Page) => page.getByRole('list', { name: V.list.label });
const rowOf = (page: Page, alias: string) =>
  inbox(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: fill(V.list.open, { alias }) }) });

test('a rescuer offers, withdraws and offers again; with the profile incomplete the server refuses', async ({ page, playwright }) => {
  const { ana, bea, ciro, dora, gil } = run.people;
  await login(page, { email: ana.email, password });
  await page.goto(`/missions/${run.missionId}`);
  const offer = page.getByRole('region', { name: O.title });
  await expect(offer.getByText(O.privacy)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await offer.getByRole('button', { name: O.offer }).click();
  await expect(offer.getByText(O.offered)).toBeFocused();
  await expect(page.getByText(es.myMissions.participation.status.pending, { exact: true })).toBeVisible();
  await offer.getByRole('button', { name: O.withdraw }).click();
  await expect(offer.getByText(O.withdrawn)).toBeFocused();
  await expect(page.getByText(es.myMissions.participation.status.withdrawn, { exact: true })).toBeVisible();
  await offer.getByRole('button', { name: O.offer }).click();
  await expect(offer.getByRole('button', { name: O.withdraw })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  // Bea, Ciro y Dora (del equipo) se ofrecen por la API; Gil, con el perfil incompleto, no puede.
  for (const person of [bea, ciro, dora]) {
    const api = await apiAs(playwright, person.email);
    expect((await api.send('POST', `/my/missions/${run.missionId}/offer`)).status).toBe(201);
    await api.dispose();
  }
  const incomplete = await apiAs(playwright, gil.email);
  const refused = await incomplete.send('POST', `/my/missions/${run.missionId}/offer`);
  expect(refused.status).toBe(403);
  expect((refused.body.error as { code: string }).code).toBe('PROFILE_INCOMPLETE');
  await incomplete.dispose();
});

test('the coordinator reads the inbox by alias only, searches and filters, and accepts the page with one skipped', async ({ page, playwright }) => {
  const { ana, bea, ciro, dora } = run.people;
  await login(page, ACCOUNTS.coordinator);
  await page.goto(`/missions/${run.missionId}`);
  await page.getByRole('link', { name: V.section.open }).click();
  await expect(heading(page, V.title)).toBeVisible();
  await expect(page.getByRole('tab', { name: fill(V.tabs.pending, { count: 4 }) })).toHaveAttribute('aria-selected', 'true');
  for (const person of [ana, bea, ciro, dora]) await expect(rowOf(page, person.alias)).toBeVisible();
  // Solo alias: ni el nombre, ni el correo, ni el teléfono de nadie.
  for (const person of [ana, bea, ciro, dora]) await expect(inbox(page)).not.toContainText(person.name);
  await expect(inbox(page)).not.toContainText(/@|\+34/);
  await expect(rowOf(page, dora.alias)).toContainText(`${run.team} · Jaca`);
  await expect(rowOf(page, ana.alias)).toContainText(V.list.noTeam);
  await expectNoHorizontalOverflow(page);

  // Buscar por alias y filtrar por equipo.
  await page.getByRole('searchbox', { name: V.filters.searchLabel }).fill(bea.alias);
  await page.getByRole('button', { name: V.filters.searchSubmit }).click();
  await expect(inbox(page).getByRole('listitem')).toHaveCount(1);
  await expect(rowOf(page, bea.alias)).toBeVisible();
  await page.getByRole('searchbox', { name: V.filters.searchLabel }).fill('');
  await page.getByRole('button', { name: V.filters.searchSubmit }).click();
  await page.getByLabel(V.filters.team, { exact: true }).selectOption({ label: `${run.team} · Jaca` });
  await expect(inbox(page).getByRole('listitem')).toHaveCount(1);
  await expect(rowOf(page, dora.alias)).toBeVisible();
  await page.getByLabel(V.filters.team, { exact: true }).selectOption({ label: V.filters.allTeams });
  await expect(inbox(page).getByRole('listitem')).toHaveCount(4);

  // Seleccionar la página; Ciro retira su oferta mientras tanto: se aceptan 3 y él sale como omitido.
  await page.getByRole('checkbox', { name: V.selection.page }).check();
  await expect(page.getByText(fill(V.selection.count, { count: 4 }))).toBeVisible();
  const api = await apiAs(playwright, ciro.email);
  expect((await api.send('DELETE', `/my/missions/${run.missionId}/offer`)).status).toBe(200);
  await api.dispose();
  await page.getByRole('button', { name: V.actions.accept }).click();
  await expect(page.getByText(`${fill(V.result.accept, { count: 3 })} ${fill(V.result.skipped, { count: 1 })}`)).toBeFocused();
  await expect(page.getByRole('tab', { name: fill(V.tabs.accepted, { count: 3 }) })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('the volunteer card shows the real name and the contact, and never the document nor the address', async ({ page }) => {
  const { ana } = run.people;
  await login(page, ACCOUNTS.coordinator);
  await page.goto(`/missions/${run.missionId}/volunteers?tab=accepted`);
  await rowOf(page, ana.alias)
    .getByRole('button', { name: fill(V.list.open, { alias: ana.alias }) })
    .click();
  const card = page.getByRole('complementary', { name: V.card.title });
  await expect(card.getByRole('heading', { level: 2, name: ana.name })).toBeFocused();
  await expect(card.getByRole('link', { name: '+34600000998' })).toHaveAttribute('href', 'tel:+34600000998');
  await expect(card.getByRole('link', { name: ana.email })).toBeVisible();
  await expect(card.getByText(V.card.footer)).toBeVisible();
  await expect(card).not.toContainText(ana.dni);
  await expect(card).not.toContainText('Calle Inventada');
  await expectNoHorizontalOverflow(page);
  await card.getByRole('button', { name: V.card.close }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('button', { name: fill(V.list.open, { alias: ana.alias }) })).toBeFocused();
});

test('the coordinator adds a team and a single rescuer, removes one with the count and undoes it', async ({ page }) => {
  const { fede } = run.people;
  await login(page, ACCOUNTS.coordinator);
  await page.goto(`/missions/${run.missionId}`);
  const section = page.getByRole('region', { name: V.section.title });

  // El equipo: Dora ya estaba aceptada; entra Eva.
  await section.getByRole('button', { name: V.section.addTeams }).click();
  const teams = page.getByRole('dialog', { name: V.addTeams.title });
  await teams.getByRole('checkbox', { name: new RegExp(`^${run.team} · Jaca`) }).check();
  await expectNoHorizontalOverflow(page);
  await teams.getByRole('button', { name: V.addTeams.confirm }).click();
  await expect(section.getByText(fill(V.section.added, { added: 1, alreadyPresent: 1 }))).toBeVisible();
  await expect(section.getByText(`${run.team} · Jaca`)).toBeVisible();

  // Un rescatista suelto, buscado por su alias: el selector no enseña su nombre.
  await section.getByRole('button', { name: V.section.addParticipants }).click();
  const people = page.getByRole('dialog', { name: V.addParticipants.title });
  await people.getByRole('searchbox', { name: V.addParticipants.searchLabel }).fill(fede.alias);
  await people.getByRole('button', { name: V.addParticipants.searchSubmit }).click();
  await people.getByRole('checkbox', { name: new RegExp(fede.alias) }).check();
  await expect(people).not.toContainText(fede.name);
  await people.getByRole('button', { name: V.addParticipants.confirm }).click();
  await expect(section.getByText(fill(V.section.added, { added: 1, alreadyPresent: 0 }))).toBeVisible();

  // Quitar a Fede, con la confirmación que da el número, y deshacerlo.
  await page.goto(`/missions/${run.missionId}/volunteers?tab=accepted`);
  await expect(page.getByRole('tab', { name: fill(V.tabs.accepted, { count: 5 }) })).toBeVisible();
  await page.getByRole('checkbox', { name: fill(V.list.select, { alias: fede.alias }) }).check();
  await page.getByRole('button', { name: V.actions.remove }).click();
  const remove = page.getByRole('dialog', { name: V.remove.title });
  await expect(remove.getByText(fill(V.remove.description, { count: 1 }))).toBeVisible();
  await expect(remove.getByRole('button', { name: V.remove.cancel })).toBeFocused();
  await remove.getByRole('button', { name: fill(V.remove.confirm, { count: 1 }) }).click();
  await expect(page.getByText(fill(V.result.remove, { count: 1 }))).toBeFocused();
  await expect(rowOf(page, fede.alias)).toHaveCount(0);
  await page.getByRole('button', { name: V.result.undo }).click();
  await expect(page.getByText(fill(V.result.undone, { count: 1 }))).toBeFocused();
  await expect(rowOf(page, fede.alias)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('closing asks who took part: all checked, one unchecked, and the database keeps true and false', async ({ page }) => {
  const { ana, bea, dora, eva, fede } = run.people;
  await login(page, ACCOUNTS.coordinator);
  await page.goto(`/missions/${run.missionId}`);
  await page.getByRole('button', { name: es.missionDetail.lifecycle.close }).click();
  const dialog = page.getByRole('dialog', { name: V.attendance.title });
  await expect(dialog.getByText(V.attendance.notice)).toBeVisible();
  for (const person of [ana, bea, dora, eva, fede]) await expect(dialog.getByRole('checkbox', { name: new RegExp(person.alias) })).toBeChecked();
  await expect(dialog.getByText(fill(V.attendance.summary, { count: 5, total: 5 }))).toBeVisible();
  await dialog.getByRole('button', { name: V.attendance.unmarkAll }).click();
  await expect(dialog.getByText(fill(V.attendance.summary, { count: 0, total: 5 }))).toBeVisible();
  await dialog.getByRole('button', { name: V.attendance.markAll, exact: true }).click();
  await dialog.getByRole('checkbox', { name: new RegExp(fede.alias) }).uncheck();
  await expect(dialog.getByText(fill(V.attendance.summary, { count: 4, total: 5 }))).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole('button', { name: es.missionDetail.lifecycle.closeDialog.confirm }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(es.missionDetail.lifecycle.closed)).toBeVisible();

  expect(await missionAttendance(run.mission)).toEqual({ [ana.alias]: true, [bea.alias]: true, [dora.alias]: true, [eva.alias]: true, [fede.alias]: false });
});

test('keyboard only and in French: accept a volunteer, then open and close the card', async ({ roleContext, playwright }) => {
  const F = fr.volunteers;
  const { bea } = run.people;
  const api = await apiAs(playwright, bea.email);
  expect((await api.send('POST', `/my/missions/${run.frMissionId}/offer`)).status).toBe(201);
  await api.dispose();

  const coordinator = await openSession(roleContext, ACCOUNTS.coordinatorFr);
  await coordinator.goto(`/missions/${run.frMissionId}/volunteers`);
  await expect(heading(coordinator, F.title)).toBeVisible();
  const box = coordinator.getByRole('checkbox', { name: fill(F.list.select, { alias: bea.alias }) });
  await tabTo(coordinator, box);
  await coordinator.keyboard.press('Space');
  await expect(box).toBeChecked();
  await tabTo(coordinator, coordinator.getByRole('button', { name: F.actions.accept }));
  await coordinator.keyboard.press('Enter');
  await expect(coordinator.getByText(fill(F.result.accept, { count: 1 }))).toBeFocused();

  await coordinator.goto(`/missions/${run.frMissionId}/volunteers?tab=accepted`);
  const open = coordinator.getByRole('button', { name: fill(F.list.open, { alias: bea.alias }) });
  await tabTo(coordinator, open);
  await coordinator.keyboard.press('Enter');
  const card = coordinator.getByRole('complementary', { name: F.card.title });
  await expect(card.getByRole('heading', { level: 2, name: bea.name })).toBeFocused();
  await expect(card.getByText(F.card.footer)).toBeVisible();
  await tabTo(coordinator, card.getByRole('button', { name: F.card.close }));
  await coordinator.keyboard.press('Enter');
  await expect(open).toBeFocused();
  await expectNoHorizontalOverflow(coordinator);
});

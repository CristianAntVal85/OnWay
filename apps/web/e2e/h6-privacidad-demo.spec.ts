// Demostración de `H6-privacidad` (doc 07 §3, plan §1) contra la pila `compose.yml` + `infra/compose.e2e.yml`, en escritorio y en 375 px.
// Todo es ficticio. La historia:
//   1. Historial: un rescatista «E2E …» se ofrece a una misión «E2E …», el coordinador lo acepta, añade a otro y la cierra marcando solo
//      al primero. En Mi perfil, «Historial de misiones» enseña la misión al primero; al desmarcado no le sale (RN-19, D-27).
//   2. Lectura auditada: el administrador pulsa «Ver datos sensibles» en la ficha, tras el aviso; ve documento y dirección, y la línea
//      con los dos nombres en «Registro de accesos» (INV-19, D-AL1). También ve el historial del rescatista en la ficha.
//   3. Quién accedió: el rescatista ve en «Mis datos y privacidad» la lectura del administrador y la apertura de su certificado por el
//      coordinador, cada una con su alias y su rol, nunca con el nombre (D-P2).
//   4. Descargar: baja un JSON con perfil, contacto, documento, dirección, cursos, participaciones, historial y accesos (D-P3).
//   5. Borrar: contraseña y ELIMINAR; la sesión se cierra y ya no puede entrar. El coordinador lo ve como «Participante anónimo» en la
//      bandeja y en el historial de la misión; en la base, la participación sigue con `participated = true`, el alias es NULL, no queda
//      ningún dato personal, el certificado ya no está en el almacenamiento y hay una fila `personal_data_deleted` (INV-22, D-P1, D-P6).
// En 375 px, todo lo que hace el rescatista es solo con teclado y en francés.
// Crea por ejecución y formato dos cuentas `e2e-<d|m>-<sello>-p…@example.org` («E2E …») y una misión «E2E … Privacidad». Al terminar: la
// misión CERRADA (ya lo está), la cuenta que no se borró DESACTIVADA y la borrada, anonimizada (no se puede deshacer: es lo que se demuestra).
import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { ACCOUNTS, fr, heading } from './support/app';
import { es, expect, expectNoHorizontalOverflow, login, openSession, tabTo, test } from './support/demo';
import { certificateKeysOf, closeLeftoverE2eMissions, createApprovedRescuer, demo, deletedPersonState, fileStored, memberAlias, retireE2eAccounts, seedAlias } from './support/stack';

const STAMP = Date.now().toString(36).slice(-6);
const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('certificado ficticio de la demostración E2E\n%%EOF\n')]);
/** Los nombres reales del administrador y del coordinador de la semilla: los ve el administrador en el registro (D-AL1), nunca el rescatista. */
const demoAdminName = () => demo.members.find((m) => m.email === ACCOUNTS.admin.email)!.displayName;
const demoCoordinatorName = () => demo.members.find((m) => m.email === ACCOUNTS.coordinator.email)!.displayName;
const fill = (template: string, vars: Record<string, string | number>) => template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(vars[key]));

test.describe.configure({ mode: 'serial', timeout: 150_000 });

const tagOf = (info: { project: { name: string } }) => (info.project.name === 'desktop' ? 'd' : 'm');

function dniFor(seed: string): string {
  let n = 0;
  for (const char of seed) n = (n * 31 + char.charCodeAt(0)) % 89_999_999;
  const number = 10_000_000 + n;
  return `${number}${DNI_LETTERS[number % 23]}`;
}

interface Person {
  email: string;
  name: string;
  dni: string;
  alias: string;
  userId: string;
}
const password = `OnWay-privacidad-${STAMP}-a`;
const run = {
  tag: 'd' as 'd' | 'm',
  baseURL: 'http://localhost:8080',
  mission: '',
  missionId: '',
  uno: {} as Person,
  dos: {} as Person,
};
/** En 375 px el rescatista usa solo el teclado y la web en francés. */
const keyboard = () => run.tag === 'm';
const T = () => (keyboard() ? fr : es);

/** Una sesión de API de una persona, con su CSRF. */
async function apiAs(playwright: { request: { newContext: (options: { baseURL: string }) => Promise<APIRequestContext> } }, email: string, secret = password) {
  const api = await playwright.request.newContext({ baseURL: run.baseURL });
  const login = await api.post('/api/v1/auth/login', { data: { email, password: secret } });
  expect(login.status(), `login ${email}`).toBe(200);
  const csrf = ((await login.json()) as { csrfToken: string }).csrfToken;
  const send = async <T = Record<string, unknown>>(method: 'POST' | 'PATCH' | 'DELETE' | 'GET', url: string, data?: unknown) => {
    const response = await api.fetch(`/api/v1${url}`, { method, headers: { 'X-CSRF-Token': csrf }, ...(data === undefined ? {} : { data }) });
    const text = await response.text();
    return { status: response.status(), body: (text ? JSON.parse(text) : null) as T };
  };
  const upload = async (file: Buffer) => {
    const response = await api.post('/api/v1/files', {
      headers: { 'X-CSRF-Token': csrf },
      multipart: { purpose: 'certificate', file: { name: 'certificado.pdf', mimeType: 'application/pdf', buffer: file } },
    });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()) as { id: string };
  };
  return { send, upload, dispose: () => api.dispose() };
}

/** Pulsa un control: con el ratón en escritorio; solo con el teclado (Tab y Enter) en la pasada de 375 px. */
async function press(page: Page, target: Locator): Promise<void> {
  if (!keyboard()) return target.click();
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

/** Escribe en un campo: con un clic y `fill` en escritorio; llegando con Tab y tecleando en 375 px. */
async function write(page: Page, target: Locator, text: string): Promise<void> {
  if (!keyboard()) return target.fill(text);
  await tabTo(page, target);
  await page.keyboard.type(text);
}

/**
 * La página del rescatista principal. En 375 px, tras entrar (el apoyo `login` usa los textos en español), la web queda en francés para
 * todo lo que sigue, incluida la pantalla de acceso con el aviso de datos eliminados.
 */
async function rescuerPage(roleContext: Parameters<typeof openSession>[0]): Promise<Page> {
  const page = await openSession(roleContext, { email: run.uno.email, password });
  if (keyboard()) await page.evaluate(() => window.localStorage.setItem('onway.locale', 'fr'));
  return page;
}

test.beforeAll(async ({ playwright }, info) => {
  const tag = tagOf(info);
  run.tag = tag;
  run.baseURL = info.project.use.baseURL ?? 'http://localhost:8080';
  run.mission = `E2E ${tag} ${STAMP} Privacidad`;
  for (const key of ['uno', 'dos'] as const) {
    const email = `e2e-${tag}-${STAMP}-p${key}@example.org`;
    const name = `E2E ${key === 'uno' ? 'Ursula' : 'Dario'} ${tag}${STAMP}`;
    const dni = dniFor(`${tag}${STAMP}p${key}`);
    await createApprovedRescuer(email, name, password, key === 'uno' && tag === 'm' ? 'fr' : 'es');
    const api = await apiAs(playwright, email);
    const update = await api.send('PATCH', '/my/profile', {
      phone: '+34600000997',
      document: { type: 'dni', number: dni },
      address: { street: 'Calle Inventada', number: '9', postalCode: '22000', locality: 'Ciudad Ficticia', province: 'Huesca', country: 'ES' },
    });
    expect(update.status, JSON.stringify(update.body)).toBe(200);
    if (key === 'uno') {
      // Un curso con su certificado inventado: el coordinador lo abrirá (INV-26) y al borrar desaparecerá del almacenamiento (D-P6).
      const file = await api.upload(PDF);
      const skill = await api.send('POST', '/my/skills', { name: 'Curso ficticio E2E', kind: 'course', certificateFileId: file.id });
      expect(skill.status, JSON.stringify(skill.body)).toBe(201);
    }
    await api.dispose();
    run[key] = { email, name, dni, alias: await memberAlias(email), userId: '' };
  }

  // El coordinador abre la misión; Ursula se ofrece y él la acepta; añade a Dario; abre el certificado de Ursula; y cierra marcando solo a ella.
  const coordinator = await apiAs(playwright, ACCOUNTS.coordinator.email, ACCOUNTS.coordinator.password);
  const created = await coordinator.send<{ id: string }>('POST', '/missions', { name: run.mission, target: { source: 'coordinates', lat: 42.6, lon: 0.1 } });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  run.missionId = created.body.id;
  expect((await coordinator.send('POST', `/missions/${run.missionId}/activate`, { confirmWithoutValidatedRoute: true })).status).toBeLessThan(300);
  for (const key of ['uno', 'dos'] as const) {
    const found = await coordinator.send<{ items: { userId: string; alias: string | null }[] }>('GET', `/rescuers?q=${encodeURIComponent(run[key].alias)}`);
    run[key].userId = found.body.items.find((item) => item.alias === run[key].alias)!.userId;
  }
  const uno = await apiAs(playwright, run.uno.email);
  expect((await uno.send('POST', `/my/missions/${run.missionId}/offer`)).status).toBe(201);
  const skills = await uno.send<{ items: { id: string }[] }>('GET', '/my/skills');
  await uno.dispose();
  const pending = await coordinator.send<{ items: { id: string }[] }>('GET', `/missions/${run.missionId}/participations?status=pending`);
  const accept = await coordinator.send('POST', `/missions/${run.missionId}/participations/bulk`, { action: 'accept', selection: { mode: 'ids', ids: pending.body.items.map((i) => i.id) } });
  expect(accept.status, JSON.stringify(accept.body)).toBe(200);
  expect((await coordinator.send('POST', `/missions/${run.missionId}/participations`, { userIds: [run.dos.userId] })).status).toBeLessThan(300);
  expect((await coordinator.send('POST', `/skills/${skills.body.items[0]!.id}/certificate-link`)).status).toBe(200);
  const accepted = await coordinator.send<{ items: { id: string; alias: string }[] }>('GET', `/missions/${run.missionId}/participations?status=accepted`);
  const attendance = accepted.body.items.map((item) => ({ participationId: item.id, participated: item.alias === run.uno.alias }));
  expect(attendance.filter((a) => a.participated)).toHaveLength(1);
  const closed = await coordinator.send('POST', `/missions/${run.missionId}/close`, { attendance });
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  await coordinator.dispose();
});

// eslint-disable-next-line no-empty-pattern -- Playwright exige desestructurar el primer argumento aunque no se use ninguno
test.afterAll(async ({}, info) => {
  const tag = tagOf(info);
  await closeLeftoverE2eMissions(`E2E ${tag} ${STAMP} %`);
  await retireE2eAccounts(`e2e-${tag}-${STAMP}-%@example.org`);
});

test('the confirmed rescuer sees the mission in their history; the unmarked one does not', async ({ roleContext, playwright }) => {
  const L = T();
  const page = await rescuerPage(roleContext);
  await page.goto('/profile');
  const history = page.getByRole('region', { name: L.profile.history.title });
  await expect(history.getByText(run.mission)).toBeVisible();
  await expect(history).toContainText(L.profile.history.noTeam);
  await expect(history.getByRole('button')).toHaveCount(0); // solo lectura (INV-21)
  await expectNoHorizontalOverflow(page);

  const dos = await apiAs(playwright, run.dos.email);
  const theirs = await dos.send<{ total: number }>('GET', '/my/history');
  expect(theirs.body.total).toBe(0);
  await dos.dispose();
});

test('the administrator reads the sensitive data after the warning, and the register shows the line with both names', async ({ page }) => {
  const S = es.admin.sensitive;
  const A = es.admin.audit;
  await login(page, ACCOUNTS.admin);
  await page.goto(`/admin/users/${run.uno.userId}`);
  await expect(heading(page, run.uno.name)).toBeVisible();
  await expect(page.getByRole('region', { name: es.admin.history.title }).getByText(run.mission)).toBeVisible();
  await page.getByRole('button', { name: S.show }).click();
  const dialog = page.getByRole('dialog', { name: fill(S.dialogTitle, { name: run.uno.name }) });
  await expect(dialog.getByText(S.dialogBody)).toBeVisible();
  await expect(dialog.getByRole('button', { name: S.cancel })).toBeFocused();
  await expect(dialog).not.toContainText(run.uno.dni);
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole('button', { name: S.confirm }).click();
  await expect(dialog).toContainText(run.uno.dni);
  await expect(dialog).toContainText('Calle Inventada 9, 22000 Ciudad Ficticia, Huesca');
  await expect(dialog.getByRole('button', { name: S.close })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(run.uno.dni);

  await page.getByRole('link', { name: es.admin.user.auditLink }).click();
  const log = page.getByRole('region', { name: A.title });
  await expect(log.getByText(fill(A.personFilter, { name: run.uno.name }))).toBeVisible();
  await expect(log.getByRole('checkbox', { name: A.onlyPersonal })).toBeChecked();
  const read = log.getByRole('listitem').filter({ hasText: A.actions.sensitive_data_read });
  await expect(read).toHaveCount(1);
  await expect(read).toContainText(demoAdminName());
  await expect(read).toContainText(run.uno.name);
  await expect(log.getByRole('listitem').filter({ hasText: A.actions.certificate_opened })).toContainText(demoCoordinatorName());
  await expectNoHorizontalOverflow(page);
});

test('the rescuer sees who accessed their data, by alias and role, and downloads everything', async ({ roleContext }) => {
  const L = T();
  const P = L.profile.privacy;
  const page = await rescuerPage(roleContext);
  await page.goto('/profile');
  const privacy = page.getByRole('region', { name: P.title });
  const admin = await seedAlias(ACCOUNTS.admin.email);
  const coordinator = await seedAlias(ACCOUNTS.coordinator.email);
  await expect(privacy.getByRole('listitem').filter({ hasText: P.actions.sensitive_data_read })).toContainText(`${admin} (${P.roles.admin})`);
  await expect(privacy.getByRole('listitem').filter({ hasText: P.actions.certificate_opened })).toContainText(`${coordinator} (${P.roles.coordinator})`);
  await expect(privacy).not.toContainText(demoAdminName());
  await expect(privacy).not.toContainText(demoCoordinatorName());
  await expectNoHorizontalOverflow(page);

  const downloading = page.waitForEvent('download');
  await press(page, privacy.getByRole('button', { name: P.download }));
  const file = await downloading;
  const data = JSON.parse(await readFile((await file.path())!, 'utf8')) as {
    account: { email: string };
    profile: { phone: string; document: { number: string }; address: { street: string } };
    skills: unknown[];
    participations: unknown[];
    history: { missionName: string }[];
    accessLog: unknown[];
  };
  expect(data.account.email).toBe(run.uno.email);
  expect(data.profile.phone).toBe('+34600000997');
  expect(data.profile.document.number).toBe(run.uno.dni);
  expect(data.profile.address.street).toBe('Calle Inventada');
  expect(data.skills).toHaveLength(1);
  expect(data.participations).toHaveLength(1);
  expect(data.history.map((h) => h.missionName)).toEqual([run.mission]);
  expect(data.accessLog.length).toBeGreaterThanOrEqual(2);
});

test('deleting the data closes the session for good; the coordinator sees an anonymous participant; the database keeps the participation', async ({ roleContext, page }) => {
  const L = T();
  const P = L.profile.privacy;
  const [certificate] = await certificateKeysOf(run.uno.email);
  expect(certificate).toBeTruthy();
  expect(await fileStored(certificate!)).toBe(true);

  const rescuer = await rescuerPage(roleContext);
  await rescuer.goto('/profile');
  await press(rescuer, rescuer.getByRole('button', { name: P.delete }));
  const dialog = rescuer.getByRole('dialog', { name: P.deleteTitle });
  await expect(dialog.getByText(P.deleteKeeps)).toBeVisible();
  await expect(dialog.getByRole('button', { name: P.cancel })).toBeFocused();
  await expectNoHorizontalOverflow(rescuer);
  await write(rescuer, dialog.getByLabel(P.password), password);
  await write(rescuer, dialog.getByLabel(P.confirmLabel), 'ELIMINAR');
  await press(rescuer, dialog.getByRole('button', { name: P.deleteSubmit }));
  await expect(rescuer.getByText(L.session.dataDeleted)).toBeVisible();
  await expect(rescuer).toHaveURL(/\/login/);
  // Ya no puede entrar.
  const again = await rescuer.request.post('/api/v1/auth/login', { data: { email: run.uno.email, password } });
  expect(again.status()).toBe(401);

  // El coordinador: «Participante anónimo» en la bandeja y en el historial de la misión.
  await login(page, ACCOUNTS.coordinator);
  await page.goto(`/missions/${run.missionId}/volunteers?tab=accepted`);
  const inbox = page.getByRole('list', { name: es.volunteers.list.label });
  await expect(inbox.getByRole('button', { name: fill(es.volunteers.list.open, { alias: es.common.anonymous }) })).toBeVisible();
  await expect(inbox).not.toContainText(run.uno.alias);
  await page.goto(`/missions/${run.missionId}`);
  const missionHistory = page.getByRole('region', { name: es.missionDetail.history.title });
  await missionHistory.getByRole('button', { name: es.missionDetail.history.showMore }).click();
  const offered = missionHistory.getByRole('listitem').filter({ hasText: es.missionDetail.history.actions.participation_offered });
  await expect(offered).toContainText(fill(es.missionDetail.history.by, { actor: es.common.anonymous }));
  await expect(missionHistory).not.toContainText(run.uno.alias);
  await expectNoHorizontalOverflow(page);

  // En la base: la participación sigue confirmada, sin alias ni datos personales; el certificado ya no está; una fila de la eliminación.
  expect(await deletedPersonState(run.uno.userId)).toEqual({ anonymized: true, aliasNull: true, personalRows: 0, participated: { [run.mission]: true }, deletedRows: 1 });
  await expect.poll(() => fileStored(certificate!)).toBe(false);

  // Y el administrador ve la eliminación en el registro (no es un acceso a datos: se quita el filtro por defecto).
  const admin = await openSession(roleContext, ACCOUNTS.admin);
  await admin.goto('/admin?audit.all=1&audit.action=personal_data_deleted');
  const log = admin.getByRole('region', { name: es.admin.audit.title });
  await expect(log.getByRole('listitem').filter({ hasText: es.admin.audit.actions.personal_data_deleted }).first()).toBeVisible();
});

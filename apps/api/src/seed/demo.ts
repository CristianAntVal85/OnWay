import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Address, DocumentInput, Phone, RouteSegment, SkillFields } from '@onway/contracts';
import { z } from 'zod';
import type { RoadStretch } from '../routes/route-measurement.js';

const EXAMPLE_ORG = /^[^@\s]+@example\.org$/i;
const Email = z.string().max(254).regex(EXAMPLE_ORG, 'demo emails must be on example.org (RFC 2606): nothing here is real (R-10)');

const Key = z.string().min(1).max(40);
const Locale = z.enum(['es', 'fr']);

/**
 * A completed signup (H5-perfil, D-P8): phone, an invented identity document with a valid control letter and an invented address, checked
 * with the same contract schemas as `updateMyProfile`. The seed encrypts them with the API's keys; the file never holds ciphertext.
 */
const DemoProfile = z.strictObject({ phone: Phone, document: DocumentInput, address: Address });

/**
 * A course or skill of a rescuer (H5-habilidades, RF-808): the fields of `createMySkill`, checked with the same schema, and `certificate`,
 * which asks the seed to attach the invented demonstration PDF (only a course has one, D-29).
 */
const DemoSkill = SkillFields.omit({ certificateFileId: true })
  .extend({ certificate: z.boolean().default(false) })
  .superRefine((skill, ctx) => {
    if (skill.certificate && skill.kind !== 'course') ctx.addIssue({ code: 'custom', path: ['certificate'], message: 'only a course has a certificate' });
    if (skill.issuedOn && skill.expiresOn && skill.expiresOn < skill.issuedOn) ctx.addIssue({ code: 'custom', path: ['expiresOn'], message: 'the expiry precedes the date' });
  });

const DemoMember = z.strictObject({
  key: Key,
  email: Email,
  displayName: z.string().trim().min(1).max(120),
  locale: Locale,
  role: z.enum(['admin', 'coordinator', 'rescuer']),
  /** Only rescuers. Without it the rescuer keeps an incomplete profile (the «complete your profile» case). */
  profile: DemoProfile.optional(),
  /** Only rescuers: up to 3 entries, each name once (the seed is idempotent by name). */
  skills: z.array(DemoSkill).max(3).default([]),
});

const DemoApplicant = z.strictObject({ key: Key, email: Email, displayName: z.string().trim().min(1).max(120), locale: Locale });

const DemoTeam = z.strictObject({
  name: z.string().trim().min(1).max(120),
  locality: z.string().trim().min(1).max(120),
  /** Three characters, unique in the organization (D-E1): the locality code of the alias of its members (Q-36). */
  code: z.string().regex(/^[A-Z0-9]{3}$/),
  /** Keys of rescuers (INV-23: a team has a locality; members are rescuers of the organization). */
  members: z.array(Key),
});

const DemoPoint = z.strictObject({
  kind: z.enum(['origin', 'waypoint', 'rendezvous']),
  name: z.string().trim().min(1).max(120),
  note: z.string().trim().min(1).max(500).optional(),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

/**
 * A route of the library put in a made-up mission (H4-T7, P1), the way `addMissionRoutes` would leave it. The pinned version is the last validated one
 * (or the last, if none is validated) unless `version` says otherwise; `unavailable` marks it as such, with its line of the history.
 */
const DemoMissionRoute = z.strictObject({
  /** Name of a route of `routes`. */
  route: z.string().trim().min(3).max(160),
  version: z.number().int().min(1).max(10).optional(),
  unavailable: z.boolean().default(false),
  /** Name of the origin of the mission the route starts from. */
  origin: z.string().trim().min(1).max(120).optional(),
});

/** A made-up mission (P4 b). Altitudes are not in the file: the seed asks the configured `ElevationProvider`, as the API does (RN-07). */
const DemoMission = z.strictObject({
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().min(1).max(2000).optional(),
  status: z.enum(['planning', 'active', 'closed']),
  /** Key of a coordinator of `members`. */
  coordinator: Key,
  target: z.strictObject({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), label: z.string().trim().min(1).max(200).optional() }),
  points: z.array(DemoPoint),
  /** Routes of the library that this mission uses; only a mission that is not closed can have them (INV-11). */
  routes: z.array(DemoMissionRoute).default([]),
  /** Codes of `teams` assigned to the mission (H6-voluntariado, RF-802): their members enter as Accepted, as `addMissionTeams` would leave them. */
  teams: z.array(z.string().regex(/^[A-Z0-9]{3}$/)).default([]),
  /** Keys of rescuers of `members` who offered themselves and wait for an answer (Pendiente, RF-605). Only in an active mission. */
  volunteers: z.array(Key).default([]),
  /**
   * Only for a closed mission (H6-privacidad): rescuers of `members` accepted by the coordinator, and which of them the close marks as
   * having taken part (RF-208, RN-19). The confirmed ones see the mission in their history; the others do not (D-27).
   */
  attendance: z.strictObject({ participated: z.array(Key).min(1), notParticipated: z.array(Key).default([]) }).optional(),
});

/** A made-up route (P6): its versions come from invented GPX files in `data/seed/gpx/`, or from lines of the routing engine (`loadLine`); altitudes and metrics are measured at seeding, like the API does (RN-10). */
const DemoRoute = z.strictObject({
  name: z.string().trim().min(3).max(160),
  /** Key of a coordinator of `members`: who created and validated it. */
  coordinator: Key,
  archived: z.boolean().default(false),
  /** Its first version was calculated by the routing engine, not imported. */
  generated: z.boolean().default(false),
  /** Route (by name, earlier in the list) and version number this one is a copy of. */
  derivedFrom: z.strictObject({ route: z.string(), version: z.number().int().min(1) }).optional(),
  versions: z
    .array(
      z.strictObject({
        /** Where the line comes from: one of the two. */
        gpx: z
          .string()
          .regex(/^[a-z0-9-]+\.gpx$/)
          .optional(),
        line: z
          .string()
          .regex(/^[a-z0-9-]+\.json$/)
          .optional(),
        /** Age of the version; the first one is the oldest. */
        daysAgo: z.number().int().min(0).max(3650),
        /** Present = the version is Validated, that many days ago (never before it was created). */
        validatedDaysAgo: z.number().int().min(0).max(3650).optional(),
        note: z.string().trim().min(1).max(1000).optional(),
      }),
    )
    .min(1)
    .max(10),
});

/**
 * `data/seed/demo.json` (D-H0-17, D-H0-18). It holds no hash and no secret: the single fictitious demo password is
 * public on purpose (data/seed/README.md) and is hashed with Argon2id when the seed runs.
 */
export const Demo = z
  .strictObject({
    notice: z.string().min(1),
    demoPassword: z.string().min(12).max(200),
    organization: z.strictObject({ name: z.string().trim().min(2).max(120), country: z.string().length(2), validationMaxAgeDays: z.number().int().min(1).max(3650) }),
    members: z.array(DemoMember).min(1),
    applicants: z.array(DemoApplicant),
    teams: z.array(DemoTeam),
    missions: z.array(DemoMission).default([]),
    routes: z.array(DemoRoute).default([]),
  })
  .superRefine((demo, ctx) => {
    const keys = new Set<string>();
    const emails = new Set<string>();
    for (const [index, person] of [...demo.members, ...demo.applicants].entries()) {
      if (keys.has(person.key)) ctx.addIssue({ code: 'custom', message: `duplicate key ${person.key}`, path: ['members', index] });
      if (emails.has(person.email.toLowerCase())) ctx.addIssue({ code: 'custom', message: `duplicate email ${person.email}`, path: ['members', index] });
      keys.add(person.key);
      emails.add(person.email.toLowerCase());
    }
    for (const [index, member] of demo.members.entries()) {
      if (member.skills.length > 0 && member.role !== 'rescuer') ctx.addIssue({ code: 'custom', message: `only a rescuer has courses and skills (${member.key})`, path: ['members', index, 'skills'] });
      if (new Set(member.skills.map((k) => k.name.toLowerCase())).size !== member.skills.length)
        ctx.addIssue({ code: 'custom', message: `a skill is repeated (${member.key})`, path: ['members', index, 'skills'] });
      if (member.profile && member.role !== 'rescuer') ctx.addIssue({ code: 'custom', message: `only a rescuer has a profile (${member.key})`, path: ['members', index, 'profile'] });
    }
    const documents = demo.members.flatMap((m) => (m.profile ? [`${m.profile.document.type}:${m.profile.document.number.toUpperCase()}`] : []));
    if (new Set(documents).size !== documents.length) ctx.addIssue({ code: 'custom', message: 'two demo profiles share a document (INV-24)', path: ['members'] });
    const rescuers = new Set(demo.members.filter((m) => m.role === 'rescuer').map((m) => m.key));
    for (const [index, team] of demo.teams.entries()) {
      for (const member of team.members) {
        if (!rescuers.has(member)) ctx.addIssue({ code: 'custom', message: `team member ${member} is not a rescuer of the demo`, path: ['teams', index, 'members'] });
      }
      if (new Set(team.members).size !== team.members.length) ctx.addIssue({ code: 'custom', message: 'a rescuer is listed twice in a team', path: ['teams', index, 'members'] });
    }
    const coordinators = new Set(demo.members.filter((m) => m.role === 'coordinator').map((m) => m.key));
    const names = new Set<string>();
    for (const [index, mission] of demo.missions.entries()) {
      if (!coordinators.has(mission.coordinator))
        ctx.addIssue({ code: 'custom', message: `mission coordinator ${mission.coordinator} is not a coordinator of the demo`, path: ['missions', index, 'coordinator'] });
      // Same rule as the unique index of open missions, applied to the whole file so that re-seeding never depends on the state.
      if (names.has(mission.name.toLowerCase())) ctx.addIssue({ code: 'custom', message: `duplicate mission name ${mission.name}`, path: ['missions', index, 'name'] });
      names.add(mission.name.toLowerCase());
    }
    const routeNames = new Set<string>();
    for (const [index, route] of demo.routes.entries()) {
      if (!coordinators.has(route.coordinator))
        ctx.addIssue({ code: 'custom', message: `route coordinator ${route.coordinator} is not a coordinator of the demo`, path: ['routes', index, 'coordinator'] });
      if (route.derivedFrom && !routeNames.has(route.derivedFrom.route.toLowerCase()))
        ctx.addIssue({ code: 'custom', message: `route derived from ${route.derivedFrom.route}, which is not an earlier route of the demo`, path: ['routes', index, 'derivedFrom'] });
      if (routeNames.has(route.name.toLowerCase())) ctx.addIssue({ code: 'custom', message: `duplicate route name ${route.name}`, path: ['routes', index, 'name'] });
      routeNames.add(route.name.toLowerCase());
      let previous = Number.POSITIVE_INFINITY;
      for (const [v, version] of route.versions.entries()) {
        if ((version.gpx === undefined) === (version.line === undefined)) ctx.addIssue({ code: 'custom', message: 'a version has either a gpx or a line', path: ['routes', index, 'versions', v] });
        if (version.daysAgo > previous) ctx.addIssue({ code: 'custom', message: 'versions must go from the oldest to the newest', path: ['routes', index, 'versions', v, 'daysAgo'] });
        if (version.validatedDaysAgo !== undefined && version.validatedDaysAgo > version.daysAgo)
          ctx.addIssue({ code: 'custom', message: 'a version cannot be validated before it was created', path: ['routes', index, 'versions', v, 'validatedDaysAgo'] });
        previous = version.daysAgo;
      }
    }
    for (const [index, mission] of demo.missions.entries()) {
      if (mission.routes.length > 0 && mission.status === 'closed') ctx.addIssue({ code: 'custom', message: 'a closed mission takes no routes (INV-11)', path: ['missions', index, 'routes'] });
      if ((mission.teams.length > 0 || mission.volunteers.length > 0) && mission.status !== 'active')
        ctx.addIssue({ code: 'custom', message: 'only an active mission takes teams and volunteers (RN-15, INV-11)', path: ['missions', index, 'teams'] });
      for (const [t, code] of mission.teams.entries())
        if (!demo.teams.some((team) => team.code === code)) ctx.addIssue({ code: 'custom', message: `team ${code} is not a team of the demo`, path: ['missions', index, 'teams', t] });
      for (const [v, key] of mission.volunteers.entries()) {
        const member = demo.members.find((m) => m.key === key);
        if (!member || member.role !== 'rescuer' || !member.profile)
          ctx.addIssue({ code: 'custom', message: `volunteer ${key} is not a rescuer of the demo with a complete profile (INV-20)`, path: ['missions', index, 'volunteers', v] });
        else if (mission.teams.some((code) => demo.teams.find((team) => team.code === code)?.members.includes(key)))
          ctx.addIssue({ code: 'custom', message: `volunteer ${key} already enters with a team of the mission`, path: ['missions', index, 'volunteers', v] });
      }
      if (mission.attendance) {
        if (mission.status !== 'closed') ctx.addIssue({ code: 'custom', message: 'only a closed mission takes an attendance (RF-208)', path: ['missions', index, 'attendance'] });
        const keys = [...mission.attendance.participated, ...mission.attendance.notParticipated];
        for (const [a, key] of keys.entries()) {
          const member = demo.members.find((m) => m.key === key);
          if (!member || member.role !== 'rescuer' || !member.profile)
            ctx.addIssue({ code: 'custom', message: `participant ${key} is not a rescuer of the demo with a complete profile (INV-20)`, path: ['missions', index, 'attendance', a] });
          if (keys.indexOf(key) !== a) ctx.addIssue({ code: 'custom', message: `participant ${key} appears twice (INV-12)`, path: ['missions', index, 'attendance', a] });
        }
      }
      const used = new Set<string>();
      for (const [r, placed] of mission.routes.entries()) {
        const library = demo.routes.find((route) => route.name.toLowerCase() === placed.route.toLowerCase());
        if (!library) ctx.addIssue({ code: 'custom', message: `mission route ${placed.route} is not a route of the demo`, path: ['missions', index, 'routes', r, 'route'] });
        else {
          if (library.archived) ctx.addIssue({ code: 'custom', message: 'an archived route is not added to a mission', path: ['missions', index, 'routes', r, 'route'] });
          if (placed.version !== undefined && placed.version > library.versions.length)
            ctx.addIssue({ code: 'custom', message: `route ${library.name} has no version ${placed.version}`, path: ['missions', index, 'routes', r, 'version'] });
        }
        if (placed.origin !== undefined && !mission.points.some((p) => p.kind === 'origin' && p.name === placed.origin))
          ctx.addIssue({ code: 'custom', message: `${placed.origin} is not an origin of the mission`, path: ['missions', index, 'routes', r, 'origin'] });
        if (used.has(placed.route.toLowerCase()))
          ctx.addIssue({ code: 'custom', message: `route ${placed.route} appears twice in the mission (INV-13)`, path: ['missions', index, 'routes', r, 'route'] });
        used.add(placed.route.toLowerCase());
      }
    }
  });
export type Demo = z.infer<typeof Demo>;

const SEED_FILE = join('data', 'seed', 'demo.json');

/** `SEED_FILE`, or the first `data/seed/demo.json` found walking up from this file. */
export function resolveSeedFile(env: Record<string, string | undefined> = process.env): string {
  if (env.SEED_FILE) return resolve(env.SEED_FILE);
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = join(dir, SEED_FILE);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) throw new Error('data/seed/demo.json not found; set SEED_FILE');
    dir = parent;
  }
}

/** The folder with the invented GPX files of the demo: `gpx/` next to the seed file. */
export const gpxDirOf = (seedFile = resolveSeedFile()): string => join(dirname(seedFile), 'gpx');

/** What the published demo shows instead of the synthetic missions and routes: `content.json` and the lines of its routes. */
const publicDemoDirOf = (seedFile = resolveSeedFile()): string => join(dirname(seedFile), 'public-demo');

const PublicContent = z.strictObject({ notice: z.string().min(1), missions: z.array(z.unknown()).min(1), routes: z.array(z.unknown()).min(1) });

/**
 * The demo of `file`. With the content `public` (`DEMO_CONTENT=public`, set by the production scripts) its missions and routes are replaced by
 * those of `public-demo/`; people and teams are the same. The tests and the CI depend on the synthetic ones, which stay the default.
 */
export function loadDemo(file = resolveSeedFile(), content = process.env.DEMO_CONTENT || 'synthetic'): Demo {
  const base = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  if (content === 'synthetic') return Demo.parse(base);
  if (content !== 'public') throw new Error(`DEMO_CONTENT must be "synthetic" or "public", got "${content}"`);
  const { missions, routes } = PublicContent.parse(JSON.parse(readFileSync(join(publicDemoDirOf(file), 'content.json'), 'utf8')));
  return Demo.parse({ ...base, missions, routes });
}

const LineFile = z.strictObject({
  stretches: z.array(z.strictObject({ roadType: RouteSegment.shape.roadType, coordinates: z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(2) })).min(1),
});

/** A line of `public-demo/lines/`: `[lon, lat]` vertices and the road type of each stretch. Each stretch starts where the previous one ends. */
export function loadLine(name: string, seedFile = resolveSeedFile()): { vertices: [number, number][]; stretches: RoadStretch[] } {
  const file = LineFile.parse(JSON.parse(readFileSync(join(publicDemoDirOf(seedFile), 'lines', name), 'utf8')));
  const vertices: [number, number][] = [];
  const stretches = file.stretches.map(({ roadType, coordinates }) => {
    const last = vertices.at(-1);
    const [first] = coordinates;
    if (last && (last[0] !== first![0] || last[1] !== first![1])) throw new Error(`${name}: a stretch does not start where the previous one ends`);
    vertices.push(...(last ? coordinates.slice(1) : coordinates));
    return { fromIndex: vertices.length - coordinates.length, toIndex: vertices.length - 1, roadType };
  });
  return { vertices, stretches };
}

// Equipos (documento 02, §3.8) y selectores de personas. Nada de contacto aquí (RN-21).
import { z } from 'zod';
import { Id, PageQuery, Paged, PersonRef, QueryBool, TeamRef, Timestamp } from './common.js';
import { TeamStatus } from './enums.js';

/** Código de localidad del equipo (Q-36): tres caracteres, único en la organización. De él sale el final del alias. */
export const TeamCode = z.string().regex(/^[A-Z0-9]{3}$/);

export const TeamItem = z.strictObject({
  id: Id,
  name: z.string(),
  locality: z.string(),
  code: TeamCode,
  status: TeamStatus,
  memberCount: z.number().int().min(0),
});

export const TeamDetail = TeamItem.extend({
  members: z.array(PersonRef),
  createdAt: Timestamp,
});

export const ListTeamsQuery = PageQuery.extend({
  status: TeamStatus.optional(),
  q: z.string().trim().max(120).optional(),
});
export const TeamsPage = Paged(TeamItem);

export const CreateTeamRequest = z.strictObject({
  name: z.string().trim().min(1).max(120),
  locality: z.string().trim().min(1).max(120), // INV-23: obligatoria
  code: TeamCode, // la web lo propone con `localityCode`; se puede corregir
});
export const UpdateTeamRequest = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    locality: z.string().trim().min(1).max(120).optional(),
    code: TeamCode.optional(), // no toca los alias ya fijados (D-E6)
    status: TeamStatus.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Indica al menos un campo');

export const AddTeamMembersRequest = z.strictObject({ userIds: z.array(Id).min(1).max(200) });

// ----- Selectores (staff) -----
/** Fila del selector "Añadir rescatista" / "Rescatistas individuales". Solo rescatistas con el perfil completo. */
export const RescuerPickerItem = z.strictObject({
  userId: Id,
  /** El alias que se enseña en las listas (D-V2). `null` solo con `profileComplete=false`: el alias se fija al completar el perfil. */
  alias: z.string().nullable(),
  teams: z.array(TeamRef),
});
export const ListRescuersQuery = PageQuery.extend({
  q: z.string().trim().max(120).optional(), // busca solo en el alias (D-AL3)
  teamId: Id.optional(),
  profileComplete: QueryBool.default(true),
});
export const RescuersPage = Paged(RescuerPickerItem);

/** Selector "Coordinador responsable": por alias, como cualquier lista (D-35, D-AL2). */
export const CoordinatorOption = PersonRef;

-- 0016 · H6-privacidad: eliminar los datos propios sin dejar el alias ni ofertas abiertas, y el registro de accesos del rescatista
--
-- 1. delete_own_rescuer_data() (0008, INV-22, doc 03 §8.10) se redefine con dos pasos más:
--    · las ofertas Pendientes de misiones no cerradas pasan a Retiradas (D-P5), para que nadie acepte a un participante anónimo.
--      Va ANTES de desactivar la membresía: `participations_guard` exige un rescatista activo en cualquier cambio. Las Aceptadas
--      y todo lo de misiones cerradas no se toca (INV-11, INV-22: nunca se borran participaciones);
--    · el alias de sus membresías pasa a NULL (D-P1): sale del nombre (`set_member_alias`), así que también es un dato personal.
-- 2. list_my_access_log(límite, desplazamiento) (D-P8): quién leyó mis datos sensibles (INV-19) o abrió mis certificados (INV-26),
--    con el alias y el rol de quien lo hizo. El rescatista no lee las membresías del personal (`memberships_select`), así que la
--    función lo resuelve sin abrirle la tabla, como `mission_coordinator_alias` (0015). Solo devuelve filas de las que quien llama
--    es el sujeto, de su organización y de esas dos acciones.

-- ---------- 1. delete_own_rescuer_data ----------
CREATE OR REPLACE FUNCTION delete_own_rescuer_data() RETURNS SETOF text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_profile uuid;
BEGIN
  SELECT id INTO v_profile FROM rescuer_profiles WHERE user_id = app_user_id() AND organization_id = app_org_id() AND status <> 'deleted';
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'No hay un perfil que eliminar' USING ERRCODE = 'no_data_found';
  END IF;
  UPDATE participations pa SET status = 'withdrawn'
   WHERE pa.user_id = app_user_id() AND pa.organization_id = app_org_id() AND pa.status = 'pending'
     AND EXISTS (SELECT 1 FROM missions m WHERE m.id = pa.mission_id AND m.status <> 'closed');
  RETURN QUERY UPDATE files SET deleted_at = now()
                WHERE owner_user_id = app_user_id() AND purpose = 'certificate' AND deleted_at IS NULL RETURNING storage_key;
  DELETE FROM skills WHERE profile_id = v_profile;
  DELETE FROM rescuer_contact   WHERE profile_id = v_profile;
  DELETE FROM rescuer_sensitive WHERE profile_id = v_profile;
  UPDATE rescuer_profiles SET status = 'deleted', deleted_at = now(), completed_at = NULL, full_name = 'Participante anónimo'
   WHERE id = v_profile;
  UPDATE users SET email = 'eliminado-' || id || '@invalid.onway', display_name = 'Participante anónimo',
                   password_hash = '!', account_status = 'disabled', anonymized_at = now()
   WHERE id = app_user_id();
  UPDATE memberships SET status = 'disabled', alias = NULL WHERE user_id = app_user_id();
  DELETE FROM sessions WHERE user_id = app_user_id();
  INSERT INTO audit_log (organization_id, entity_type, entity_id, action, actor_user_id, subject_user_id)
    VALUES (app_org_id(), 'rescuer_profile', v_profile, 'personal_data_deleted', app_user_id(), app_user_id());
END $$;

-- ---------- 2. list_my_access_log ----------
CREATE OR REPLACE FUNCTION list_my_access_log(p_limit int, p_offset int)
  RETURNS TABLE (occurred_at timestamptz, action text, actor_user_id uuid, actor_alias text, actor_role member_role, actor_anonymized boolean, total bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.occurred_at, a.action, a.actor_user_id, m.alias, m.role, (u.anonymized_at IS NOT NULL), count(*) OVER ()
    FROM audit_log a
    LEFT JOIN memberships m ON m.user_id = a.actor_user_id AND m.organization_id = a.organization_id
    LEFT JOIN users u ON u.id = a.actor_user_id
   WHERE a.organization_id = app_org_id() AND a.subject_user_id = app_user_id() AND app_user_id() IS NOT NULL
     AND a.action IN ('sensitive_data_read', 'certificate_opened')
   ORDER BY a.occurred_at DESC, a.id DESC
   LIMIT greatest(least(p_limit, 200), 0) OFFSET greatest(p_offset, 0)
$$;

REVOKE ALL ON FUNCTION list_my_access_log(int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_my_access_log(int, int) TO onway_app;

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { AuditLogSection } from '../admin/audit-log-section';
import { InviteCodeSection } from '../admin/invite-code-section';
import { SignupInbox } from '../admin/signup-inbox';
import { UsersSection } from '../admin/users-section';
import { usePageTitle } from '../components/use-page-title';

/**
 * Administración (boceto 13, doc 02 §3.10), solicitudes de alta (`H5-acceso`), usuarios (`H5-usuarios`), código de invitación y
 * registro de accesos (`H6-privacidad`). Los datos sensibles se leen desde la ficha de cada rescatista. Solo el administrador la abre (`RoleGate`); el servidor decide igualmente.
 */
export function AdminPage() {
  const { t } = useTranslation();
  usePageTitle(t('nav.administration'));
  // Llegando desde la ficha de una persona («Ver su registro de accesos»), el registro va primero: es lo que se vino a ver y no queda
  // debajo de las otras secciones mientras cargan. El orden se fija al llegar: quitar el filtro no mueve (ni vuelve a montar) la sección.
  const [params] = useSearchParams();
  const [fromUser] = useState(() => params.has('audit.user'));
  return (
    <>
      <div className="page-heading">
        <h1>{t('nav.administration')}</h1>
      </div>
      {fromUser && <AuditLogSection />}
      <SignupInbox />
      <UsersSection />
      <InviteCodeSection />
      {!fromUser && <AuditLogSection />}
    </>
  );
}

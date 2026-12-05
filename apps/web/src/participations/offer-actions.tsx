import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { OperationOutput } from '@onway/contracts/client';
import { errorMessage } from '../i18n/error-message';
import { PATHS } from '../nav/navigation';
import { useOfferToMission, useWithdrawOffer } from './queries';

type Mission = OperationOutput<'getMyMission'>;

/**
 * «Me ofrezco como voluntario» y «Retirar mi oferta» en el detalle de Mis misiones (RF-605, doc 02 §3.6). Qué botón sale lo dice el servidor
 * (`canOffer`, `canWithdraw` y `offerBlockedReason`); con la misión cerrada no sale ninguno. Con el perfil incompleto, un aviso con enlace a Mi perfil.
 * Tras cada acción, el mensaje se anuncia y recibe el foco, porque el botón pulsado desaparece.
 */
export function OfferActions({ mission }: { mission: Mission }) {
  const { t } = useTranslation();
  const offer = useOfferToMission(mission.id);
  const withdraw = useWithdrawOffer(mission.id);
  const [done, setDone] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const busy = offer.isPending || withdraw.isPending;

  if (mission.status !== 'active') return null;

  const run = (mutation: typeof offer | typeof withdraw, success: string) => {
    setDone(null);
    setFailure(null);
    mutation.mutate(undefined, {
      onSuccess: () => {
        setDone(success);
        requestAnimationFrame(() => messageRef.current?.focus());
      },
      onError: (error) => setFailure(errorMessage(t, error)),
    });
  };

  const profileIncomplete = mission.offerBlockedReason === 'profile_incomplete';
  if (!mission.canOffer && !mission.canWithdraw && !profileIncomplete && !done && !failure) return null;

  return (
    <section className="offer-actions" aria-labelledby="offer-title">
      <h2 id="offer-title">{t('myMissions.offer.title')}</h2>
      {mission.canOffer && <p className="form-note">{t('myMissions.offer.privacy')}</p>}
      {profileIncomplete && (
        <p className="notice">
          {t('myMissions.offer.profileIncomplete')} <Link to={PATHS.profile}>{t('myMissions.offer.goToProfile')}</Link>
        </p>
      )}
      <div className="lifecycle-actions">
        {mission.canOffer && (
          <button type="button" className="button" disabled={busy} aria-busy={offer.isPending} onClick={() => run(offer, t('myMissions.offer.offered'))}>
            {offer.isPending ? t('myMissions.offer.offering') : t('myMissions.offer.offer')}
          </button>
        )}
        {mission.canWithdraw && (
          <button type="button" className="button button-secondary" disabled={busy} aria-busy={withdraw.isPending} onClick={() => run(withdraw, t('myMissions.offer.withdrawn'))}>
            {withdraw.isPending ? t('myMissions.offer.withdrawing') : t('myMissions.offer.withdraw')}
          </button>
        )}
      </div>
      <p ref={messageRef} tabIndex={-1} role="status" className="form-note">
        {done}
      </p>
      {failure && (
        <div role="alert" className="form-alert">
          <p>{failure}</p>
        </div>
      )}
    </section>
  );
}

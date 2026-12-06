import type { WindowShareResponse } from '../../api/types';
import { useI18n } from '../../i18n/i18n';
import { energyEstimate, SUGGEST_MIN_GAIN, type WindowShareState } from '../../lib/window-share';

interface Props {
  share: WindowShareState;
  hours: number;
  /** Power of the chosen charging point, for the energy estimate. */
  powerKw: number | undefined;
  /** Moves the booking to another start (the suggested cleaner window). */
  onPick: (start: Date) => void;
}

/**
 * The clean-energy share of the window being booked, from the half-hourly forecast. Reservations
 * start on a half hour, so the window is made of whole forecast intervals and the share is their
 * plain average. The forecast reaches about two days ahead; later windows say so instead of guessing.
 */
export function CleanSharePanel({ share, hours, powerKw, onPick }: Props) {
  const { t } = useI18n();
  const { data } = share;

  return (
    <section className="clean-share" aria-labelledby="clean-share-title" aria-live="polite" aria-busy={!data && !share.error}>
      <h4 id="clean-share-title" className="clean-share-title">
        🌱 {t('share.title')}
      </h4>
      {share.error !== undefined && !data ? (
        <p className="muted">{t('share.error')}</p>
      ) : !data ? (
        <p className="muted">{t('share.loading')}</p>
      ) : data.cleanShare === null ? (
        <p className="note">{t('share.noForecast')}</p>
      ) : (
        <ShareDetails data={data} cleanShare={data.cleanShare} hours={hours} powerKw={powerKw} onPick={onPick} />
      )}
    </section>
  );
}

function ShareDetails({
  data,
  cleanShare,
  hours,
  powerKw,
  onPick,
}: {
  data: WindowShareResponse;
  cleanShare: number;
  hours: number;
  powerKw: number | undefined;
  onPick: (start: Date) => void;
}) {
  const { t, formatPercent, formatDateTime, formatTime } = useI18n();
  const { cleanest } = data;
  const isCleanest = cleanest !== null && cleanest.start === data.startsAt;
  const better = cleanest !== null && !isCleanest && cleanest.cleanShare - cleanShare >= SUGGEST_MIN_GAIN;
  const energy = powerKw === undefined ? undefined : energyEstimate(powerKw, hours, cleanShare);
  return (
    <>
      <p className="clean-share-value">
        <strong>{formatPercent(cleanShare)}</strong> {t('share.ofEnergy')}
      </p>
      <div className="meter" role="presentation">
        <span className="meter-fill" style={{ width: `${Math.min(100, Math.max(0, cleanShare))}%` }} />
      </div>
      {!data.coverage.complete && (
        <p className="note note-warning">
          {t('share.partial', {
            covered: data.coverage.intervals / 2,
            hours: data.coverage.expectedIntervals / 2,
          })}
        </p>
      )}
      {energy && (
        <p className="muted">{t('share.energy', { power: powerKw!, total: energy.total, clean: energy.clean })}</p>
      )}
      {isCleanest && <p className="note">✓ {t('share.isCleanest')}</p>}
      {better && (
        <div className="clean-share-better">
          <span>
            {t('share.better', {
              when: `${formatDateTime(cleanest.start)} – ${formatTime(cleanest.end)}`,
              share: formatPercent(cleanest.cleanShare),
            })}
          </span>
          <button type="button" className="button button-small" onClick={() => onPick(new Date(cleanest.start))}>
            {t('share.useBetter')}
          </button>
        </div>
      )}
      {data.stale && <p className="note note-warning">{t('share.stale')}</p>}
    </>
  );
}

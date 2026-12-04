import { api } from '../../api/client';
import { ErrorMessage, Loading, StaleNotice } from '../../components/feedback';
import { useAsync } from '../../lib/use-async';
import { ChargingWindow, type ReservationDraft } from './ChargingWindow';
import { DailyMix } from './DailyMix';

export function EnergyPage({ onReserve }: { onReserve: (draft: ReservationDraft) => void }) {
  const mix = useAsync(() => api.getEnergyMix(), []);
  // The chart shows what is still ahead: slots that have already ended are dropped.
  const forecast = useAsync(
    () =>
      api.getForecast().then((data) => ({
        ...data,
        intervals: data.intervals.filter((slot) => new Date(slot.to).getTime() > Date.now()),
      })),
    [],
  );

  return (
    <>
      {mix.loading && !mix.data && <Loading />}
      {mix.error !== undefined && <ErrorMessage error={mix.error} onRetry={mix.reload} />}
      {mix.data && (
        <>
          <StaleNotice stale={mix.data.stale} fetchedAt={mix.data.dataFetchedAt} />
          <DailyMix data={mix.data} />
        </>
      )}
      <ChargingWindow forecast={forecast.data} onReserve={onReserve} />
    </>
  );
}

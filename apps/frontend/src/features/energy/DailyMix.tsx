import { useState } from 'react';
import type { DailyMix as DailyMixData, EnergyMixResponse } from '../../api/types';
import { useI18n } from '../../i18n/i18n';
import type { MessageKey } from '../../i18n/messages';
import { dateKeyToDate, fuelLabel, groupMix } from '../../lib/fuels';

/** One 100% stacked bar of the day's mix. Segments below 0.5% are not drawn. */
export function FuelBar({ mix }: { mix: Record<string, number> }) {
  const { t, formatPercent } = useI18n();
  const groups = groupMix(mix).filter((g) => g.share >= 0.5);
  return (
    <div className="fuel-bar" role="img" aria-label={groups.map((g) => `${t(g.group.label)} ${formatPercent(g.share)}`).join(', ')}>
      {groups.map(({ group, share }) => (
        <span
          key={group.id}
          className={`fuel-segment fuel-${group.id}`}
          style={{ flexGrow: share }}
          title={`${t(group.label)}: ${formatPercent(share)}`}
        />
      ))}
    </div>
  );
}

function FuelLegend() {
  const { t } = useI18n();
  return (
    <ul className="legend" aria-hidden="true">
      {groupMix({}).map(({ group }) => (
        <li key={group.id}>
          <span className={`legend-swatch fuel-${group.id}`} />
          {t(group.label)}
        </li>
      ))}
    </ul>
  );
}

function DayCard({ day, index, cleanest }: { day: DailyMixData; index: number; cleanest: boolean }) {
  const { t, formatDay, formatPercent } = useI18n();
  return (
    <article className={`card day-card${cleanest ? ' is-cleanest' : ''}`} aria-label={formatDay(dateKeyToDate(day.date))}>
      <header className="day-card-header">
        <div>
          <h3>{t(`energy.day.${index}` as MessageKey)}</h3>
          <p className="muted">{formatDay(dateKeyToDate(day.date))}</p>
        </div>
        {cleanest && <span className="badge badge-clean">★ {t('energy.cleanest')}</span>}
      </header>
      {day.cleanShare === null ? (
        <p className="muted">{t('energy.noData')}</p>
      ) : (
        <>
          <p className="clean-share">
            <strong>{formatPercent(day.cleanShare)}</strong> {t('energy.cleanShare')}
          </p>
          <FuelBar mix={day.mix} />
          {!day.coverage.complete && (
            <p className="note">
              {t('energy.partial', { intervals: day.coverage.intervals, expected: day.coverage.expectedIntervals })}
            </p>
          )}
        </>
      )}
    </article>
  );
}

function MixTable({ data }: { data: EnergyMixResponse }) {
  const { t, formatPercent, formatDay } = useI18n();
  const fuels = [...new Set(data.days.flatMap((d) => Object.keys(d.mix)))].sort(
    (a, b) => Number(data.cleanFuels.includes(b)) - Number(data.cleanFuels.includes(a)) || a.localeCompare(b),
  );
  return (
    <div className="table-scroll">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{t('energy.table.source')}</th>
            {data.days.map((d) => (
              <th scope="col" key={d.date} className="num">
                {formatDay(dateKeyToDate(d.date))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fuels.map((fuel) => (
            <tr key={fuel}>
              <th scope="row">
                {t(fuelLabel(fuel))}
                {data.cleanFuels.includes(fuel) && <span className="clean-dot" title={t('energy.cleanShare')} />}
              </th>
              {data.days.map((d) => (
                <td key={d.date} className="num">
                  {d.cleanShare === null ? '–' : formatPercent(d.mix[fuel] ?? 0)}
                </td>
              ))}
            </tr>
          ))}
          <tr className="total-row">
            <th scope="row">{t('energy.cleanShare')}</th>
            {data.days.map((d) => (
              <td key={d.date} className="num">
                {d.cleanShare === null ? '–' : formatPercent(d.cleanShare)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function DailyMix({ data }: { data: EnergyMixResponse }) {
  const { t, formatDay, formatPercent } = useI18n();
  const [showTable, setShowTable] = useState(false);
  const cleanest = data.days.find((d) => d.date === data.cleanestDate);

  return (
    <section className="section" aria-labelledby="mix-title">
      <h2 id="mix-title">{t('energy.title')}</h2>
      <p className="muted">{t('energy.subtitle')}</p>
      {cleanest && cleanest.cleanShare !== null && (
        <p className="summary">
          {t('energy.summary', { day: formatDay(dateKeyToDate(cleanest.date)), share: formatPercent(cleanest.cleanShare) })}
        </p>
      )}
      <div className="day-grid">
        {data.days.map((day, index) => (
          <DayCard key={day.date} day={day} index={index} cleanest={day.date === data.cleanestDate} />
        ))}
      </div>
      <div className="row-between">
        <FuelLegend />
        <button type="button" className="button button-ghost button-small" onClick={() => setShowTable((v) => !v)} aria-expanded={showTable}>
          {showTable ? t('energy.hideTable') : t('energy.showTable')}
        </button>
      </div>
      {showTable && <MixTable data={data} />}
    </section>
  );
}

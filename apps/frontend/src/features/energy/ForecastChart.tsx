import { useState } from 'react';
import type { Slot } from '../../api/types';
import { useI18n } from '../../i18n/i18n';

const WIDTH = 960;
const HEIGHT = 220;
const PAD = { top: 12, right: 8, bottom: 26, left: 40 };
const PLOT_W = WIDTH - PAD.left - PAD.right;
const PLOT_H = HEIGHT - PAD.top - PAD.bottom;

interface Props {
  intervals: Slot[];
  /** The recommended window, drawn in the accent colour. */
  highlight?: { start: string; end: string };
}

/** Clean-energy share per half-hour as bars, with the charging window highlighted. */
export function ForecastChart({ intervals, highlight }: Props) {
  const { t, formatTime, formatDateTime, formatShortDay, formatPercent } = useI18n();
  const [hovered, setHovered] = useState<number | null>(null);
  if (intervals.length === 0) return null;

  const step = PLOT_W / intervals.length;
  const barWidth = Math.max(step - 2, 1);
  const y = (share: number) => PAD.top + PLOT_H * (1 - share / 100);
  const inWindow = (slot: Slot) =>
    highlight !== undefined && slot.from >= highlight.start && slot.to <= highlight.end;

  const ticks = intervals.flatMap((slot, i) => {
    const date = new Date(slot.from);
    if (date.getMinutes() !== 0 || date.getHours() % 6 !== 0) return [];
    return [{ x: PAD.left + i * step, label: date.getHours() === 0 ? formatShortDay(date) : formatTime(date), midnight: date.getHours() === 0 }];
  });
  const hoveredSlot = hovered === null ? undefined : intervals[hovered];

  return (
    <figure className="chart">
      <figcaption className="row-between">
        <span className="chart-title">{t('window.chartTitle')}</span>
        <ul className="legend">
          <li>
            <span className="legend-swatch swatch-forecast" />
            {t('window.chartLegendOther')}
          </li>
          {highlight && (
            <li>
              <span className="legend-swatch swatch-window" />
              {t('window.chartLegendWindow')}
            </li>
          )}
        </ul>
      </figcaption>
      <div className="chart-frame">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={t('window.chartTitle')} onMouseLeave={() => setHovered(null)}>
          {[0, 25, 50, 75, 100].map((v) => (
            <g key={v}>
              <line className="grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(v)} y2={y(v)} />
              <text className="axis-label" x={PAD.left - 6} y={y(v) + 4} textAnchor="end">
                {v}%
              </text>
            </g>
          ))}
          {ticks.map((tick) => (
            <g key={tick.x}>
              {tick.midnight && <line className="day-line" x1={tick.x} x2={tick.x} y1={PAD.top} y2={PAD.top + PLOT_H} />}
              <text className="axis-label" x={tick.x + 2} y={HEIGHT - 8}>
                {tick.label}
              </text>
            </g>
          ))}
          {intervals.map((slot, i) => {
            const x = PAD.left + i * step + (step - barWidth) / 2;
            const top = y(slot.cleanShare);
            const height = PAD.top + PLOT_H - top;
            const radius = Math.min(2, barWidth / 2, height);
            return (
              <g key={slot.from} onMouseEnter={() => setHovered(i)}>
                <path
                  className={`bar${inWindow(slot) ? ' bar-window' : ''}${hovered === i ? ' bar-hover' : ''}`}
                  d={`M${x},${top + height} V${top + radius} Q${x},${top} ${x + radius},${top} H${x + barWidth - radius} Q${x + barWidth},${top} ${x + barWidth},${top + radius} V${top + height} Z`}
                />
                <rect className="hit" x={PAD.left + i * step} y={PAD.top} width={step} height={PLOT_H} />
              </g>
            );
          })}
        </svg>
        {hoveredSlot && hovered !== null && (
          <div className="tooltip" style={{ left: `${((PAD.left + (hovered + 0.5) * step) / WIDTH) * 100}%` }} role="status">
            {t('window.chartTooltip', {
              time: `${formatDateTime(hoveredSlot.from)}–${formatTime(hoveredSlot.to)}`,
              share: formatPercent(hoveredSlot.cleanShare),
            })}
          </div>
        )}
      </div>
    </figure>
  );
}

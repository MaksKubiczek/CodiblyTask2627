import { useEffect, useRef } from 'react';
import type { TimeRange } from '../../api/types';
import { useI18n } from '../../i18n/i18n';
import { START_GRANULARITY_MINUTES } from '../../lib/reservation-rules';
import { addDays, addHours, ceilToMinutes, layoutDay, overlaps, sameDay } from '../../lib/time';

export interface CalendarBlock extends TimeRange {
  kind: 'booked' | 'mine' | 'selection';
}

interface Props {
  title: string;
  weekStart: Date;
  blocks: CalendarBlock[];
  now: Date;
  canGoBack: boolean;
  canGoForward: boolean;
  onWeekChange: (weeks: number) => void;
  onToday: () => void;
  /** Called with the start of a free hour the user clicked. */
  onPick: (start: Date) => void;
  /** Hour of the day kept in view (the selection), 06:00 by default. */
  focusHour?: number;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** A week of one charger: booked slots, the user's own bookings and the current selection. */
export function WeekCalendar({ title, weekStart, blocks, now, canGoBack, canGoForward, onWeekChange, onToday, onPick, focusHour = 6 }: Props) {
  const { t, formatShortDay, formatTime, formatDateTime } = useI18n();
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const taken = blocks.filter((b) => b.kind !== 'selection');
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Scroll only when the focused hour is out of view (clicking a visible cell must not move the grid).
    const element = scroller.current;
    if (!element) return;
    const header = 34;
    const row = (element.scrollHeight - header) / 24;
    const top = header + row * focusHour;
    if (top < element.scrollTop + header || top + row > element.scrollTop + element.clientHeight) {
      element.scrollTop = Math.max(0, row * (focusHour - 1));
    }
  }, [focusHour, weekStart]);

  return (
    <div className="calendar">
      <div className="row-between calendar-toolbar">
        <h3>{title}</h3>
        <div className="button-group">
          <button type="button" className="button button-small" onClick={() => onWeekChange(-1)} disabled={!canGoBack} aria-label={t('calendar.prevWeek')}>
            ←
          </button>
          <button type="button" className="button button-small" onClick={onToday}>
            {t('calendar.thisWeek')}
          </button>
          <button type="button" className="button button-small" onClick={() => onWeekChange(1)} disabled={!canGoForward} aria-label={t('calendar.nextWeek')}>
            →
          </button>
        </div>
      </div>
      <ul className="legend">
        <li><span className="legend-swatch block-booked" />{t('calendar.booked')}</li>
        <li><span className="legend-swatch block-mine" />{t('calendar.mine')}</li>
        <li><span className="legend-swatch block-selection" />{t('calendar.selection')}</li>
      </ul>
      <p className="note">{t('calendar.pickHint')}</p>

      <div className="calendar-scroll" ref={scroller}>
        <div className="calendar-grid">
          <div className="calendar-corner" />
          {days.map((day) => (
            <div key={day.toISOString()} className={`calendar-day-head${sameDay(day, now) ? ' is-today' : ''}`}>
              {formatShortDay(day)}
            </div>
          ))}
          <div className="calendar-hours">
            {HOURS.map((h) => (
              <div key={h} className="calendar-hour-label">
                {String(h).padStart(2, '0')}:00
              </div>
            ))}
          </div>
          {days.map((day) => (
            <div key={day.toISOString()} className="calendar-day">
              {HOURS.map((h) => {
                const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h);
                const end = addHours(start, 1);
                const past = end <= now;
                const busy = taken.some((b) => overlaps(start, end, new Date(b.startsAt), new Date(b.endsAt)));
                // The current hour can still be booked from the next half hour.
                const pickAt = start < now ? ceilToMinutes(now, START_GRANULARITY_MINUTES) : start;
                return (
                  <button
                    key={h}
                    type="button"
                    className="calendar-cell"
                    disabled={past || busy}
                    onClick={() => onPick(pickAt)}
                    aria-label={t('calendar.slotLabel', { day: formatShortDay(day), time: formatTime(start) })}
                  />
                );
              })}
              {layoutDay(blocks, day).map(({ item, top, height }) => (
                <div
                  key={`${item.kind}-${item.startsAt}`}
                  className={`calendar-block block-${item.kind}`}
                  style={{ top: `${top}%`, height: `${height}%` }}
                  title={`${formatDateTime(item.startsAt)} – ${formatTime(item.endsAt)}`}
                >
                  {height >= 4 && (
                    <span>
                      {formatTime(item.startsAt)}–{formatTime(item.endsAt)}
                    </span>
                  )}
                </div>
              ))}
              {sameDay(day, now) && (
                <div className="calendar-now" style={{ top: `${((now.getTime() - day.getTime()) / (addDays(day, 1).getTime() - day.getTime())) * 100}%` }} />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

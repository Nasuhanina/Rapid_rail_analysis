import { useEffect, useState } from 'react';
import { fetchJson } from '../api';
import DemandChart from './DemandChart';
import { formatDateRange, formatMonth } from '../utils';

function fmt(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '–';
  return Math.round(value).toLocaleString('en-US');
}

function toMonthly(days) {
  const months = new Map();
  for (const day of days) {
    const key = day.date.slice(0, 7);
    let month = months.get(key);
    if (!month) {
      month = {
        date: key,
        boardings: 0,
        alightings: 0,
        hasBoardings: false,
        hasAlightings: false,
      };
      months.set(key, month);
    }
    if (day.boardings != null) {
      month.boardings += day.boardings;
      month.hasBoardings = true;
    }
    if (day.alightings != null) {
      month.alightings += day.alightings;
      month.hasAlightings = true;
    }
  }
  return [...months.values()].map((month) => ({
    date: month.date,
    boardings: month.hasBoardings ? month.boardings : null,
    alightings: month.hasAlightings ? month.alightings : null,
  }));
}

export default function StationPanel({
  network,
  demand,
  selectedStop,
  onClearStop,
  onOpenMap,
  meta,
  month,
}) {
  const stopRoute = network.routes.find((route) => route.id === selectedStop.routeId);
  const stats = demand[selectedStop.id] || {};
  const weekday = stats.weekday ?? {};
  const weekend = stats.weekend ?? {};
  const missingExits = weekday.alightings == null || weekend.alightings == null;

  const [monthly, setMonthly] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setMonthly([]);
    setLoading(true);
    fetchJson(
      `/api/demand/daily/${encodeURIComponent(selectedStop.id)}`,
      'daily demand'
    )
      .then((data) => {
        if (cancelled) return;
        const days = data.days ?? [];
        if (month === 'all') {
          setMonthly(toMonthly(days));
        } else {
          setMonthly(
            days
              .filter((day) => day.date.startsWith(month))
              .map((day) => ({
                date: day.date,
                boardings: day.boardings,
                alightings: day.alightings,
              }))
          );
        }
      })
      .catch(() => {
        if (!cancelled) setMonthly([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedStop.id, month]);

  return (
    <section className="panel station-panel">
      <div className="station-panel-head">
        <div>
          <span className="eyebrow">Station insights</span>
          <h2>{selectedStop.name}</h2>
          <div className="station-line">
            <span className="dot" style={{ background: stopRoute?.color }} />
            {stopRoute?.name}
            <span className="muted">· {selectedStop.id}</span>
          </div>
        </div>
        <div className="station-actions">
          <button type="button" className="ghost-btn" onClick={onOpenMap}>
            View on map
          </button>
          <button
            type="button"
            className="close-btn"
            onClick={onClearStop}
            aria-label="Clear selected station"
          >
            ×
          </button>
        </div>
      </div>

      <div className="stat-grid large">
        <div>
          <span>Weekday entries</span>
          <strong>{fmt(weekday.boardings)}</strong>
        </div>
        <div>
          <span>Weekday exits</span>
          <strong>{fmt(weekday.alightings)}</strong>
        </div>
        <div>
          <span>Weekend entries</span>
          <strong>{fmt(weekend.boardings)}</strong>
        </div>
        <div>
          <span>Weekend exits</span>
          <strong>{fmt(weekend.alightings)}</strong>
        </div>
      </div>

      <div className="chart-block">
        <div className="chart-head">
          <span className="eyebrow">
            {month === 'all'
              ? `Monthly ridership · ${
                  meta ? formatDateRange(meta.ridership_start, meta.ridership_end) : '2026'
                }`
              : `Daily ridership · ${formatMonth(month)}`}
          </span>
          <div className="chart-legend">
            <span>
              <i className="legend-entries" />
              Entries
            </span>
            <span>
              <i className="legend-exits" />
              Exits
            </span>
          </div>
        </div>
        {loading ? (
          <>
            <span className="sr-only" role="status">
              Loading ridership data…
            </span>
            <div className="skeleton skeleton-panel" aria-hidden="true" />
          </>
        ) : monthly.length > 0 ? (
          <DemandChart days={monthly} />
        ) : (
          <p className="chart-empty">No ridership data for this station.</p>
        )}
      </div>

      <p className="stat-note">
        Average daily ridership ·{' '}
        {month === 'all'
          ? meta
            ? formatDateRange(meta.ridership_start, meta.ridership_end)
            : '2026'
          : formatMonth(month)}
        {missingExits ? ' · exits not reported in source data for this station' : ''}
      </p>
    </section>
  );
}

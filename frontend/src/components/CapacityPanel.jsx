import { useMemo, useState } from 'react';
import { STATION_CAPACITY, capacityColor } from '../utils';
import { hourDemandWeight } from '../simulation';

const SERVICE_LABELS = { MonFri: 'Weekday', Sat: 'Saturday', Sun: 'Sunday' };
const HOURS = Array.from({ length: 18 }, (_, index) => index + 6);
const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

const HEAT_STOPS = [
  { at: 0, rgb: [232, 242, 234] },
  { at: 0.25, rgb: [134, 213, 154] },
  { at: 0.45, rgb: [250, 204, 21] },
  { at: 0.7, rgb: [249, 115, 22] },
  { at: 1, rgb: [239, 68, 68] },
];

function heatColor(value) {
  const clamped = Math.max(0, Math.min(1, value));
  for (let i = 1; i < HEAT_STOPS.length; i += 1) {
    const upper = HEAT_STOPS[i];
    const lower = HEAT_STOPS[i - 1];
    if (clamped <= upper.at) {
      const ratio = (clamped - lower.at) / (upper.at - lower.at || 1);
      const rgb = lower.rgb.map((channel, index) =>
        Math.round(channel + (upper.rgb[index] - channel) * ratio)
      );
      return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
    }
  }
  return 'rgb(239, 68, 68)';
}

export default function CapacityPanel({ network, demand, baselineDemand, service }) {
  const [view, setView] = useState('heatmap');
  const dayType = service === 'MonFri' ? 'weekday' : 'weekend';

  const weights = useMemo(
    () => HOURS.map((hour) => hourDemandWeight(hour)),
    []
  );
  const totalWeight = useMemo(() => weights.reduce((sum, value) => sum + value, 0), [weights]);
  const maxWeight = useMemo(() => Math.max(...weights), [weights]);

  const trainRows = useMemo(() => {
    const rows = network.routes.map((route) => {
      const stops = network.stops.filter((stop) => stop.routeId === route.id);
      let activeEntries = 0;
      let baseEntries = 0;
      for (const stop of stops) {
        activeEntries += demand?.[stop.id]?.[dayType]?.boardings ?? 0;
        baseEntries += baselineDemand?.[stop.id]?.[dayType]?.boardings ?? 0;
      }
      const templates = network.templates.filter(
        (template) => template.routeId === route.id && template.service === service
      );
      const primary = templates.find((template) => template.direction === 0) ?? templates[0];
      const windows = primary?.windows ?? [];
      const basePeak = Math.max(
        0,
        ...templates.map((template) => (template.peakOccupancy ?? 0) * 100)
      );
      const capacity = Math.max(0, ...templates.map((template) => template.capacity ?? 0));
      const factor = baseEntries > 0 ? activeEntries / baseEntries : 1;
      const occupancy = Math.min(100, Math.max(0, basePeak * factor));
      const hourly = HOURS.map((hour, index) => {
        const covered = windows.some(([start, end]) => hour * 3600 >= start && hour * 3600 < end);
        if (!covered) return null;
        return Math.min(1, (basePeak / 100) * factor * (weights[index] / 2.6));
      });
      return {
        id: route.id,
        name: route.name,
        color: route.color,
        occupancy,
        capacity,
        hourly,
      };
    });
    return rows.sort((a, b) => b.occupancy - a.occupancy);
  }, [network, demand, baselineDemand, service, dayType, weights]);

  const stationRows = useMemo(() => {
    const rows = [];
    for (const stop of network.stops) {
      const stats = demand?.[stop.id]?.[dayType];
      if (!stats) continue;
      const entries = stats.boardings;
      const exits = stats.alightings;
      if (entries == null && exits == null) continue;
      const total =
        entries != null || exits != null
          ? (entries ?? 0) + (exits ?? (entries ?? 0))
          : 0;
      const utilization = total / STATION_CAPACITY;
      const hourly = weights.map((weight) => {
        const share = totalWeight > 0 ? weight / totalWeight : 0;
        return utilization * (share / (maxWeight / totalWeight));
      });
      rows.push({
        id: stop.id,
        name: stop.name.trim(),
        color: network.routes.find((route) => route.id === stop.routeId)?.color,
        total,
        utilization,
        hourly,
      });
    }
    return rows.sort((a, b) => b.utilization - a.utilization).slice(0, 10);
  }, [network, demand, dayType, weights, totalWeight, maxWeight]);

  const renderHeatmap = (rows, kind) => (
    <div className="heatmap-scroll">
      <div className="heatmap-grid">
        <div className="heatmap-corner" />
        {HOURS.map((hour) => (
          <div key={`h-${hour}`} className="heatmap-hour">
            {hour % 2 === 0 ? `${hour}` : ''}
          </div>
        ))}
        {rows.map((row) => (
          <div key={row.id} className="heatmap-row">
            <div className="heatmap-label" title={row.name}>
              <i style={{ background: row.color }} />
              <span>{row.name}</span>
            </div>
            {row.hourly.map((value, index) => {
              const hour = HOURS[index];
              if (value == null) {
                return (
                  <div
                    key={hour}
                    className="heatmap-cell empty"
                    title={`${row.name} · ${hour}:00–${hour + 1}:00 · no service`}
                  />
                );
              }
              const percent = Math.round(value * 100);
              const label =
                kind === 'line'
                  ? `${row.name} · ${hour}:00–${hour + 1}:00 · ~${percent}% train load`
                  : `${row.name} · ${hour}:00–${hour + 1}:00 · ~${percent}% of peak-hour station capacity`;
              return (
                <div
                  key={hour}
                  className="heatmap-cell"
                  style={{ background: heatColor(value) }}
                  title={label}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <section className="panel capacity-panel">
      <div className="section-head">
        <div className="capacity-title">
          <span className="eyebrow">Capacity overview</span>
          <span className="capacity-service">{SERVICE_LABELS[service] ?? service}</span>
        </div>
        <div className="capacity-head-right">
          <span className="muted">
            Estimated train load &amp; station throughput · follows service day
          </span>
          <div className="view-toggle" role="group" aria-label="Capacity view">
            <button
              type="button"
              className={view === 'bars' ? 'active' : ''}
              aria-pressed={view === 'bars'}
              onClick={() => setView('bars')}
            >
              Bars
            </button>
            <button
              type="button"
              className={view === 'heatmap' ? 'active' : ''}
              aria-pressed={view === 'heatmap'}
              onClick={() => setView('heatmap')}
            >
              Heatmap
            </button>
          </div>
        </div>
      </div>

      {view === 'bars' ? (
        <div className="capacity-grid">
          <div className="capacity-block">
            <div className="capacity-block-head">
              <span className="eyebrow">Train capacity by line</span>
              <span className="muted">Peak load vs capacity</span>
            </div>
            {trainRows.map((row) => (
              <div key={row.id} className="capacity-meter-row">
                <div className="capacity-meter-top">
                  <span className="capacity-name">
                    <i style={{ background: row.color }} />
                    {row.name}
                  </span>
                  <span className="capacity-meta">
                    {row.occupancy.toFixed(0)}%
                    <em>{row.capacity ? `${row.capacity} pax/train` : 'no service'}</em>
                  </span>
                </div>
                <div className="capacity-bar">
                  <span
                    className="capacity-fill"
                    style={{
                      width: `${Math.max(2, Math.min(100, row.occupancy))}%`,
                      background: capacityColor(row.occupancy / 100),
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="capacity-block">
            <div className="capacity-block-head">
              <span className="eyebrow">Station capacity</span>
              <span className="muted">Top utilized stations · entries + exits</span>
            </div>
            {stationRows.map((station) => (
              <div key={station.id} className="capacity-meter-row">
                <div className="capacity-meter-top">
                  <span className="capacity-name">
                    <i style={{ background: station.color }} />
                    {station.name}
                  </span>
                  <span className="capacity-meta">
                    {Math.round(station.utilization * 100)}%
                    <em>{compactNumber.format(station.total)}/day</em>
                  </span>
                </div>
                <div className="capacity-bar">
                  <span
                    className="capacity-fill"
                    style={{
                      width: `${Math.max(2, Math.min(100, station.utilization * 100))}%`,
                      background: capacityColor(station.utilization),
                    }}
                  />
                </div>
              </div>
            ))}
            <p className="capacity-note">
              Station capacity estimated at {compactNumber.format(STATION_CAPACITY)} daily entries
              + exits; exits are estimated where not reported in the source data.
            </p>
          </div>
        </div>
      ) : (
        <div className="heatmap-grid-wrap">
          <div className="heatmap-block">
            <div className="capacity-block-head">
              <span className="eyebrow">Train capacity by line · hour of day</span>
              <span className="muted">% of train capacity</span>
            </div>
            {renderHeatmap(trainRows, 'line')}
          </div>
          <div className="heatmap-block">
            <div className="capacity-block-head">
              <span className="eyebrow">Station capacity · top 10 stations by hour</span>
              <span className="muted">% of peak-hour capacity</span>
            </div>
            {renderHeatmap(stationRows, 'station')}
          </div>
          <div className="heatmap-footer">
            <div className="heatmap-scale">
              <span className="eyebrow">Low</span>
              <div className="heatmap-gradient" />
              <span className="eyebrow">High</span>
            </div>
            <p className="capacity-note">
              Hours 06:00–24:00. Train load uses GTFS frequency windows and time-of-day demand
              weights; station hourly load uses the same weighting. Stations assume a 50k daily
              capacity reference, scaled to peak hour. Exits are estimated where not reported.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

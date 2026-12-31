import { capacityColor } from '../utils';

function pct(value) {
  return `${Math.round(value * 100)}%`;
}

function num(value) {
  return Math.round(value).toLocaleString('en-US');
}

export default function ScenarioStationMeter({ station, suffix = '/day' }) {
  const before = Math.min(100, station.utilBefore * 100);
  const after = Math.min(100, station.utilAfter * 100);
  const statusLabel =
    station.status === 'critical'
      ? 'Over capacity'
      : station.status === 'warn'
        ? 'High'
        : 'OK';
  return (
    <div className="scenario-station-row">
      <div className="scenario-station-name">
        <span className="dot" style={{ background: station.color }} />
        <div>
          <strong>{station.name}</strong>
          <span className="muted">
            {station.total != null ? `${num(station.total)} ${suffix}` : 'no data'}
            {station.alternatives.length > 0
              ? ` · alt: ${[...new Set(station.alternatives.map((item) => item.shortName))].join(', ')}`
              : ''}
          </span>
        </div>
      </div>
      <div className="scenario-station-bars">
        <div className="scenario-meter">
          <span className="scenario-meter-label">Before</span>
          <span className="capacity-bar">
            <span
              className="capacity-fill"
              style={{
                width: `${Math.max(2, before)}%`,
                background: capacityColor(station.utilBefore),
              }}
            />
          </span>
          <span className="scenario-meter-value">{pct(station.utilBefore)}</span>
        </div>
        <div className="scenario-meter">
          <span className="scenario-meter-label">After</span>
          <span className="capacity-bar">
            <span
              className="capacity-fill"
              style={{
                width: `${Math.max(2, after)}%`,
                background: capacityColor(Math.min(1, station.utilAfter)),
              }}
            />
          </span>
          <span className="scenario-meter-value">{pct(station.utilAfter)}</span>
        </div>
      </div>
      <span className={`scenario-status ${station.status}`}>{statusLabel}</span>
    </div>
  );
}

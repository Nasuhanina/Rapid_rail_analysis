import { useMemo } from 'react';

const SERVICE_OPTIONS = [
  { value: 'MonFri', label: 'Weekday' },
  { value: 'Sat', label: 'Saturday' },
  { value: 'Sun', label: 'Sunday' },
];

function fmtTime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function fmtHeadway(seconds) {
  const minutes = seconds / 60;
  return Number.isInteger(minutes) ? `${minutes}` : minutes.toFixed(1);
}

export default function FrequencyPanel({ network, service, onChangeService }) {
  const rows = useMemo(
    () =>
      network.routes.map((route) => {
        const templates = network.templates.filter(
          (template) => template.routeId === route.id && template.service === service
        );
        const primary =
          templates.find((template) => template.direction === 0) ?? templates[0];
        const windows = primary
          ? primary.windows.map(([start, end, headway]) => ({ start, end, headway }))
          : [];
        const minutes = windows.map((window) => Math.round(window.headway / 60));
        const minHeadway = minutes.length ? Math.min(...minutes) : null;
        const maxHeadway = minutes.length ? Math.max(...minutes) : null;
        const range =
          minHeadway == null
            ? 'No service'
            : minHeadway === maxHeadway
              ? `Every ${minHeadway} min`
              : `Every ${minHeadway}–${maxHeadway} min`;
        const first = windows.length ? fmtTime(windows[0].start) : null;
        const last = windows.length
          ? fmtTime(Math.max(...windows.map((window) => window.end)))
          : null;
        return { ...route, windows, range, first, last };
      }),
    [network, service]
  );

  return (
    <section className="panel frequency-panel">
      <div className="section-head">
        <div className="frequency-title">
          <span className="eyebrow">Service frequency</span>
          <div className="service-switch" role="group" aria-label="Service day">
            {SERVICE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={service === option.value ? 'active' : ''}
                aria-pressed={service === option.value}
                onClick={() => onChangeService(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <span className="muted">Headway between trains per direction · GTFS frequencies</span>
      </div>

      <div className="frequency-grid">
        {rows.map((row) => (
          <article
            key={row.id}
            className="frequency-card"
            style={{ '--route-color': row.color }}
          >
            <div className="frequency-top">
              <span className="frequency-name">
                <i style={{ background: row.color }} />
                {row.name}
              </span>
              <span className="frequency-summary">{row.range}</span>
            </div>
            {row.windows.length > 0 ? (
              <div className="frequency-windows">
                {row.windows.map((window, index) => (
                  <span key={index} className="frequency-chip">
                    {fmtTime(window.start)}–{fmtTime(window.end)}{' '}
                    <b>{fmtHeadway(window.headway)}m</b>
                  </span>
                ))}
              </div>
            ) : (
              <span className="muted">No service on this day</span>
            )}
            <div className="frequency-foot">
              <span>{row.first ? `${row.first}–${row.last}` : 'No service'}</span>
              <span className="frequency-category">{row.category}</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

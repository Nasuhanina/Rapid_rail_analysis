import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchJson } from '../api';
import { formatDate } from '../utils';

const W = 860;
const H = 240;
const PAD = { top: 16, right: 18, bottom: 30, left: 64 };
const INNER_W = W - PAD.left - PAD.right;
const INNER_H = H - PAD.top - PAD.bottom;
const BASE_Y = PAD.top + INNER_H;

const compactFmt = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

function shortDate(date) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

function MetricCard({ title, data }) {
  const { metrics, improvementPct = {} } = data;
  const ml = metrics?.ml;
  const heuristic = metrics?.heuristic;
  if (!ml || !heuristic) return null;
  const rows = [
    { key: 'mae', label: 'MAE', digits: 1 },
    { key: 'rmse', label: 'RMSE', digits: 1 },
    { key: 'mape', label: 'MAPE %', digits: 2 },
    { key: 'wape', label: 'WAPE %', digits: 2 },
    { key: 'r2', label: 'R²', digits: 4 },
  ];
  const maeImprovement = improvementPct.mae;
  return (
    <article className="comparison-card">
      <div className="comparison-card-head">
        <span className="eyebrow">{title}</span>
        {maeImprovement != null && (
          <span
            className={`comparison-badge ${
              maeImprovement > 0 ? 'good' : maeImprovement < 0 ? 'bad' : ''
            }`}
          >
            {maeImprovement > 0
              ? `${maeImprovement.toFixed(1)}% lower MAE`
              : maeImprovement < 0
                ? `${Math.abs(maeImprovement).toFixed(1)}% higher MAE`
                : 'Same MAE'}
          </span>
        )}
      </div>
      <table className="metric-table">
        <thead>
          <tr>
            <th>Metric</th>
            <th>Heuristic</th>
            <th>ML model</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const h = heuristic[row.key];
            const m = ml[row.key];
            if (h == null || m == null) return null;
            const better = row.key === 'r2' ? m > h : m < h;
            return (
              <tr key={row.key}>
                <td>{row.label}</td>
                <td>{h.toFixed(row.digits)}</td>
                <td className={better ? 'ml-value good' : 'ml-value bad'}>
                  {m.toFixed(row.digits)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </article>
  );
}

function ComparisonChart({ daily }) {
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);
  const dates = daily?.dates ?? [];

  const layout = useMemo(() => {
    const actual = daily?.actual ?? [];
    const heuristic = daily?.heuristic ?? [];
    const ml = daily?.ml ?? [];
    const all = [...actual, ...heuristic, ...ml].filter((value) => value != null);
    const min = Math.min(...all);
    const max = Math.max(...all);
    const span = Math.max(1, max - min);
    const low = min - span * 0.12;
    const high = max + span * 0.12;
    const count = dates.length;
    const xFor = (index) =>
      PAD.left + (count > 1 ? (index / (count - 1)) * INNER_W : INNER_W / 2);
    const yFor = (value) => PAD.top + INNER_H - ((value - low) / (high - low)) * INNER_H;

    const buildPath = (values) => {
      let path = '';
      values.forEach((value, index) => {
        if (value == null) return;
        path += `${path ? 'L' : 'M'}${xFor(index).toFixed(1)} ${yFor(value).toFixed(1)} `;
      });
      return path.trim();
    };

    const ticks = [0, 0.5, 1].map((ratio) => {
      const value = low + (high - low) * ratio;
      return { value, y: yFor(value) };
    });

    const step = Math.max(1, Math.ceil(count / 6));
    const xTicks = dates
      .map((date, index) => ({ date, x: xFor(index), index }))
      .filter((_, index) => index === 0 || index === count - 1 || index % step === 0);

    return {
      low,
      high,
      xFor,
      yFor,
      actualPath: buildPath(actual),
      heuristicPath: buildPath(heuristic),
      mlPath: buildPath(ml),
      ticks,
      xTicks,
      count,
    };
  }, [daily, dates]);

  const activeIndex =
    hover == null
      ? dates.length - 1
      : Math.max(0, Math.min(dates.length - 1, hover));

  if (dates.length === 0) return null;

  const handleMove = (event) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * W;
    const ratio = (svgX - PAD.left) / INNER_W;
    setHover(Math.max(0, Math.min(dates.length - 1, Math.round(ratio * (dates.length - 1)))));
  };

  const actualValue = daily.actual?.[activeIndex];
  const heuristicValue = daily.heuristic?.[activeIndex];
  const mlValue = daily.ml?.[activeIndex];

  return (
    <div className="demand-chart">
      <div className="chart-readout">
        <span className="readout-date">{formatDate(dates[activeIndex])}</span>
        <span className="readout-actual">
          Actual {actualValue != null ? compactFmt.format(actualValue) : '–'}
        </span>
        <span className="readout-heuristic">
          Heuristic {heuristicValue != null ? compactFmt.format(heuristicValue) : '–'}
        </span>
        <span className="readout-ml">
          ML {mlValue != null ? compactFmt.format(mlValue) : '–'}
        </span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Validation chart comparing actual network ridership against heuristic and ML predictions"
        onMouseMove={handleMove}
        onMouseLeave={() => setHover(null)}
      >
        {layout.ticks.map((tick) => (
          <g key={tick.y}>
            <line
              x1={PAD.left}
              x2={PAD.left + INNER_W}
              y1={tick.y}
              y2={tick.y}
              className="chart-grid"
            />
            <text
              x={PAD.left - 9}
              y={tick.y + 3}
              textAnchor="end"
              className="chart-axis-label"
            >
              {compactFmt.format(tick.value)}
            </text>
          </g>
        ))}
        {layout.xTicks.map((tick) => (
          <text
            key={tick.date}
            x={tick.x}
            y={H - 10}
            textAnchor="middle"
            className="chart-axis-label"
          >
            {shortDate(tick.date)}
          </text>
        ))}
        {layout.actualPath && <path d={layout.actualPath} className="chart-line actual" />}
        {layout.heuristicPath && (
          <path d={layout.heuristicPath} className="chart-line heuristic" />
        )}
        {layout.mlPath && <path d={layout.mlPath} className="chart-line ml" />}
        <line
          x1={layout.xFor(activeIndex)}
          x2={layout.xFor(activeIndex)}
          y1={PAD.top}
          y2={BASE_Y}
          className="chart-cursor"
        />
        {actualValue != null && (
          <circle
            cx={layout.xFor(activeIndex)}
            cy={layout.yFor(actualValue)}
            r="4"
            fill="#64748b"
            stroke="#fff"
            strokeWidth="1.5"
          />
        )}
        {mlValue != null && (
          <circle
            cx={layout.xFor(activeIndex)}
            cy={layout.yFor(mlValue)}
            r="4"
            fill="#0284c7"
            stroke="#fff"
            strokeWidth="1.5"
          />
        )}
      </svg>
    </div>
  );
}

export default function ModelComparison() {
  const [data, setData] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchJson('/api/model-comparison', 'model comparison')
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!data) return null;

  const entries = data.entries;
  const exits = data.exits;
  const daily = entries?.networkDaily;

  return (
    <section className="panel comparison-panel">
      <details>
        <summary>
          <span>
            Model validation · last {data.testPeriod?.days ?? 28} days, day-ahead (ML vs
            heuristic)
          </span>
        </summary>
        <div className="comparison-body">
          <div className="comparison-grid">
            <MetricCard title="Station entries" data={entries ?? {}} />
            <MetricCard title="Station exits" data={exits ?? {}} />
          </div>
          {daily && (
            <div className="comparison-chart">
              <div className="chart-head">
                <span className="eyebrow">
                  Network daily entries · {formatDate(daily.dates[0])} –{' '}
                  {formatDate(daily.dates[daily.dates.length - 1])}
                </span>
                <div className="chart-legend">
                  <span>
                    <i className="legend-actual" />
                    Actual
                  </span>
                  <span>
                    <i className="legend-heuristic" />
                    Heuristic
                  </span>
                  <span>
                    <i className="legend-ml" />
                    ML
                  </span>
                </div>
              </div>
              <ComparisonChart daily={daily} />
            </div>
          )}
          {data.notes?.length > 0 && (
            <p className="comparison-note">{data.notes.join(' ')}</p>
          )}
          {data.model && (
            <p className="comparison-note">
              Model: {data.model.name} · trained {formatDate(data.trainPeriod?.start)} –{' '}
              {formatDate(data.trainPeriod?.end)} · evaluated{' '}
              {formatDate(data.testPeriod?.start)} – {formatDate(data.testPeriod?.end)}.
            </p>
          )}
        </div>
      </details>
    </section>
  );
}

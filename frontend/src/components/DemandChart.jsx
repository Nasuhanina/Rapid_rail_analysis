import { useMemo, useRef, useState } from 'react';

const W = 880;
const H = 280;
const PAD = { top: 14, right: 16, bottom: 32, left: 58 };
const INNER_W = W - PAD.left - PAD.right;
const INNER_H = H - PAD.top - PAD.bottom;
const BASE_Y = PAD.top + INNER_H;

function fmt(value) {
  if (value === null || value === undefined) return '–';
  return Math.round(value).toLocaleString('en-US');
}

function fmtAxis(value) {
  if (value >= 1000000) return `${(value / 1000000).toFixed(value % 1000000 ? 1 : 0)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(value % 1000 ? 1 : 0)}k`;
  return String(Math.round(value));
}

function niceMax(value) {
  if (value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const fraction = value / 10 ** exponent;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * 10 ** exponent;
}

function pointLabel(date) {
  if (date.length === 7) {
    return new Date(`${date}-01T00:00:00`).toLocaleString('en-US', {
      month: 'short',
      year: 'numeric',
    });
  }
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function axisTickLabel(date) {
  if (date.length === 7) {
    return new Date(`${date}-01T00:00:00`).toLocaleString('en-US', { month: 'short' });
  }
  return String(Number(date.slice(8, 10)));
}

export default function DemandChart({ days }) {
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);

  const layout = useMemo(() => {
    const rawMax = Math.max(
      1,
      ...days.map((day) => Math.max(day.boardings ?? 0, day.alightings ?? 0))
    );
    const maxVal = niceMax(rawMax);
    const count = days.length;
    const xFor = (index) =>
      PAD.left + (count > 1 ? (index / (count - 1)) * INNER_W : INNER_W / 2);
    const yFor = (value) => PAD.top + INNER_H - (value / maxVal) * INNER_H;

    const buildPath = (key) => {
      let path = '';
      let open = false;
      days.forEach((day, index) => {
        const value = day[key];
        if (value == null) {
          open = false;
          return;
        }
        path += `${open ? 'L' : 'M'}${xFor(index).toFixed(1)} ${yFor(value).toFixed(1)} `;
        open = true;
      });
      return path.trim();
    };

    const buildArea = (key) => {
      let path = '';
      let points = [];
      const flush = () => {
        if (points.length > 1) {
          path += `M${points[0].x} ${BASE_Y} ${points
            .map((point) => `L${point.x} ${point.y}`)
            .join(' ')} L${points[points.length - 1].x} ${BASE_Y} Z `;
        }
        points = [];
      };
      days.forEach((day, index) => {
        const value = day[key];
        if (value == null) {
          flush();
          return;
        }
        points.push({ x: xFor(index).toFixed(1), y: yFor(value).toFixed(1) });
      });
      flush();
      return path.trim();
    };

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      value: maxVal * ratio,
      y: yFor(maxVal * ratio),
    }));
    const isMonthly = days.length > 0 && days[0].date.length === 7;
    const xTicks = days
      .map((day, index) => ({
        x: xFor(index),
        label: axisTickLabel(day.date),
        day: Number(day.date.slice(8, 10)),
      }))
      .filter((tick) => isMonthly || tick.day === 1 || tick.day % 5 === 0);

    return {
      xFor,
      yFor,
      isMonthly,
      entriesPath: buildPath('boardings'),
      exitsPath: buildPath('alightings'),
      entriesArea: buildArea('boardings'),
      exitsArea: buildArea('alightings'),
      ticks,
      xTicks,
    };
  }, [days]);

  const activeIndex =
    hover == null ? null : Math.max(0, Math.min(days.length - 1, hover));
  const displayDay =
    activeIndex != null ? days[activeIndex] : days[days.length - 1] ?? null;

  const handleMove = (event) => {
    const rect = svgRef.current.getBoundingClientRect();
    if (!rect.width || days.length === 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * W;
    const ratio = (svgX - PAD.left) / INNER_W;
    const index = Math.round(ratio * (days.length - 1));
    setHover(Math.max(0, Math.min(days.length - 1, index)));
  };

  return (
    <div className="demand-chart">
      <div className="chart-readout">
        {displayDay ? (
          <>
            <span className="readout-date">{pointLabel(displayDay.date)}</span>
            <span className="readout-entries">Entries {fmt(displayDay.boardings)}</span>
            <span className="readout-exits">Exits {fmt(displayDay.alightings)}</span>
            {activeIndex == null && (
              <span className="readout-hint">
                {layout.isMonthly ? 'latest month' : 'latest day'}
              </span>
            )}
          </>
        ) : (
          <span className="readout-hint">No data</span>
        )}
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Monthly entries and exits chart"
        onMouseMove={handleMove}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="entries-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0284c7" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#0284c7" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="exits-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ea580c" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#ea580c" stopOpacity="0" />
          </linearGradient>
        </defs>

        {layout.ticks.map((tick) => (
          <g key={tick.value}>
            <line
              x1={PAD.left}
              x2={PAD.left + INNER_W}
              y1={tick.y}
              y2={tick.y}
              className={tick.value === 0 ? 'chart-baseline' : 'chart-grid'}
            />
            <text
              x={PAD.left - 9}
              y={tick.y + 3}
              textAnchor="end"
              className="chart-axis-label"
            >
              {fmtAxis(tick.value)}
            </text>
          </g>
        ))}

        {layout.exitsArea && (
          <path d={layout.exitsArea} fill="url(#exits-area)" className="chart-area" />
        )}
        {layout.entriesArea && (
          <path d={layout.entriesArea} fill="url(#entries-area)" className="chart-area" />
        )}

        {layout.xTicks.map((tick, index) => (
          <text
            key={`${tick.label}-${index}`}
            x={tick.x}
            y={H - 10}
            textAnchor="middle"
            className="chart-axis-label"
          >
            {tick.label}
          </text>
        ))}

        {layout.exitsPath && (
          <path d={layout.exitsPath} className="chart-line exits" />
        )}
        {layout.entriesPath && (
          <path d={layout.entriesPath} className="chart-line entries" />
        )}

        {activeIndex != null && days[activeIndex] && (
          <g>
            <line
              x1={layout.xFor(activeIndex)}
              x2={layout.xFor(activeIndex)}
              y1={PAD.top}
              y2={BASE_Y}
              className="chart-cursor"
            />
            {days[activeIndex].alightings != null && (
              <circle
                cx={layout.xFor(activeIndex)}
                cy={layout.yFor(days[activeIndex].alightings)}
                r="4.2"
                className="chart-dot exits"
              />
            )}
            {days[activeIndex].boardings != null && (
              <circle
                cx={layout.xFor(activeIndex)}
                cy={layout.yFor(days[activeIndex].boardings)}
                r="4.2"
                className="chart-dot entries"
              />
            )}
          </g>
        )}
      </svg>
    </div>
  );
}

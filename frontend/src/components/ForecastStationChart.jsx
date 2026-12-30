import { useMemo, useRef, useState } from 'react';

const W = 880;
const H = 270;
const PAD = { top: 14, right: 18, bottom: 32, left: 58 };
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
  const nice =
    fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * 10 ** exponent;
}

function shortDate(date) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

function longDate(date) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function ForecastStationChart({ history, predicted }) {
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);

  const layout = useMemo(() => {
    const points = [
      ...history.map((day) => ({ ...day, predicted: false })),
      {
        date: predicted.date,
        boardings: predicted.boardings ?? null,
        alightings: predicted.alightings ?? null,
        predicted: true,
      },
    ];
    const count = points.length;
    const lastHistory = count - 2;
    const rawMax = Math.max(
      1,
      ...points.map((point) => Math.max(point.boardings ?? 0, point.alightings ?? 0))
    );
    const maxVal = niceMax(rawMax);
    const xFor = (index) =>
      PAD.left + (count > 1 ? (index / (count - 1)) * INNER_W : INNER_W / 2);
    const yFor = (value) => PAD.top + INNER_H - (value / maxVal) * INNER_H;

    const buildHistoricalPath = (key) => {
      let path = '';
      let open = false;
      for (let index = 0; index <= lastHistory; index += 1) {
        const value = points[index][key];
        if (value == null) {
          open = false;
          continue;
        }
        path += `${open ? 'L' : 'M'}${xFor(index).toFixed(1)} ${yFor(value).toFixed(1)} `;
        open = true;
      }
      return path.trim();
    };

    const buildArea = (key) => {
      let path = '';
      let segment = [];
      const flush = () => {
        if (segment.length > 1) {
          path += `M${segment[0].x} ${BASE_Y} ${segment
            .map((point) => `L${point.x} ${point.y}`)
            .join(' ')} L${segment[segment.length - 1].x} ${BASE_Y} Z `;
        }
        segment = [];
      };
      for (let index = 0; index <= lastHistory; index += 1) {
        const value = points[index][key];
        if (value == null) {
          flush();
          continue;
        }
        segment.push({ x: xFor(index).toFixed(1), y: yFor(value).toFixed(1), index });
      }
      flush();
      return path.trim();
    };

    const buildProjection = (key) => {
      const predictedValue = points[count - 1][key];
      if (predictedValue == null) return '';
      let lastIndex = -1;
      for (let index = lastHistory; index >= 0; index -= 1) {
        if (points[index][key] != null) {
          lastIndex = index;
          break;
        }
      }
      if (lastIndex < 0) return '';
      return `M${xFor(lastIndex).toFixed(1)} ${yFor(points[lastIndex][key]).toFixed(1)} L${xFor(
        count - 1
      ).toFixed(1)} ${yFor(predictedValue).toFixed(1)}`;
    };

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      value: maxVal * ratio,
      y: yFor(maxVal * ratio),
    }));

    const xTicks = points
      .map((point, index) => ({
        x: xFor(index),
        label: shortDate(point.date),
        predicted: point.predicted,
        show: index === 0 || index === count - 1 || index % 5 === 0,
      }))
      .filter((tick) => tick.show);
    const filteredTicks = xTicks.filter(
      (tick, index) => index === 0 || tick.x - xTicks[index - 1].x > 36
    );

    return {
      points,
      xFor,
      yFor,
      entriesPath: buildHistoricalPath('boardings'),
      exitsPath: buildHistoricalPath('alightings'),
      entriesArea: buildArea('boardings'),
      exitsArea: buildArea('alightings'),
      entriesProjection: buildProjection('boardings'),
      exitsProjection: buildProjection('alightings'),
      ticks,
      xTicks: filteredTicks,
    };
  }, [history, predicted]);

  const activeIndex =
    hover == null ? layout.points.length - 1 : Math.max(0, Math.min(layout.points.length - 1, hover));
  const activePoint = layout.points[activeIndex];

  const handleMove = (event) => {
    const rect = svgRef.current.getBoundingClientRect();
    if (!rect.width || layout.points.length === 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * W;
    const ratio = (svgX - PAD.left) / INNER_W;
    const index = Math.round(ratio * (layout.points.length - 1));
    setHover(Math.max(0, Math.min(layout.points.length - 1, index)));
  };

  return (
    <div className="demand-chart">
      <div className="chart-readout">
        <span className="readout-date">{longDate(activePoint.date)}</span>
        {activePoint.predicted && <span className="readout-predicted">Predicted</span>}
        <span className="readout-entries">Entries {fmt(activePoint.boardings)}</span>
        <span className="readout-exits">Exits {fmt(activePoint.alightings)}</span>
        <span className="readout-hint">hover to inspect recent days</span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Recent daily ridership with predicted value"
        onMouseMove={handleMove}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="fsc-entries-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0284c7" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#0284c7" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="fsc-exits-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ea580c" stopOpacity="0.1" />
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
          <path d={layout.exitsArea} fill="url(#fsc-exits-area)" className="chart-area" />
        )}
        {layout.entriesArea && (
          <path d={layout.entriesArea} fill="url(#fsc-entries-area)" className="chart-area" />
        )}

        {layout.xTicks.map((tick, index) => (
          <text
            key={`${tick.label}-${index}`}
            x={tick.x}
            y={H - 10}
            textAnchor="middle"
            className={`chart-axis-label ${tick.predicted ? 'predicted' : ''}`}
          >
            {tick.predicted ? 'Predicted' : tick.label}
          </text>
        ))}

        {layout.exitsPath && <path d={layout.exitsPath} className="chart-line exits" />}
        {layout.entriesPath && <path d={layout.entriesPath} className="chart-line entries" />}
        {layout.exitsProjection && (
          <path d={layout.exitsProjection} className="chart-line exits projected" />
        )}
        {layout.entriesProjection && (
          <path d={layout.entriesProjection} className="chart-line entries projected" />
        )}

        <line
          x1={layout.xFor(activeIndex)}
          x2={layout.xFor(activeIndex)}
          y1={PAD.top}
          y2={BASE_Y}
          className="chart-cursor"
        />
        {activePoint.alightings != null && (
          <circle
            cx={layout.xFor(activeIndex)}
            cy={layout.yFor(activePoint.alightings)}
            r={activePoint.predicted ? 5 : 4.2}
            className={`chart-dot exits ${activePoint.predicted ? 'predicted' : ''}`}
          />
        )}
        {activePoint.boardings != null && (
          <circle
            cx={layout.xFor(activeIndex)}
            cy={layout.yFor(activePoint.boardings)}
            r={activePoint.predicted ? 5 : 4.2}
            className={`chart-dot entries ${activePoint.predicted ? 'predicted' : ''}`}
          />
        )}
      </svg>
    </div>
  );
}

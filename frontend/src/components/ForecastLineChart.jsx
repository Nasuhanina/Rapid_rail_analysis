import { useMemo, useRef, useState } from 'react';
import { capacityColor } from '../utils';

const W = 860;
const H = 270;
const PAD = { top: 18, right: 58, bottom: 48, left: 64 };
const INNER_W = W - PAD.left - PAD.right;
const INNER_H = H - PAD.top - PAD.bottom;
const BASE_Y = PAD.top + INNER_H;

const compactFmt = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const numberFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

function niceMax(value) {
  if (value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const fraction = value / 10 ** exponent;
  const nice =
    fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * 10 ** exponent;
}

function fullDate(dateString) {
  return new Date(`${dateString}T00:00:00`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function shortDate(dateString) {
  return new Date(`${dateString}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

function shortDay(dateString) {
  return new Date(`${dateString}T00:00:00`).toLocaleDateString('en-GB', {
    weekday: 'short',
  });
}

export default function ForecastLineChart({ forecasts, routeId, history = [] }) {
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);

  const layout = useMemo(() => {
    const hist = history.slice(-21).map((day) => ({
      date: day.date,
      entries: day.boardings ?? null,
      exits: day.alightings ?? null,
      occupancy: null,
      predicted: false,
    }));
    const pred = forecasts.map((forecast) => {
      const line = (forecast.lines ?? []).find((item) => item.routeId === routeId) ?? {};
      return {
        date: forecast.date,
        entries: line.predictedEntries ?? null,
        exits: line.predictedExits ?? null,
        occupancy: line.peakOccupancy ?? 0,
        predicted: true,
      };
    });

    const countH = hist.length;
    const countP = pred.length;
    const hasHistory = countH > 0;
    const histZone = hasHistory ? INNER_W * 0.68 : 0;
    const gap = hasHistory ? INNER_W * 0.05 : 0;
    const predZone = INNER_W - histZone - gap;
    const histSlot = hasHistory ? histZone / countH : 0;
    const predSlot = countP > 0 ? predZone / countP : 0;
    const xHist = (index) => PAD.left + histSlot * (index + 0.5);
    const xPred = (index) => PAD.left + histZone + gap + predSlot * (index + 0.5);
    const predStart = PAD.left + histZone + gap;
    const separatorX = PAD.left + histZone + gap * 0.5;

    const histPoints = hist.map((point, index) => ({ ...point, x: xHist(index) }));
    const predPoints = pred.map((point, index) => ({ ...point, x: xPred(index) }));
    const allPoints = [...histPoints, ...predPoints];

    const rawMax = Math.max(
      1,
      ...allPoints.map((point) => Math.max(point.entries ?? 0, point.exits ?? 0))
    );
    const maxVal = niceMax(rawMax);
    const yFor = (value) => PAD.top + INNER_H - (value / maxVal) * INNER_H;
    const yOccupancy = (value) =>
      PAD.top + INNER_H - (Math.max(0, Math.min(100, value)) / 100) * INNER_H;

    const makeBars = (points, slot, kind) => {
      const barWidth = Math.min(20, Math.max(3.5, slot * 0.3));
      return points.flatMap((point) => {
        const bars = [];
        if (point.entries != null) {
          const height = Math.max(0, BASE_Y - yFor(point.entries));
          bars.push({
            key: `${kind}-entries-${point.date}`,
            x: point.x - barWidth - 1,
            y: BASE_Y - height,
            width: barWidth,
            height,
            className: `line-chart-bar entries ${kind}`,
            title: `${point.date} · ${
              point.predicted ? 'predicted' : 'actual'
            } entries ${numberFmt.format(point.entries)}`,
          });
        }
        if (point.exits != null) {
          const height = Math.max(0, BASE_Y - yFor(point.exits));
          bars.push({
            key: `${kind}-exits-${point.date}`,
            x: point.x + 1,
            y: BASE_Y - height,
            width: barWidth,
            height,
            className: `line-chart-bar exits ${kind}`,
            title: `${point.date} · ${
              point.predicted ? 'predicted' : 'actual'
            } exits ${numberFmt.format(point.exits)}`,
          });
        }
        return bars;
      });
    };

    const occupancyPath = predPoints
      .map(
        (point, index) =>
          `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${yOccupancy(point.occupancy).toFixed(1)}`
      )
      .join(' ');

    const leftTicks = [0, 0.5, 1].map((ratio) => ({
      y: yFor(maxVal * ratio),
      label: compactFmt.format(maxVal * ratio),
    }));
    const rightTicks = [0, 50, 100].map((value) => ({
      y: yOccupancy(value),
      label: `${value}%`,
    }));

    const histTicks = [];
    if (hasHistory) {
      const step = Math.max(1, Math.ceil(countH / 5));
      for (let index = 0; index < countH; index += step) histTicks.push(index);
      const lastIndex = countH - 1;
      if (histTicks[histTicks.length - 1] !== lastIndex) {
        if (lastIndex - histTicks[histTicks.length - 1] >= Math.ceil(step * 0.6)) {
          histTicks.push(lastIndex);
        } else {
          histTicks[histTicks.length - 1] = lastIndex;
        }
      }
    }

    return {
      histPoints,
      predPoints,
      allPoints,
      histTicks,
      bars: [...makeBars(histPoints, histSlot, 'historical'), ...makeBars(predPoints, predSlot, 'predicted')],
      occupancyPath,
      leftTicks,
      rightTicks,
      yOccupancy,
      xHist,
      xPred,
      predStart,
      predZone,
      separatorX,
      hasHistory,
      countP,
      defaultActive: countP > 0 ? countH : 0,
    };
  }, [forecasts, routeId, history]);

  const activeIndex =
    hover == null
      ? layout.defaultActive
      : Math.max(0, Math.min(layout.allPoints.length - 1, hover));
  const activePoint = layout.allPoints[activeIndex];

  const handleMove = (event) => {
    const rect = svgRef.current.getBoundingClientRect();
    if (!rect.width || layout.allPoints.length === 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * W;
    let nearest = 0;
    let bestDistance = Infinity;
    layout.allPoints.forEach((point, index) => {
      const distance = Math.abs(point.x - svgX);
      if (distance < bestDistance) {
        bestDistance = distance;
        nearest = index;
      }
    });
    setHover(nearest);
  };

  return (
    <div className="demand-chart">
      <div className="chart-readout">
        <span className="readout-date">{fullDate(activePoint.date)}</span>
        <span className={`readout-tag ${activePoint.predicted ? 'predicted' : 'actual'}`}>
          {activePoint.predicted ? 'Predicted' : 'Actual'}
        </span>
        <span className="readout-entries">
          Entries {numberFmt.format(activePoint.entries ?? 0)}
        </span>
        <span className="readout-exits">
          Exits {activePoint.exits != null ? numberFmt.format(activePoint.exits) : '–'}
        </span>
        {activePoint.predicted && (
          <span className="readout-occupancy">
            Peak occupancy {Math.round(activePoint.occupancy)}%
          </span>
        )}
        {hover == null && <span className="readout-hint">hover to inspect history &amp; forecast</span>}
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Line ridership history and five day prediction"
        onMouseMove={handleMove}
        onMouseLeave={() => setHover(null)}
      >
        {layout.hasHistory && (
          <rect
            x={layout.predStart - 6}
            y={PAD.top}
            width={layout.predZone + 12}
            height={INNER_H}
            rx="8"
            className="chart-zone-bg"
          />
        )}

        {layout.leftTicks.map((tick) => (
          <g key={`left-${tick.label}`}>
            <line
              x1={PAD.left}
              x2={PAD.left + INNER_W}
              y1={tick.y}
              y2={tick.y}
              className={tick.label === '0' ? 'chart-baseline' : 'chart-grid'}
            />
            <text
              x={PAD.left - 9}
              y={tick.y + 3}
              textAnchor="end"
              className="chart-axis-label"
            >
              {tick.label}
            </text>
          </g>
        ))}

        {layout.rightTicks.map((tick) => (
          <text
            key={`right-${tick.label}`}
            x={PAD.left + INNER_W + 9}
            y={tick.y + 3}
            textAnchor="start"
            className="chart-axis-label"
          >
            {tick.label}
          </text>
        ))}

        {layout.hasHistory && (
          <>
            <text
              x={PAD.left + 4}
              y={PAD.top - 5}
              className="chart-zone-label"
            >
              HISTORY
            </text>
            <line
              x1={layout.separatorX}
              x2={layout.separatorX}
              y1={PAD.top}
              y2={BASE_Y}
              className="chart-zone-divider"
            />
          </>
        )}
        <text
          x={layout.predStart + layout.predZone / 2}
          y={PAD.top - 5}
          textAnchor="middle"
          className="chart-zone-label forecast"
        >
          5-DAY FORECAST
        </text>

        {layout.histTicks.map((index) => (
          <text
            key={`h-${layout.histPoints[index].date}`}
            x={layout.histPoints[index].x}
            y={H - 14}
            textAnchor="middle"
            className="chart-axis-label"
          >
            {shortDate(layout.histPoints[index].date)}
          </text>
        ))}

        {layout.predPoints.map((point) => (
          <g key={`p-${point.date}`}>
            <text
              x={point.x}
              y={H - 27}
              textAnchor="middle"
              className="chart-axis-label predicted"
            >
              {shortDay(point.date)}
            </text>
            <text
              x={point.x}
              y={H - 14}
              textAnchor="middle"
              className="chart-axis-label predicted"
            >
              {shortDate(point.date)}
            </text>
          </g>
        ))}

        {layout.bars.map((bar) => (
          <rect
            key={bar.key}
            x={bar.x}
            y={bar.y}
            width={bar.width}
            height={bar.height}
            rx="2.5"
            className={bar.className}
          >
            <title>{bar.title}</title>
          </rect>
        ))}

        {layout.occupancyPath && (
          <path d={layout.occupancyPath} className="chart-line occupancy" />
        )}
        {layout.predPoints.map((point, index) => {
          const historyCount = layout.histPoints.length;
          const isActive = activeIndex === historyCount + index;
          return (
            <circle
              key={`occ-${point.date}`}
              cx={point.x}
              cy={layout.yOccupancy(point.occupancy)}
              r={isActive ? 5 : 3.6}
              fill={capacityColor(point.occupancy / 100)}
              className="chart-dot occupancy-dot"
            />
          );
        })}

        {activePoint && (
          <line
            x1={activePoint.x}
            x2={activePoint.x}
            y1={PAD.top}
            y2={BASE_Y}
            className="chart-cursor"
          />
        )}
      </svg>
    </div>
  );
}

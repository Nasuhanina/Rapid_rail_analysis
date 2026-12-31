import { useEffect, useRef, useState } from 'react';
import { fetchJson } from '../api';
import { formatDate } from '../utils';
import ForecastStationChart from './ForecastStationChart';
import ForecastLineChart from './ForecastLineChart';

const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function formatChange(value) {
  if (value === null || value === undefined) return 'no baseline';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}%`;
}

function changeClass(value) {
  if (value === null || value === undefined) return 'flat';
  if (value > 0.5) return 'up';
  if (value < -0.5) return 'down';
  return 'flat';
}

function capacityColor(value) {
  if (value >= 70) return '#ef4444';
  if (value >= 45) return '#f97316';
  if (value >= 25) return '#eab308';
  return '#22c55e';
}

function dayLabel(dateString) {
  if (dateString === todayIso()) return 'Today';
  return new Date(`${dateString}T00:00:00`).toLocaleDateString('en-GB', {
    weekday: 'short',
  });
}

function dayDate(dateString) {
  return new Date(`${dateString}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

export default function ForecastPanel({ network, onSelectStop, onShowLine }) {
  const [startDate, setStartDate] = useState(todayIso);
  const [forecasts, setForecasts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedStationId, setSelectedStationId] = useState(null);
  const [selectedLineId, setSelectedLineId] = useState(null);
  const dayTabRefs = useRef([]);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [lineHistory, setLineHistory] = useState([]);
  const [lineHistoryLoading, setLineHistoryLoading] = useState(false);

  const forecast = forecasts[activeIndex] ?? null;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setActiveIndex(0);
    setSelectedStationId(null);
    setSelectedLineId(null);
    fetchJson(
      `/api/forecast/range?start=${encodeURIComponent(startDate)}&days=5`,
      'forecast'
    )
      .then((data) => {
        if (cancelled) return;
        setForecasts(data.days ?? []);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setForecasts([]);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [startDate]);

  useEffect(() => {
    setSelectedStationId(null);
  }, [startDate]);

  useEffect(() => {
    if (!selectedStationId) {
      setHistory([]);
      return undefined;
    }
    let cancelled = false;
    setHistory([]);
    setHistoryLoading(true);
    fetchJson(
      `/api/demand/daily/${encodeURIComponent(selectedStationId)}`,
      'station history'
    )
      .then((data) => {
        if (!cancelled) setHistory(data.days ?? []);
      })
      .catch(() => {
        if (!cancelled) setHistory([]);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedStationId]);

  useEffect(() => {
    if (!selectedLineId) {
      setLineHistory([]);
      return undefined;
    }
    let cancelled = false;
    setLineHistory([]);
    setLineHistoryLoading(true);
    fetchJson(
      `/api/line/daily/${encodeURIComponent(selectedLineId)}`,
      'line history'
    )
      .then((data) => {
        if (!cancelled) setLineHistory(data.days ?? []);
      })
      .catch(() => {
        if (!cancelled) setLineHistory([]);
      })
      .finally(() => {
        if (!cancelled) setLineHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedLineId]);

  const selectedLine =
    forecast?.lines.find((line) => line.routeId === selectedLineId) ?? null;
  const recentLineHistory =
    selectedLine && forecast
      ? lineHistory.filter((day) => day.date <= forecast.cutoff).slice(-21)
      : [];
  const selectedStation =
    forecast?.topStations.find((station) => station.stopId === selectedStationId) ?? null;
  const selectedStop = selectedStation
    ? network.stops.find((stop) => stop.id === selectedStation.stopId)
    : null;
  const recentHistory =
    selectedStation && forecast
      ? history.filter((day) => day.date <= forecast.cutoff).slice(-30)
      : [];

  return (
    <section className="panel forecast-panel">
      <div className="forecast-head">
        <div>
          <span className="eyebrow">Prediction · up to 5 days</span>
          <h2>Movement &amp; train capacity forecast</h2>
          {forecast && (
            <p className="forecast-sub">
              {forecast.weekday}, {formatDate(forecast.date)} · {forecast.dayType} service
              · forecast uses data up to {formatDate(forecast.cutoff)}
            </p>
          )}
        </div>
        <label className="forecast-date">
          <span className="eyebrow">Forecast start</span>
          <input
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </label>
      </div>

      {loading && <p className="forecast-empty">Predicting the next 5 days…</p>}
      {error && <p className="forecast-empty error">{error}</p>}

      {!loading && !error && forecasts.length > 0 && (
        <div
          className="forecast-days"
          role="tablist"
          aria-label="Forecast days"
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const current = activeIndex;
            let next = current;
            if (event.key === 'ArrowRight') next = (current + 1) % forecasts.length;
            if (event.key === 'ArrowLeft')
              next = (current - 1 + forecasts.length) % forecasts.length;
            if (event.key === 'Home') next = 0;
            if (event.key === 'End') next = forecasts.length - 1;
            setActiveIndex(next);
            requestAnimationFrame(() => dayTabRefs.current[next]?.focus());
          }}
        >
          {forecasts.map((day, index) => (
            <button
              key={day.date}
              ref={(node) => {
                dayTabRefs.current[index] = node;
              }}
              type="button"
              role="tab"
              aria-selected={index === activeIndex}
              tabIndex={index === activeIndex ? 0 : -1}
              className={`forecast-day ${index === activeIndex ? 'active' : ''}`}
              onClick={() => setActiveIndex(index)}
            >
              <span className="forecast-day-label">{dayLabel(day.date)}</span>
              <span className="forecast-day-date">{dayDate(day.date)}</span>
              <span className="forecast-day-value">
                {compactNumber.format(day.predicted.entries)} entries
              </span>
              <span className={`forecast-day-change ${changeClass(day.changePct)}`}>
                {formatChange(day.changePct)}
              </span>
            </button>
          ))}
        </div>
      )}

      {!loading && !error && forecast && (
        <>
          <div className="forecast-grid">
            <div className="forecast-totals">
              <div className="forecast-metric">
                <span className="eyebrow">Predicted entries · {dayLabel(forecast.date)}</span>
                <strong>{compactNumber.format(forecast.predicted.entries)}</strong>
                <span className={`forecast-change ${changeClass(forecast.changePct)}`}>
                  {formatChange(forecast.changePct)} vs typical {forecast.dayType}
                </span>
              </div>
              <div className="forecast-metric">
                <span className="eyebrow">
                  Predicted exits{forecast.exitsPartial ? ' · reported stations' : ''}
                </span>
                <strong>
                  {forecast.predicted.exits != null
                    ? compactNumber.format(forecast.predicted.exits)
                    : '–'}
                </strong>
                <span className={`forecast-change ${changeClass(forecast.exitsChangePct)}`}>
                  {formatChange(forecast.exitsChangePct)} vs typical {forecast.dayType}
                </span>
              </div>
              <p className="forecast-note">
                Peak movement expected {forecast.peakWindow}
                {forecast.busiestLine
                  ? ` · fullest line: ${forecast.busiestLine.name} (~${forecast.busiestLine.peakOccupancy.toFixed(0)}% capacity)`
                  : ''}
              </p>
            </div>

            <div className="forecast-lines">
              <div className="forecast-section-head">
                <span className="eyebrow">Predicted peak train capacity</span>
                <span className="muted">Click a line for details</span>
              </div>
              <div className="capacity-list">
                {forecast.lines.map((line) => (
                  <button
                    key={line.routeId}
                    type="button"
                    className={`capacity-row ${
                      selectedLineId === line.routeId ? 'active' : ''
                    }`}
                    title={`Show ${line.name} prediction details`}
                    aria-expanded={selectedLineId === line.routeId}
                    onClick={() => {
                      setSelectedStationId(null);
                      setSelectedLineId((previous) =>
                        previous === line.routeId ? null : line.routeId
                      );
                    }}
                  >
                    <span className="capacity-line">
                      <i style={{ background: line.color }} />
                      {line.name}
                    </span>
                    <span className="capacity-bar">
                      <span
                        className="capacity-fill"
                        style={{
                          width: `${Math.max(2, Math.min(100, line.peakOccupancy))}%`,
                          background: capacityColor(line.peakOccupancy),
                        }}
                      />
                    </span>
                    <span className="capacity-value">
                      {line.peakOccupancy.toFixed(0)}%
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="forecast-stations">
              <div className="forecast-section-head">
                <span className="eyebrow">Busiest stations · predicted entries</span>
              </div>
              <div className="forecast-station-list">
                {forecast.topStations.map((station) => (
                  <button
                    key={station.stopId}
                    type="button"
                    className={`forecast-station ${
                      selectedStationId === station.stopId ? 'active' : ''
                    }`}
                    title={`Show ${station.name.trim()} prediction chart`}
                    aria-expanded={selectedStationId === station.stopId}
                    onClick={() => {
                      setSelectedLineId(null);
                      setSelectedStationId((previous) =>
                        previous === station.stopId ? null : station.stopId
                      );
                    }}
                  >
                    <i className="dot" style={{ background: station.color }} />
                    <span className="forecast-station-name">{station.name.trim()}</span>
                    <span className="forecast-station-value">
                      {compactNumber.format(station.predictedEntries)}
                    </span>
                    <span className={`forecast-change ${changeClass(station.changePct)}`}>
                      {formatChange(station.changePct)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {selectedLine && (
            <div className="forecast-line-detail">
              <div className="forecast-detail-head">
                <div className="forecast-detail-title">
                  <i className="dot" style={{ background: selectedLine.color }} />
                  <div>
                    <span className="eyebrow">Predicted line</span>
                    <strong>{selectedLine.name}</strong>
                    <span className="muted">
                      {selectedLine.category} · {formatDate(forecast.date)} ·{' '}
                      {selectedLine.capacity ? `${selectedLine.capacity} pax/train capacity` : 'no capacity data'}
                    </span>
                  </div>
                </div>
                <div className="forecast-detail-values">
                  <div>
                    <span>Predicted entries · active day</span>
                    <strong>{compactNumber.format(selectedLine.predictedEntries)}</strong>
                    <em className={changeClass(selectedLine.changePct)}>
                      {formatChange(selectedLine.changePct)}
                    </em>
                  </div>
                  <div>
                    <span>Predicted peak occupancy</span>
                    <strong>{selectedLine.peakOccupancy.toFixed(0)}%</strong>
                  </div>
                  {onShowLine && (
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => onShowLine(selectedLine.routeId)}
                    >
                      Open on map
                    </button>
                  )}
                  <button
                    type="button"
                    className="close-btn"
                    onClick={() => setSelectedLineId(null)}
                    aria-label="Close predicted line graph"
                  >
                    ×
                  </button>
                </div>
              </div>

              <div className="chart-head">
                <span className="eyebrow">
                  Recent daily history + 5-day prediction · entries, exits &amp; peak occupancy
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
                  <span>
                    <i className="legend-occupancy" />
                    Occupancy %
                  </span>
                </div>
              </div>

              {lineHistoryLoading ? (
                <p className="chart-empty">Loading line history…</p>
              ) : (
                <ForecastLineChart
                  forecasts={forecasts}
                  routeId={selectedLine.routeId}
                  history={recentLineHistory}
                />
              )}
            </div>
          )}

          {selectedStation && (
            <div className="forecast-station-detail">
              <div className="forecast-detail-head">
                <div className="forecast-detail-title">
                  <i className="dot" style={{ background: selectedStation.color }} />
                  <div>
                    <span className="eyebrow">Predicted station</span>
                    <strong>{selectedStation.name.trim()}</strong>
                    <span className="muted">
                      {selectedStation.routeName} · {formatDate(forecast.date)}
                    </span>
                  </div>
                </div>
                <div className="forecast-detail-values">
                  <div>
                    <span>Predicted entries</span>
                    <strong>{compactNumber.format(selectedStation.predictedEntries)}</strong>
                    <em className={changeClass(selectedStation.changePct)}>
                      {formatChange(selectedStation.changePct)}
                    </em>
                  </div>
                  <div>
                    <span>Predicted exits</span>
                    <strong>
                      {selectedStation.predictedExits != null
                        ? compactNumber.format(selectedStation.predictedExits)
                        : '–'}
                    </strong>
                  </div>
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => selectedStop && onSelectStop(selectedStop)}
                  >
                    Station details
                  </button>
                  <button
                    type="button"
                    className="close-btn"
                    onClick={() => setSelectedStationId(null)}
                    aria-label="Close prediction chart"
                  >
                    ×
                  </button>
                </div>
              </div>

              <div className="chart-head">
                <span className="eyebrow">Last 30 days &amp; predicted value</span>
                <div className="chart-legend">
                  <span>
                    <i className="legend-entries" />
                    Entries
                  </span>
                  <span>
                    <i className="legend-exits" />
                    Exits
                  </span>
                  <span>
                    <i className="legend-predicted" />
                    Predicted
                  </span>
                </div>
              </div>

              {historyLoading ? (
                <p className="chart-empty">Loading station history…</p>
              ) : recentHistory.length > 0 ? (
                <ForecastStationChart
                  history={recentHistory}
                  predicted={{
                    date: forecast.date,
                    boardings: selectedStation.predictedEntries,
                    alightings: selectedStation.predictedExits,
                  }}
                />
              ) : (
                <p className="chart-empty">No historical daily data for this station.</p>
              )}
            </div>
          )}

          <p className="forecast-method">{forecast.method}</p>
        </>
      )}
    </section>
  );
}

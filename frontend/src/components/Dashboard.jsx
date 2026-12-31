import { useMemo } from 'react';
import TimelineControls from './TimelineControls';
import StationPanel from './StationPanel';
import ForecastPanel from './ForecastPanel';
import FrequencyPanel from './FrequencyPanel';
import CapacityPanel from './CapacityPanel';
import ModelComparison from './ModelComparison';
import ScenarioPanel from './ScenarioPanel';
import { formatDateRange, formatMonth } from '../utils';

const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

export default function Dashboard({
  network,
  demand,
  baselineDemand,
  month,
  activeTab,
  onChangeTab,
  selectedRoutes,
  onToggleRoute,
  onClearRoutes,
  selectedStop,
  onSelectStop,
  onClearStop,
  onOpenMap,
  onShowLine,
  timeline,
  meta,
}) {
  const summary = useMemo(() => {
    let entries = 0;
    for (const stats of Object.values(demand)) {
      entries += stats.weekday?.boardings ?? 0;
    }
    return { entries, withData: Object.keys(demand).length };
  }, [demand]);

  const routeStats = useMemo(
    () =>
      network.routes.map((route) => {
        const stops = network.stops.filter((stop) => stop.routeId === route.id);
        let entries = 0;
        for (const stop of stops) {
          entries += demand[stop.id]?.weekday?.boardings ?? 0;
        }
        return { ...route, stopCount: stops.length, entries };
      }),
    [network, demand]
  );

  const topStations = useMemo(
    () =>
      network.stops
        .map((stop) => ({
          stop,
          entries: demand[stop.id]?.weekday?.boardings ?? 0,
        }))
        .filter((item) => item.entries > 0)
        .sort((a, b) => b.entries - a.entries)
        .slice(0, 6),
    [network, demand]
  );

  const tabs = ['insights', 'prediction', 'scenario'];
  const handleTabKeyDown = (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = tabs.indexOf(activeTab);
    let next = current;
    if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
    if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = tabs.length - 1;
    onChangeTab(tabs[next]);
    requestAnimationFrame(() => document.getElementById(`tab-${tabs[next]}`)?.focus());
  };

  return (
    <main className="dashboard">
      <div
        className="dashboard-tabs"
        role="tablist"
        aria-label="Dashboard views"
        onKeyDown={handleTabKeyDown}
      >
        <button
          type="button"
          role="tab"
          id="tab-insights"
          aria-selected={activeTab === 'insights'}
          tabIndex={activeTab === 'insights' ? 0 : -1}
          className={`tab-btn ${activeTab === 'insights' ? 'active' : ''}`}
          onClick={() => onChangeTab('insights')}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              d="M4 20h16M7 16v-5M12 16V8M17 16v-8"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          Insights
        </button>
        <button
          type="button"
          role="tab"
          id="tab-prediction"
          aria-selected={activeTab === 'prediction'}
          tabIndex={activeTab === 'prediction' ? 0 : -1}
          className={`tab-btn ${activeTab === 'prediction' ? 'active' : ''}`}
          onClick={() => onChangeTab('prediction')}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              d="M4 17l5-5 4 3 6-8M15 7h4v4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Prediction
        </button>
        <button
          type="button"
          role="tab"
          id="tab-scenario"
          aria-selected={activeTab === 'scenario'}
          tabIndex={activeTab === 'scenario' ? 0 : -1}
          className={`tab-btn ${activeTab === 'scenario' ? 'active' : ''}`}
          onClick={() => onChangeTab('scenario')}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              d="M4 7h10M18 7h2M4 17h2M10 17h10M12 4v6M8 14v6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          Scenario
        </button>
      </div>

      {activeTab === 'prediction' ? (
        <>
          <ForecastPanel
            network={network}
            onSelectStop={(stop) => {
              onSelectStop(stop);
              onChangeTab('insights');
            }}
            onShowLine={onShowLine}
          />
          <ModelComparison />
        </>
      ) : activeTab === 'scenario' ? (
        <ScenarioPanel
          network={network}
          demand={demand}
          baselineDemand={baselineDemand ?? demand}
          service={timeline.service}
          onChangeService={timeline.onChangeService}
          month={month}
        />
      ) : (
        <>
      <section className="summary-strip">
        <article className="summary-card">
          <span className="eyebrow">Rail lines</span>
          <strong>{network.routes.length}</strong>
          <span className="summary-sub">LRT · MRT · Monorail · BRT</span>
        </article>
        <article className="summary-card">
          <span className="eyebrow">Stations</span>
          <strong>{network.stops.length}</strong>
          <span className="summary-sub">Across the Klang Valley</span>
        </article>
        <article className="summary-card">
          <span className="eyebrow">Stations with ridership</span>
          <strong>{summary.withData}</strong>
          <span className="summary-sub">
            {network.stops.length - summary.withData} without source data
          </span>
        </article>
        <article className="summary-card accent">
          <span className="eyebrow">Avg weekday entries</span>
          <strong>{compactNumber.format(summary.entries)}</strong>
          <span className="summary-sub">
            Daily boardings ·{' '}
            {month === 'all'
              ? meta
                ? formatDateRange(meta.ridership_start, meta.ridership_end)
                : '2026'
              : formatMonth(month)}
          </span>
        </article>
      </section>

      <FrequencyPanel
        network={network}
        service={timeline.service}
        onChangeService={timeline.onChangeService}
      />

      <CapacityPanel
        network={network}
        demand={demand}
        baselineDemand={baselineDemand ?? demand}
        service={timeline.service}
      />

      <div className="dashboard-grid">
        <div className="dashboard-left">
          <section className="panel timeline-panel">
            <div className="section-head">
              <span className="eyebrow">Train simulation</span>
              <span className="muted">
                {timeline.stepMode ? '10-min snapshot steps' : 'Peak & off-peak load'}
              </span>
            </div>
            <TimelineControls {...timeline} />
          </section>

          <section className="panel lines-panel">
            <div className="section-head">
              <span className="eyebrow">Lines</span>
              <button type="button" className="link-btn" onClick={onOpenMap}>
                Open map
              </button>
            </div>
            <p className="lines-hint">
              Select one or more lines to show on the map.
              {month !== 'all' ? ` Showing ${formatMonth(month)} weekday entries.` : ''}
            </p>
            <div className="route-list">
              <button
                type="button"
                className={`route-item ${selectedRoutes.length === 0 ? 'active' : ''}`}
                onClick={onClearRoutes}
              >
                <span className="route-dot all-dot" />
                <span className="route-info">
                  <span className="route-name">All lines</span>
                  <span className="route-meta">
                    {network.routes.length} lines · {network.stops.length} stations
                  </span>
                </span>
                <span className="route-arrow" aria-hidden="true">
                  {selectedRoutes.length === 0 ? '✓' : '+'}
                </span>
              </button>
              {routeStats.map((route) => {
                const selected = selectedRoutes.includes(route.id);
                return (
                  <button
                    key={route.id}
                    type="button"
                    className={`route-item ${selected ? 'active' : ''}`}
                    onClick={() => onToggleRoute(route.id)}
                  >
                    <span className="route-dot" style={{ background: route.color }} />
                    <span className="route-info">
                      <span className="route-name">{route.name}</span>
                      <span className="route-meta">
                        {route.stopCount} stations · {compactNumber.format(route.entries)} weekday entries
                      </span>
                    </span>
                    <span className="badge">{route.category}</span>
                    <span className="route-arrow" aria-hidden="true">
                      {selected ? '✓' : '+'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        <div className="dashboard-main">
          {selectedStop ? (
            <StationPanel
              network={network}
              demand={demand}
              selectedStop={selectedStop}
              onClearStop={onClearStop}
              onOpenMap={onOpenMap}
              meta={meta}
              month={month}
            />
          ) : (
            <section className="panel empty-panel">
              <div className="empty-icon" aria-hidden="true">
                <svg viewBox="0 0 64 64" width="56" height="56" fill="none">
                  <circle cx="32" cy="32" r="30" stroke="currentColor" strokeWidth="2" opacity="0.35" />
                  <path d="M18 38l6-18 8 10 7-14 7 22" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx="18" cy="38" r="3" fill="currentColor" />
                  <circle cx="46" cy="38" r="3" fill="currentColor" />
                  <circle cx="32" cy="30" r="3" fill="currentColor" />
                </svg>
              </div>
              <span className="eyebrow">Station insights</span>
              <h2>Explore ridership across the network</h2>
              <p>
                Open the live map to watch trains move with estimated occupancy, or start
                from one of the busiest stations below.
              </p>
              <button type="button" className="primary-btn" onClick={onOpenMap}>
                Open live map
              </button>
              <div className="quick-stations">
                <span className="eyebrow">Busiest stations · weekday entries</span>
                <div className="quick-grid">
                  {topStations.map(({ stop, entries }) => {
                    const route = network.routes.find((item) => item.id === stop.routeId);
                    return (
                      <button
                        key={stop.id}
                        type="button"
                        className="quick-station"
                        onClick={() => onSelectStop(stop)}
                      >
                        <span className="dot" style={{ background: route?.color }} />
                        <span className="quick-name">{stop.name}</span>
                        <span className="quick-entries">{compactNumber.format(entries)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
        </>
      )}

      {meta && (
        <footer className="data-footer">
          <div className="data-source-item">
            <span className="eyebrow">Ridership data source</span>
            <span>
              {meta.ridership_source} · {formatDateRange(meta.ridership_start, meta.ridership_end)} ·{' '}
              {meta.ridership_days} days
            </span>
          </div>
          <div className="data-source-item">
            <span className="eyebrow">Timetable and GTFS</span>
            <span>
              {meta.gtfs_source} · service calendar{' '}
              {formatDateRange(meta.gtfs_calendar_start, meta.gtfs_calendar_end)}
            </span>
          </div>
        </footer>
      )}
    </main>
  );
}

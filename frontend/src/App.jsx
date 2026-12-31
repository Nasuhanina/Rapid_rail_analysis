import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchJson } from './api';
import Dashboard from './components/Dashboard';
import MapModal from './components/MapModal';
import MonthFilter from './components/MonthFilter';
import { useSimulation } from './useSimulation';

function currentServiceDay() {
  const day = new Date().getDay();
  if (day === 0) return 'Sun';
  if (day === 6) return 'Sat';
  return 'MonFri';
}

function readInitialParams() {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  return {
    tab: ['prediction', 'scenario'].includes(tab) ? tab : 'insights',
    month: params.get('month') || 'all',
    station: params.get('station') || null,
  };
}

export default function App() {
  const [initial] = useState(readInitialParams);
  const [network, setNetwork] = useState(null);
  const [demand, setDemand] = useState(null);
  const [meta, setMeta] = useState(null);
  const [month, setMonth] = useState(initial.month);
  const [monthDemand, setMonthDemand] = useState(null);
  const [error, setError] = useState(null);
  const [retryTick, setRetryTick] = useState(0);
  const [selectedRoutes, setSelectedRoutes] = useState([]);
  const [selectedStop, setSelectedStop] = useState(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(initial.tab);
  const [showTrains, setShowTrains] = useState(true);
  const [showStationCapacity, setShowStationCapacity] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [service, setService] = useState(currentServiceDay);
  const [stepMode, setStepMode] = useState(false);
  const [copied, setCopied] = useState(false);

  const { timeRef, displayTime, setTime, stepForward } = useSimulation({
    playing,
    speed,
    stepMode,
  });

  useEffect(() => {
    let cancelled = false;
    setError(null);
    Promise.all([
      fetchJson('/api/network', 'network data'),
      fetchJson('/api/demand', 'demand data'),
      fetchJson('/api/meta', 'metadata').catch(() => null),
    ])
      .then(([networkData, demandData, metaData]) => {
        if (cancelled) return;
        setNetwork(networkData);
        setDemand(demandData);
        setMeta(metaData);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [retryTick]);

  useEffect(() => {
    if (!network || selectedStop) return;
    const stationId = initial.station;
    if (!stationId) return;
    const stop = network.stops.find((item) => item.id === stationId);
    if (stop) setSelectedStop(stop);
  }, [network, selectedStop, initial]);

  useEffect(() => {
    if (!meta?.months?.length) return;
    if (month !== 'all' && !meta.months.includes(month)) setMonth('all');
  }, [meta, month]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (activeTab !== 'insights') params.set('tab', activeTab);
    else params.delete('tab');
    if (month !== 'all') params.set('month', month);
    else params.delete('month');
    if (selectedStop) params.set('station', selectedStop.id);
    else params.delete('station');
    const query = params.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
    );
  }, [activeTab, month, selectedStop]);

  useEffect(() => {
    if (month === 'all') {
      setMonthDemand(null);
      return undefined;
    }
    let cancelled = false;
    setMonthDemand(null);
    fetchJson(`/api/summary?month=${encodeURIComponent(month)}`, 'month summary')
      .then((data) => {
        if (!cancelled) setMonthDemand(data.demand ?? {});
      })
      .catch(() => {
        if (!cancelled) setMonthDemand({});
      });
    return () => {
      cancelled = true;
    };
  }, [month]);

  const copyLink = useCallback(() => {
    const url = window.location.href;
    const markCopied = () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    };
    const fallbackCopy = () => {
      const input = document.createElement('textarea');
      input.value = url;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      try {
        document.execCommand('copy');
        markCopied();
      } catch {
        /* clipboard unavailable */
      }
      document.body.removeChild(input);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(markCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }, []);

  const activeDemand = month === 'all' ? demand : monthDemand ?? demand;
  const months = useMemo(() => meta?.months ?? [], [meta]);

  const openMap = useCallback(() => setMapOpen(true), []);
  const closeMap = useCallback(() => setMapOpen(false), []);
  const toggleRoute = useCallback((routeId) => {
    setSelectedRoutes((previous) =>
      previous.includes(routeId)
        ? previous.filter((id) => id !== routeId)
        : [...previous, routeId]
    );
  }, []);
  const clearRoutes = useCallback(() => setSelectedRoutes([]), []);
  const showLineOnMap = useCallback((routeId) => {
    setSelectedRoutes([routeId]);
    setMapOpen(true);
  }, []);
  const viewStationDetails = useCallback(() => {
    setMapOpen(false);
    setActiveTab('insights');
  }, []);

  const toggleStepMode = () => {
    const next = !stepMode;
    setStepMode(next);
    if (next) setSpeed(144);
  };

  const timeline = {
    timeRef,
    service,
    playing,
    onTogglePlay: () => setPlaying((value) => !value),
    speed,
    onChangeSpeed: setSpeed,
    onChangeService: setService,
    displayTime,
    onSetTime: setTime,
    stepMode,
    onToggleStepMode: toggleStepMode,
    onStep: stepForward,
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" />
          <div>
            <h1>Rapid Rail Live</h1>
            <p>Klang Valley rail dashboard</p>
          </div>
        </div>
        <div className="topbar-actions">
          {network && demand && activeTab === 'insights' && (
            <MonthFilter value={month} months={months} onChange={setMonth} />
          )}
          {network && demand && (
            <span className={`live-pill ${playing ? 'running' : 'paused'}`}>
              <i />
              {playing ? 'Simulation running' : 'Simulation paused'}
            </span>
          )}
          <button
            type="button"
            className="ghost-btn"
            onClick={copyLink}
            title="Copy a shareable link to this view"
          >
            {copied ? 'Link copied' : 'Copy link'}
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={openMap}
            disabled={!network || !demand}
          >
            <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
              <path
                d="M9 4l6 2 6-2v14l-6 2-6-2-6 2V6l6-2zm0 2.3v11.4l6 2V8.3l-6-2z"
                fill="currentColor"
              />
            </svg>
            Live map
          </button>
        </div>
      </header>

      {error && (
        <div className="page-message error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => setRetryTick((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      )}
      {!error && (!network || !demand) && (
        <div className="dashboard" aria-busy="true">
          <span className="sr-only" role="status">
            Loading rail network…
          </span>
          <div className="summary-strip">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="skeleton skeleton-card" />
            ))}
          </div>
          <div className="skeleton skeleton-panel" />
          <div className="skeleton skeleton-panel" />
        </div>
      )}

      {network && demand && (
        <Dashboard
          network={network}
          demand={activeDemand}
          baselineDemand={demand}
          month={month}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          selectedRoutes={selectedRoutes}
          onToggleRoute={toggleRoute}
          onClearRoutes={clearRoutes}
          selectedStop={selectedStop}
          onSelectStop={setSelectedStop}
          onClearStop={() => setSelectedStop(null)}
          onOpenMap={openMap}
          onShowLine={showLineOnMap}
          timeline={timeline}
          meta={meta}
        />
      )}

      {network && demand && (
        <MapModal
          open={mapOpen}
          onClose={closeMap}
          network={network}
          demand={activeDemand}
          selectedRoutes={selectedRoutes}
          onToggleRoute={toggleRoute}
          onClearRoutes={clearRoutes}
          selectedStop={selectedStop}
          onSelectStop={setSelectedStop}
          onViewStationDetails={viewStationDetails}
          showTrains={showTrains}
          showStationCapacity={showStationCapacity}
          onToggleTrains={() => setShowTrains((value) => !value)}
          onToggleStationCapacity={() =>
            setShowStationCapacity((value) => !value)
          }
          timeline={timeline}
          meta={meta}
        />
      )}
    </div>
  );
}

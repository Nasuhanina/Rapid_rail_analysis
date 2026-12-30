import { useCallback, useEffect, useMemo, useState } from 'react';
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

export default function App() {
  const [network, setNetwork] = useState(null);
  const [demand, setDemand] = useState(null);
  const [meta, setMeta] = useState(null);
  const [month, setMonth] = useState('all');
  const [monthDemand, setMonthDemand] = useState(null);
  const [error, setError] = useState(null);
  const [selectedRoutes, setSelectedRoutes] = useState([]);
  const [selectedStop, setSelectedStop] = useState(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('insights');
  const [showTrains, setShowTrains] = useState(true);
  const [showStationCapacity, setShowStationCapacity] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [service, setService] = useState(currentServiceDay);
  const [stepMode, setStepMode] = useState(false);

  const { timeRef, displayTime, setTime, stepForward } = useSimulation({
    playing,
    speed,
    stepMode,
  });

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/network').then((res) => {
        if (!res.ok) throw new Error('Could not load network data');
        return res.json();
      }),
      fetch('/api/demand').then((res) => {
        if (!res.ok) throw new Error('Could not load demand data');
        return res.json();
      }),
      fetch('/api/meta')
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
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
  }, []);

  useEffect(() => {
    if (month === 'all') {
      setMonthDemand(null);
      return undefined;
    }
    let cancelled = false;
    setMonthDemand(null);
    fetch(`/api/summary?month=${encodeURIComponent(month)}`)
      .then((res) => {
        if (!res.ok) throw new Error('month summary');
        return res.json();
      })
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

      {error && <div className="page-message error">{error}</div>}
      {!error && (!network || !demand) && (
        <div className="page-message">Loading rail network…</div>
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

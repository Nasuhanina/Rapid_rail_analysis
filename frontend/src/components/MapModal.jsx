import { useEffect, useRef } from 'react';
import MapView from './MapView';
import TimelineControls from './TimelineControls';
import { formatDateRange } from '../utils';

export default function MapModal({
  open,
  onClose,
  network,
  demand,
  selectedRoutes,
  onToggleRoute,
  onClearRoutes,
  selectedStop,
  onSelectStop,
  onViewStationDetails,
  showTrains,
  showStationCapacity,
  onToggleTrains,
  onToggleStationCapacity,
  timeline,
  meta,
}) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const previouslyFocused = document.activeElement;
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  const activeRoutes = network.routes.filter((route) =>
    selectedRoutes.includes(route.id)
  );
  const title =
    activeRoutes.length === 0
      ? 'All lines'
      : activeRoutes.length === 1
        ? activeRoutes[0].name
        : `${activeRoutes.length} lines selected`;
  const selectedRoute = selectedStop
    ? network.routes.find((route) => route.id === selectedStop.routeId)
    : null;

  let frequencyLabel = null;
  if (activeRoutes.length === 1) {
    const templates = network.templates.filter(
      (template) =>
        template.routeId === activeRoutes[0].id &&
        template.service === timeline.service
    );
    const primary = templates.find((template) => template.direction === 0) ?? templates[0];
    if (primary && primary.windows.length > 0) {
      const minutes = primary.windows.map(([, , headway]) => Math.round(headway / 60));
      const minHeadway = Math.min(...minutes);
      const maxHeadway = Math.max(...minutes);
      frequencyLabel =
        minHeadway === maxHeadway
          ? `Every ${minHeadway} min`
          : `Every ${minHeadway}–${maxHeadway} min`;
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="map-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="map-modal-title"
        ref={dialogRef}
      >
        <header className="modal-head">
          <div className="modal-title">
            <span
              className={`map-badge-dot ${activeRoutes.length === 1 ? '' : 'all-dot'}`}
              style={
                activeRoutes.length === 1 ? { background: activeRoutes[0].color } : undefined
              }
            />
            <div>
              <span className="eyebrow">Live network map</span>
              <strong id="map-modal-title">{title}</strong>
              {frequencyLabel && <span className="modal-frequency">{frequencyLabel}</span>}
            </div>
          </div>

          <div className="line-chips">
            <button
              type="button"
              className={`line-chip ${selectedRoutes.length === 0 ? 'active' : ''}`}
              onClick={onClearRoutes}
            >
              All
            </button>
            {network.routes.map((route) => (
              <button
                key={route.id}
                type="button"
                title={`${route.name} — click to toggle`}
                className={`line-chip ${selectedRoutes.includes(route.id) ? 'active' : ''}`}
                onClick={() => onToggleRoute(route.id)}
              >
                <i style={{ background: route.color }} />
                {route.shortName}
              </button>
            ))}
          </div>

          <div className="map-toggles">
            <button
              type="button"
              className={`map-toggle ${showTrains ? 'on' : ''}`}
              aria-pressed={showTrains}
              title="Show or hide moving trains"
              onClick={onToggleTrains}
            >
              <span className="toggle-track">
                <span className="toggle-knob" />
              </span>
              Trains
            </button>
            <button
              type="button"
              className={`map-toggle ${showStationCapacity ? 'on' : ''}`}
              aria-pressed={showStationCapacity}
              title="Show or hide station capacity rings"
              onClick={onToggleStationCapacity}
            >
              <span className="toggle-track">
                <span className="toggle-knob" />
              </span>
              Station capacity
            </button>
          </div>

          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Close map"
            ref={closeRef}
          >
            ×
          </button>
        </header>

        <div className="modal-map-wrap">
          <MapView
            network={network}
            demand={demand}
            selectedRoutes={selectedRoutes}
            selectedStop={selectedStop}
            onSelectStop={onSelectStop}
            timeRef={timeline.timeRef}
            service={timeline.service}
            showTrains={showTrains}
            showStationCapacity={showStationCapacity}
          />

          <div className="train-legend">
            <span className="eyebrow">Train occupancy</span>
            <div className="legend-gradient" />
            <div className="legend-scale-labels">
              <span>Empty</span>
              <span>Full</span>
            </div>
            <div className="legend-divider" />
            <span className="eyebrow">Station capacity</span>
            <div className="legend-gradient" />
            <div className="legend-scale-labels">
              <span>Low</span>
              <span>At capacity</span>
            </div>
            <span className="legend-note">
              Rings show est. load at simulation time vs 50k/day capacity scaled by time of day
            </span>
            <span className="legend-note">
              Estimated from ridership
              {meta ? ` ${formatDateRange(meta.ridership_start, meta.ridership_end)}` : ''}
            </span>
          </div>

          {selectedStop && (
            <div className="modal-station-card">
              <div className="modal-station-info">
                <span className="eyebrow">Selected station</span>
                <strong>{selectedStop.name}</strong>
                <span className="muted">
                  {selectedRoute?.name} · {selectedStop.id}
                </span>
              </div>
              <button
                type="button"
                className="ghost-btn"
                onClick={onViewStationDetails ?? onClose}
              >
                View details
              </button>
            </div>
          )}

          <div className="modal-player">
            <TimelineControls {...timeline} compact />
          </div>
        </div>
      </div>
    </div>
  );
}

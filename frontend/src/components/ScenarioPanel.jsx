import { useMemo, useState } from 'react';
import {
  computeScenario,
  SERVICE_LABELS,
  routeEntries,
  routePeakHeadwayMin,
  routeStops,
} from '../scenario';
import { capacityColor, formatMonth } from '../utils';
import DemandSurgePanel from './DemandSurgePanel';
import ScenarioStationMeter from './ScenarioStationMeter';

const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

const HEADWAY_PRESETS = [5, 10, 15, 20];

function pct(value) {
  return `${Math.round(value * 100)}%`;
}

function num(value) {
  return Math.round(value).toLocaleString('en-US');
}

function headwayLabel(value) {
  return `${Number.isInteger(value) ? value : value.toFixed(1)} min`;
}

function formatFrequency(minutes) {
  if (minutes == null) return '–';
  const rounded = Math.round(minutes * 10) / 10;
  return `every ${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} min`;
}

export default function ScenarioPanel({
  network,
  demand,
  baselineDemand,
  service,
  onChangeService,
  month,
}) {
  const defaultRouteId = useMemo(() => {
    const dayType = service === 'MonFri' ? 'weekday' : 'weekend';
    let bestId = network.routes[0]?.id ?? null;
    let bestEntries = -1;
    for (const route of network.routes) {
      const stopIds = routeStops(network, route.id).map((stop) => stop.id);
      const entries = routeEntries(baselineDemand ?? demand, stopIds, dayType);
      if (entries > bestEntries) {
        bestEntries = entries;
        bestId = route.id;
      }
    }
    return bestId;
  }, [network, demand, baselineDemand, service]);

  const [mode, setMode] = useState('headway');
  const [routeId, setRouteId] = useState(null);
  const [newHeadwayMin, setNewHeadwayMin] = useState(10);
  const activeRouteId = routeId ?? defaultRouteId;

  const baselinePeakHeadway = useMemo(
    () => routePeakHeadwayMin(network, activeRouteId, service),
    [network, activeRouteId, service]
  );
  const minHeadway = baselinePeakHeadway
    ? Math.max(2, Math.ceil(baselinePeakHeadway))
    : 2;
  const effectiveHeadway = Math.max(newHeadwayMin, minHeadway);

  const scenario = useMemo(
    () =>
      computeScenario({
        network,
        demand,
        baselineDemand,
        routeId: activeRouteId,
        newHeadwayMin: effectiveHeadway,
        service,
      }),
    [network, demand, baselineDemand, activeRouteId, effectiveHeadway, service]
  );

  const selectedRoute = network.routes.find((route) => route.id === activeRouteId);

  const metricCards = scenario
    ? [
        {
          label: 'Peak train load',
          value: pct(scenario.occupancyAfter),
          sub: `before ${pct(scenario.occupancyBefore)}`,
          tone:
            scenario.occupancyAfter > 1
              ? 'danger'
              : scenario.occupancyAfter > 0.85
                ? 'warn'
                : 'ok',
        },
        {
          label: 'Trains per hour · peak',
          value: `${scenario.trainsPerHourAfter.toFixed(1)}`,
          sub: `before ${scenario.trainsPerHourBefore.toFixed(1)}`,
        },
        {
          label: 'Peak capacity per hour',
          value: compactNumber.format(scenario.capPerHourAfter),
          sub: `before ${compactNumber.format(scenario.capPerHourBefore)}`,
        },
        {
          label: 'Left behind · peak hour',
          value: num(scenario.leftBehindPerHour),
          sub:
            scenario.leftBehindPerHour > 0
              ? 'unable to board'
              : 'all demand can board',
          tone: scenario.leftBehindPerHour > 0 ? 'danger' : 'ok',
        },
        {
          label: 'Average peak wait',
          value: `${scenario.waitAfterMin.toFixed(1)} min`,
          sub: `before ${scenario.waitBeforeMin.toFixed(1)} min`,
        },
        {
          label: 'Frequency needed · peak',
          value: formatFrequency(scenario.headwayNeededMin),
          sub:
            scenario.extraTrainsNeeded > 0
              ? `${scenario.trainsNeeded} trains/hr · add ${scenario.extraTrainsNeeded} extra train${
                  scenario.extraTrainsNeeded === 1 ? '' : 's'
                }/hr vs scenario ${formatFrequency(
                  scenario.effectiveHeadwayMin
                )} (${scenario.trainsPerHourAfter.toFixed(1)}/hr)`
              : `${scenario.trainsNeeded} trains/hr · scenario ${formatFrequency(
                  scenario.effectiveHeadwayMin
                )} (${scenario.trainsPerHourAfter.toFixed(1)}/hr) is enough`,
          tone: scenario.extraTrainsNeeded > 0 ? 'warn' : 'ok',
        },
        {
          label: 'Scheduled trips per day',
          value: num(scenario.tripsAfter),
          sub: `before ${num(scenario.tripsBefore)} · both directions`,
        },
      ]
    : [];

  const criticalCount = scenario?.stations.filter((s) => s.status === 'critical').length ?? 0;

  return (
    <section className="panel scenario-panel">
      <div className="scenario-head">
        <div>
          <span className="eyebrow">What-if scenario</span>
          <h2>
            {mode === 'demand'
              ? 'Demand surge at a specific location'
              : 'Line breakdown & frequency stretch'}
          </h2>
          <p className="scenario-sub">
            {mode === 'demand'
              ? 'Estimate what happens when ridership increases sharply at one station while the timetable stays unchanged.'
              : 'Estimate what happens when one line is disrupted and trains run at a longer headway.'}
            {mode === 'demand'
              ? month !== 'all'
                ? ` Ridership from ${formatMonth(month)}.`
                : ''
              : `${selectedRoute ? ` Affected stations: ${routeStops(network, selectedRoute.id).length} on ${selectedRoute.name}.` : ''}${
                  month !== 'all' ? ` Ridership from ${formatMonth(month)}.` : ''
                }`}
          </p>
        </div>
      </div>

      <div className="scenario-modes" role="tablist" aria-label="Scenario type">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'headway'}
          className={mode === 'headway' ? 'active' : ''}
          onClick={() => setMode('headway')}
        >
          Line breakdown &amp; headway stretch
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'demand'}
          className={mode === 'demand' ? 'active' : ''}
          onClick={() => setMode('demand')}
        >
          Demand surge at a location
        </button>
      </div>

      {mode === 'demand' ? (
        <DemandSurgePanel
          network={network}
          demand={demand}
          baselineDemand={baselineDemand}
          service={service}
          onChangeService={onChangeService}
          month={month}
        />
      ) : (
        <>
      <div className="scenario-controls">
        <label className="scenario-field">
          <span className="eyebrow">Line to break down</span>
          <select
            value={activeRouteId ?? ''}
            onChange={(event) => setRouteId(event.target.value)}
          >
            {network.routes.map((route) => (
              <option key={route.id} value={route.id}>
                {route.name} ({route.category})
              </option>
            ))}
          </select>
        </label>

        <div className="scenario-field">
          <span className="eyebrow">Stretched headway</span>
          <div className="scenario-headway-row">
            <input
              type="range"
              min={minHeadway}
              max="30"
              step="1"
              value={effectiveHeadway}
              onChange={(event) => setNewHeadwayMin(Number(event.target.value))}
              aria-label="Stretched headway in minutes"
            />
            <strong className="scenario-headway-value">
              {headwayLabel(effectiveHeadway)}
            </strong>
          </div>
          <div className="scenario-presets" role="group" aria-label="Headway presets">
            {HEADWAY_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={effectiveHeadway === preset ? 'active' : ''}
                aria-pressed={effectiveHeadway === preset}
                disabled={preset < minHeadway}
                title={
                  preset < minHeadway
                    ? `Baseline peak headway is ${headwayLabel(minHeadway)}; cannot be shorter in a stretch scenario`
                    : undefined
                }
                onClick={() => setNewHeadwayMin(preset)}
              >
                {preset} min
              </button>
            ))}
          </div>
          <span className="scenario-hint">
            Trains every {headwayLabel(effectiveHeadway)}; baseline peak is{' '}
            {headwayLabel(minHeadway)}. Longer headway only — service is not increased.
          </span>
        </div>

        <div className="scenario-field">
          <span className="eyebrow">Service day</span>
          <div className="service-switch" role="group" aria-label="Scenario service day">
            {[
              { value: 'MonFri', label: 'Weekday' },
              { value: 'Sat', label: 'Saturday' },
              { value: 'Sun', label: 'Sunday' },
            ].map((option) => (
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
      </div>

      {!scenario ? (
        <p className="forecast-empty">
          No timetable data for this line on{' '}
          {SERVICE_LABELS[service] ?? service} service.
        </p>
      ) : (
        <>
          <div className="scenario-baseline-note">
            <span className="eyebrow">Baseline</span>
            <span>
              {selectedRoute?.name} · {SERVICE_LABELS[service] ?? service} peak headway{' '}
              <strong>{headwayLabel(scenario.baselineHeadwayMin)}</strong> · capacity{' '}
              <strong>{scenario.capacity} pax/train</strong> · {scenario.dayType} ridership{' '}
              <strong>{compactNumber.format(scenario.dailyEntries)}</strong>
            </span>
          </div>

          <div className="scenario-metrics">
            {metricCards.map((card) => (
              <article
                key={card.label}
                className={`scenario-metric ${card.tone ? `tone-${card.tone}` : ''}`}
              >
                <span className="eyebrow">{card.label}</span>
                <strong>{card.value}</strong>
                <span className="scenario-metric-sub">{card.sub}</span>
              </article>
            ))}
          </div>

          <div className="scenario-grid">
            <div className="scenario-section">
              <div className="scenario-section-head">
                <span className="eyebrow">Train capacity impact</span>
                <span className="muted">
                  {selectedRoute?.shortName} · {scenario.capacity} pax/train
                </span>
              </div>
              <div className="scenario-compare">
                <div className="scenario-compare-row">
                  <span className="scenario-compare-label">Before</span>
                  <span className="capacity-bar large">
                    <span
                      className="capacity-fill"
                      style={{
                        width: `${Math.max(2, Math.min(100, scenario.occupancyBefore * 100))}%`,
                        background: capacityColor(scenario.occupancyBefore),
                      }}
                    />
                  </span>
                  <span className="scenario-compare-value">
                    {pct(scenario.occupancyBefore)}
                  </span>
                </div>
                <div className="scenario-compare-row">
                  <span className="scenario-compare-label">After</span>
                  <span className="capacity-bar large">
                    <span
                      className="capacity-fill"
                      style={{
                        width: `${Math.max(
                          2,
                          Math.min(100, scenario.occupancyAfter * 100)
                        )}%`,
                        background: capacityColor(Math.min(1, scenario.occupancyAfter)),
                      }}
                    />
                  </span>
                  <span className="scenario-compare-value">
                    {pct(scenario.occupancyAfter)}
                  </span>
                </div>
              </div>
              <ul className="scenario-facts">
                <li>
                  Peak demand ~<strong>{num(scenario.demandPerPeakHour)}</strong> passengers/hour
                  vs scenario capacity{' '}
                  <strong>{num(scenario.capPerHourAfter)}</strong>/hour
                </li>
                <li>
                  Daily scheduled capacity{' '}
                  <strong>{compactNumber.format(scenario.dailyCapBefore)}</strong> →{' '}
                  <strong>{compactNumber.format(scenario.dailyCapAfter)}</strong> passengers/day
                </li>
                <li>
                  To carry peak demand at {scenario.capacity} pax/train:{' '}
                  <strong>
                    {scenario.trainsNeeded} trains/hour per direction
                  </strong>{' '}
                  {scenario.extraTrainsNeeded > 0
                    ? `(add ${scenario.extraTrainsNeeded} extra train${
                        scenario.extraTrainsNeeded === 1 ? '' : 's'
                      }/hour vs the scenario's ${scenario.trainsPerHourAfter.toFixed(
                        1
                      )}/hr — run ${formatFrequency(scenario.headwayNeededMin)})`
                    : `(scenario schedule of ${scenario.trainsPerHourAfter.toFixed(
                        1
                      )}/hr is enough)`}
                  ; for 90% comfort:{' '}
                  <strong>
                    {scenario.trainsNeededComfort} trains/hour per direction
                  </strong>{' '}
                  {scenario.extraTrainsNeededComfort > 0
                    ? `(add ${scenario.extraTrainsNeededComfort} extra train${
                        scenario.extraTrainsNeededComfort === 1 ? '' : 's'
                      }/hour — run ${formatFrequency(scenario.headwayNeededComfortMin)})`
                    : `(scenario ${formatFrequency(
                        scenario.effectiveHeadwayMin
                      )} is enough)`}
                </li>
                <li>
                  {scenario.occupancyAfter > 1
                    ? `Peak trains would run ${pct(scenario.occupancyAfter - 1)} over capacity`
                    : 'Peak trains remain within capacity'}
                </li>
              </ul>
            </div>

            <div className="scenario-section">
              <div className="scenario-section-head">
                <span className="eyebrow">Station capacity impact</span>
                <span className="muted">
                  {scenario.dayType} · {criticalCount} over capacity
                </span>
              </div>
              {scenario.stations.length === 0 ? (
                <p className="scenario-note">
                  No station ridership data for this line, so station impact cannot be
                  estimated.
                </p>
              ) : (
                <div className="scenario-station-list">
                  {scenario.stations.slice(0, 8).map((station) => (
                    <ScenarioStationMeter
                      key={station.id}
                      station={{
                        ...station,
                        color: selectedRoute?.color ?? '#64748b',
                      }}
                    />
                  ))}
                </div>
              )}
              {scenario.stations.length > 8 && (
                <p className="scenario-note">
                  Showing the 8 most affected of {scenario.stations.length} stations with
                  ridership data. Station load scales with the headway ratio as waiting
                  passengers accumulate.
                </p>
              )}
            </div>
          </div>

          <p className="scenario-footnote">
            Assumptions: demand is unchanged and moves only on the affected line; train load
            scales inversely with headway from the GTFS-derived baseline; station crowding is
            estimated from daily entries + exits scaled by the headway ratio against a 50k
            daily reference; no modal shift, weather or events are modeled.
          </p>
        </>
      )}
        </>
      )}
    </section>
  );
}

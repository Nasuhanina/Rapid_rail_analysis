import { useMemo, useState } from 'react';
import {
  computeLocationSurge,
  listStations,
  routeServiceHours,
  SERVICE_LABELS,
} from '../scenario';
import { capacityColor, formatMonth } from '../utils';
import ScenarioStationMeter from './ScenarioStationMeter';
import StationSelect from './StationSelect';

const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const INCREASE_PRESETS = [25, 50, 100, 200, 500];
const CROWD_PRESETS = [5000, 10000, 25000, 50000, 100000];
const ALL_HOURS = Array.from({ length: 24 }, (_, index) => index);

const SURGE_TYPES = [
  {
    value: 'entries',
    label: 'Leaving',
    hint: 'Post-event outbound: extra passengers board trains at this station (entries surge).',
  },
  {
    value: 'exits',
    label: 'Arriving',
    hint: 'Event arrival: extra passengers alight at this station (exits surge).',
  },
  {
    value: 'both',
    label: 'Both',
    hint: 'Extra entries and exits both rise in the surge hour.',
  },
];

function pct(value) {
  return `${Math.round(value * 100)}%`;
}

function num(value) {
  return Math.round(value).toLocaleString('en-US');
}

function hourRange(hour) {
  return `${String(hour).padStart(2, '0')}:00–${String(hour + 1).padStart(2, '0')}:00`;
}

function hourStart(hour) {
  return `${String(hour).padStart(2, '0')}:00`;
}

function formatFrequency(minutes) {
  if (minutes == null) return '–';
  const rounded = Math.round(minutes * 10) / 10;
  return `every ${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} min`;
}



function isPeakHour(hour) {
  return (hour >= 6 && hour < 9) || (hour >= 16 && hour < 19);
}

export default function DemandSurgePanel({
  network,
  demand,
  baselineDemand,
  service,
  onChangeService,
  month,
}) {
  const stations = useMemo(
    () => listStations(network, baselineDemand ?? demand, service),
    [network, demand, baselineDemand, service]
  );
  const [stopId, setStopId] = useState(null);
  const [surgeType, setSurgeType] = useState('entries');
  const [amountMode, setAmountMode] = useState('percent');
  const [increasePct, setIncreasePct] = useState(50);
  const [crowdSize, setCrowdSize] = useState(20000);
  const [hour, setHour] = useState(null);

  const activeStopId =
    stopId && stations.some((station) => station.id === stopId)
      ? stopId
      : stations[0]?.id ?? null;
  const stationMeta = stations.find((station) => station.id === activeStopId);

  const availableHours = useMemo(
    () => (stationMeta ? routeServiceHours(network, stationMeta.routeId, service) : []),
    [network, stationMeta, service]
  );
  const effectiveHour = hour != null && hour >= 0 && hour <= 23 ? hour : 17;

  const scenario = useMemo(
    () =>
      computeLocationSurge({
        network,
        demand,
        baselineDemand,
        stopId: activeStopId,
        increasePct,
        extraRiders: amountMode === 'riders' ? crowdSize : null,
        surgeType,
        service,
        hour: effectiveHour,
      }),
    [
      network,
      demand,
      baselineDemand,
      activeStopId,
      increasePct,
      crowdSize,
      amountMode,
      surgeType,
      service,
      effectiveHour,
    ]
  );

  const selectedRoute = scenario?.route;
  const surgeHour = scenario?.hour ?? effectiveHour;
  const surgeLabel = hourStart(surgeHour);
  const surgeRange = hourRange(surgeHour);
  const surgeTypeInfo =
    SURGE_TYPES.find((item) => item.value === surgeType) ?? SURGE_TYPES[0];

  const metricCards = scenario
    ? [
        {
          label: `Train load · ${surgeLabel}`,
          value: pct(scenario.occupancyAfter),
          sub: `before ${pct(scenario.occupancyBefore)} on ${selectedRoute?.shortName ?? ''}`,
          tone:
            scenario.occupancyAfter > 1
              ? 'danger'
              : scenario.occupancyAfter > 0.85
                ? 'warn'
                : 'ok',
        },
        surgeType === 'exits'
          ? {
              label: `Station exits · ${surgeLabel}`,
              value: num(scenario.station.hourlyExitsAfter),
              sub: `before ${num(scenario.station.exits)} · +${num(
                scenario.extraExits
              )} in this hour`,
            }
          : {
              label: `Station entries · ${surgeLabel}`,
              value: num(scenario.station.hourlyEntriesAfter),
              sub: `before ${num(scenario.station.entries)} · +${num(
                scenario.extraEntries
              )} in this hour`,
            },
        {
          label: `Extra demand · ${surgeLabel} (per direction)`,
          value: `+${num(scenario.extraPerDirection)}`,
          sub: `~${num(scenario.hourlyDemandBefore)} → ${num(
            scenario.hourlyDemandAfter
          )}/hour · +${num(scenario.extraTravelers)} riders total`,
        },
        {
          label: `Left behind · ${surgeLabel} (per direction)`,
          value: num(scenario.leftBehindPerHour),
          sub:
            scenario.leftBehindPerHour > 0
              ? 'unable to board · trains full'
              : `${num(scenario.spareCapacityPerHour)} spare seats/hour`,
          tone: scenario.leftBehindPerHour > 0 ? 'danger' : 'ok',
        },
        {
          label: `Frequency needed · ${surgeLabel} (per direction)`,
          value: formatFrequency(scenario.headwayNeededMin),
          sub:
            scenario.extraTrainsNeeded > 0
              ? `${scenario.trainsNeeded} trains/hr · add ${scenario.extraTrainsNeeded} extra train${
                  scenario.extraTrainsNeeded === 1 ? '' : 's'
                }/hr vs current ${formatFrequency(
                  scenario.baselineHeadwayMin
                )} (${scenario.trainsPerHour.toFixed(1)}/hr)`
              : `${scenario.trainsNeeded} trains/hr · current ${formatFrequency(
                  scenario.baselineHeadwayMin
                )} (${scenario.trainsPerHour.toFixed(1)}/hr) is enough`,
          tone: scenario.extraTrainsNeeded > 0 ? 'warn' : 'ok',
        },
        {
          label: `Station load · ${surgeLabel}`,
          value: pct(scenario.station.utilAfter),
          sub: `before ${pct(scenario.station.utilBefore)} · this hour`,
          tone:
            scenario.station.status === 'critical'
              ? 'danger'
              : scenario.station.status === 'warn'
                ? 'warn'
                : 'ok',
        },
        {
          label: 'Daily line ridership',
          value: compactNumber.format(scenario.lineEntriesAfter),
          sub: `before ${compactNumber.format(scenario.lineEntries)}`,
        },
      ]
    : [];

  const surgeAmountLabel =
    amountMode === 'riders' ? `${num(crowdSize)} riders` : `+${increasePct}%`;

  return (
    <div>
      <div className="scenario-controls has-hour">
        <div className="scenario-field">
          <span className="eyebrow">Location with more demand</span>
          <StationSelect stations={stations} value={activeStopId} onChange={setStopId} />
        </div>

        <div className="scenario-field">
          <span className="eyebrow">Surge hour (one hour only)</span>
          <select
            value={effectiveHour}
            onChange={(event) => setHour(Number(event.target.value))}
          >
            {ALL_HOURS.map((option) => {
              const scheduled = availableHours.includes(option);
              return (
                <option key={option} value={option}>
                  {hourRange(option)} ·{' '}
                  {scheduled
                    ? isPeakHour(option)
                      ? 'peak'
                      : 'off-peak'
                    : 'no scheduled service'}
                </option>
              );
            })}
          </select>
          <span className="scenario-hint">
            {surgeType === 'entries'
              ? 'Post-event egress: riders board trains at this station.'
              : surgeType === 'exits'
                ? 'Event ingress: riders alight at this station.'
                : 'Entries and exits both surge in this hour.'}
          </span>
        </div>

        <div className="scenario-field">
          <span className="eyebrow">Surge direction</span>
          <div className="service-switch" role="group" aria-label="Surge direction">
            {SURGE_TYPES.map((option) => (
              <button
                key={option.value}
                type="button"
                title={option.hint}
                className={surgeType === option.value ? 'active' : ''}
                aria-pressed={surgeType === option.value}
                onClick={() => setSurgeType(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <span className="scenario-hint">{surgeTypeInfo.hint}</span>
        </div>

        <div className="scenario-field">
          <span className="eyebrow">Surge size</span>
          <div className="service-switch" role="group" aria-label="Surge size mode">
            <button
              type="button"
              className={amountMode === 'percent' ? 'active' : ''}
              aria-pressed={amountMode === 'percent'}
              onClick={() => setAmountMode('percent')}
            >
              % increase
            </button>
            <button
              type="button"
              className={amountMode === 'riders' ? 'active' : ''}
              aria-pressed={amountMode === 'riders'}
              onClick={() => setAmountMode('riders')}
            >
              Event crowd
            </button>
          </div>
          {amountMode === 'percent' ? (
            <>
              <div className="scenario-headway-row">
                <input
                  type="range"
                  min="10"
                  max="500"
                  step="10"
                  value={increasePct}
                  onChange={(event) => setIncreasePct(Number(event.target.value))}
                  aria-label="Demand increase percentage during the surge hour"
                />
                <strong className="scenario-headway-value">+{increasePct}%</strong>
              </div>
              <div className="scenario-presets" role="group" aria-label="Demand increase presets">
                {INCREASE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={increasePct === preset ? 'active' : ''}
                    aria-pressed={increasePct === preset}
                    onClick={() => setIncreasePct(preset)}
                  >
                    +{preset}%
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="scenario-headway-row">
                <input
                  type="range"
                  min="1000"
                  max="100000"
                  step="1000"
                  value={crowdSize}
                  onChange={(event) => setCrowdSize(Number(event.target.value))}
                  aria-label="Event crowd size in riders per hour"
                />
                <strong className="scenario-headway-value">{num(crowdSize)}</strong>
              </div>
              <div className="scenario-presets" role="group" aria-label="Event crowd presets">
                {CROWD_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={crowdSize === preset ? 'active' : ''}
                    aria-pressed={crowdSize === preset}
                    onClick={() => setCrowdSize(preset)}
                  >
                    {compactNumber.format(preset)}
                  </button>
                ))}
              </div>
            </>
          )}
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
          No ridership or timetable data for this station at this hour on{' '}
          {SERVICE_LABELS[service] ?? service} service.
        </p>
      ) : (
        <>
          <div className="scenario-baseline-note">
            <span className="eyebrow">Baseline</span>
            <span>
              {scenario.stop.name.trim()} · {selectedRoute?.name} ·{' '}
              {SERVICE_LABELS[service] ?? service} · surge hour{' '}
              <strong>{surgeRange}</strong> · {surgeTypeInfo.label.toLowerCase()} ·{' '}
              <strong>{surgeAmountLabel}</strong> · headway at this hour{' '}
              <strong>
                {Number.isInteger(scenario.baselineHeadwayMin)
                  ? scenario.baselineHeadwayMin
                  : scenario.baselineHeadwayMin.toFixed(1)}{' '}
                min
              </strong>{' '}
              · capacity <strong>{scenario.capacity} pax/train</strong> · line ridership{' '}
              <strong>{compactNumber.format(scenario.lineEntries)}</strong>
              {' · '}station entries before surge{' '}
              <strong>{num(scenario.station.dailyEntries)}/day</strong>
              {scenario.station.dailyExits != null
                ? ` · exits ${num(scenario.station.dailyExits)}/day`
                : ''}
              {' · '}in {surgeLabel} before surge{' '}
              <strong>
                {num(scenario.station.entries)} entries / {num(scenario.station.exits)}{' '}
                exits
              </strong>
              {month !== 'all' ? ` (${formatMonth(month)})` : ''}
            </span>
          </div>

          {!scenario.hasScheduledService && (
            <p className="scenario-note">
              No scheduled GTFS service in {surgeRange}: results assume late-night service
              at the line's last regular headway (
              {Number.isInteger(scenario.baselineHeadwayMin)
                ? scenario.baselineHeadwayMin
                : scenario.baselineHeadwayMin.toFixed(1)}{' '}
              min). Use this to size extra late-night trains or replacement buses.
            </p>
          )}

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
                <span className="eyebrow">Train capacity impact · {surgeRange}</span>
                <span className="muted">
                  {selectedRoute?.shortName} · {scenario.capacity} pax/train ·{' '}
                  {scenario.trainsPerHour.toFixed(1)} trains/hour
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
                  At {surgeRange} the line runs every{' '}
                  <strong>
                    {Number.isInteger(scenario.baselineHeadwayMin)
                      ? scenario.baselineHeadwayMin
                      : scenario.baselineHeadwayMin.toFixed(1)}{' '}
                    min
                  </strong>{' '}
                  (<strong>{scenario.trainsPerHour.toFixed(1)} trains/hour</strong> per
                  direction, <strong>{num(scenario.capPerHour)}</strong> seats/hour)
                  {scenario.hasScheduledService
                    ? ''
                    : ' — assumed late-night service, no scheduled trains'}
                </li>
                <li>
                  Demand per direction in this hour{' '}
                  <strong>{num(scenario.hourlyDemandBefore)}</strong> →{' '}
                  <strong>{num(scenario.hourlyDemandAfter)}</strong> vs capacity{' '}
                  <strong>{num(scenario.capPerHour)}</strong>/hour
                </li>
                <li>
                  {surgeType === 'entries'
                    ? `Surge adds ${num(scenario.extraEntries)} boardings in ${surgeLabel} (half assumed each direction → ${num(
                        scenario.extraPerDirection
                      )}/hour per direction)`
                    : surgeType === 'exits'
                      ? `Surge adds ${num(scenario.extraExits)} alightings in ${surgeLabel} (arriving on trains from both directions → ${num(
                          scenario.extraPerDirection
                        )}/hour per direction)`
                      : `Surge adds ${num(scenario.extraEntries)} entries and ${num(
                          scenario.extraExits
                        )} exits in ${surgeLabel} (${num(
                          scenario.extraPerDirection
                        )} extra riders/hour per direction)`}
                </li>
                <li>
                  To carry everyone in {surgeLabel} at {scenario.capacity} pax/train:{' '}
                  <strong>
                    {scenario.trainsNeeded} trains/hour per direction
                  </strong>{' '}
                  {scenario.extraTrainsNeeded > 0
                    ? `(add ${scenario.extraTrainsNeeded} extra train${
                        scenario.extraTrainsNeeded === 1 ? '' : 's'
                      }/hour beyond the current ${scenario.trainsPerHour.toFixed(
                        1
                      )}/hr — run ${formatFrequency(scenario.headwayNeededMin)})`
                    : `(current schedule of ${scenario.trainsPerHour.toFixed(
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
                    : `(current ${formatFrequency(
                        scenario.baselineHeadwayMin
                      )} is enough)`}
                </li>
                <li>
                  Daily line ridership{' '}
                  <strong>{compactNumber.format(scenario.lineEntries)}</strong> →{' '}
                  <strong>{compactNumber.format(scenario.lineEntriesAfter)}</strong> vs
                  scheduled capacity{' '}
                  <strong>{compactNumber.format(scenario.dailyCapacity)}</strong>/day
                </li>
                <li>
                  {scenario.occupancyAfter > 1
                    ? `Trains would run ${pct(
                        scenario.occupancyAfter - 1
                      )} over capacity in ${surgeLabel}`
                    : `Trains remain within capacity with ~${num(
                        scenario.spareCapacityPerHour
                      )} spare seats/hour`}
                </li>
                <li>
                  {scenario.leftBehindThresholdRiders != null
                    ? scenario.leftBehindThresholdRiders <= 0
                      ? 'Baseline demand already fills train capacity in this hour'
                      : scenario.leftBehindPerHour > 0
                        ? `Demand has crossed the point where trains can carry everyone in ${surgeLabel}`
                        : scenario.surgeMode === 'riders'
                          ? `Left-behind passengers begin at about ${num(
                              scenario.leftBehindThresholdRiders
                            )} extra riders in ${surgeLabel}`
                          : scenario.leftBehindThresholdPct != null
                            ? `Left-behind passengers begin at about +${Math.ceil(
                                scenario.leftBehindThresholdPct
                              )}% increase in this hour`
                            : 'Left-behind threshold cannot be estimated'
                    : 'Surge-hour concentration cannot be estimated for this station'}
                </li>
              </ul>
            </div>

            <div className="scenario-section">
              <div className="scenario-section-head">
                <span className="eyebrow">Station capacity impact · {surgeRange}</span>
                <span className="muted">
                  {scenario.dayType} · {scenario.stop.name.trim()}
                </span>
              </div>
              <ScenarioStationMeter
                suffix="/hour"
                station={{
                  ...scenario.station,
                  name: stationMeta?.name ?? scenario.station.name,
                  color: selectedRoute?.color ?? '#64748b',
                }}
              />
              <ul className="scenario-facts">
                <li>
                  Surge-hour entries{' '}
                  <strong>{num(scenario.station.entries)}</strong> →{' '}
                  <strong>{num(scenario.station.hourlyEntriesAfter)}</strong>
                  {scenario.extraEntries > 0 ? ` (+${num(scenario.extraEntries)})` : ''} ·
                  exits <strong>{num(scenario.station.exits)}</strong> →{' '}
                  <strong>{num(scenario.station.hourlyExitsAfter)}</strong>
                  {scenario.extraExits > 0 ? ` (+${num(scenario.extraExits)})` : ''}
                </li>
                <li>
                  Surge-hour station volume (entries + exits){' '}
                  <strong>{num(scenario.station.total)}</strong> →{' '}
                  <strong>{num(scenario.station.hourlyVolumeAfter)}</strong> vs hourly
                  reference capacity{' '}
                  <strong>{num(scenario.station.hourCapacityRef)}</strong>
                </li>
                <li>
                  Full-day station entries{' '}
                  <strong>{num(scenario.station.dailyEntries)}</strong> →{' '}
                  <strong>
                    {num(scenario.station.dailyEntries + scenario.extraEntries)}
                  </strong>{' '}
                  · exits <strong>{num(scenario.station.dailyExits)}</strong> →{' '}
                  <strong>
                    {num(scenario.station.dailyExits + scenario.extraExits)}
                  </strong>{' '}
                  · volume <strong>{num(scenario.station.dailyTotal)}</strong> →{' '}
                  <strong>{num(scenario.station.dailyAfter)}</strong>/day
                </li>
                <li>
                  {scenario.station.alternatives.length > 0
                    ? `Interchange alternative: ${scenario.station.alternatives
                        .map((route) => route.name)
                        .join(', ')}`
                    : 'No parallel rail line at this station'}
                </li>
                <li>
                  Other stations on this line and other hours are not affected in this
                  scenario (demand is added only at the selected location and hour)
                </li>
              </ul>
            </div>
          </div>

          <p className="scenario-footnote">
            Event example: for New Year's Eve at Bukit Bintang, pick{' '}
            <strong>Leaving</strong>, hour <strong>00:00–01:00</strong> and{' '}
            <strong>Event crowd</strong> to model riders boarding trains after the
            countdown; use <strong>Arriving</strong> during the evening to model crowds
            alighting at the station. Assumptions: the surge happens only in {surgeRange};
            extra riders are added at {scenario.stop.name.trim()} in the chosen direction;
            baseline hourly shares use time-of-day demand weights (peak 06:00–09:00 and
            16:00–19:00); half of extra riders are assumed to travel each direction; train
            frequency, capacity and timetable are unchanged (out-of-service hours assume
            the last regular headway); station load compares hourly entries + exits against
            the 50k daily reference scaled to that hour's share; no mode shift, weather or
            events are otherwise modeled.
          </p>
        </>
      )}
    </div>
  );
}

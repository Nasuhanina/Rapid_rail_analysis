import { hourDemandWeight } from './simulation';
import { STATION_CAPACITY } from './utils';

export const SERVICE_LABELS = { MonFri: 'Weekday', Sat: 'Saturday', Sun: 'Sunday' };

function normalizeName(name) {
  return String(name).trim().toLowerCase().replace(/\s+/g, ' ');
}

export function routeStops(network, routeId) {
  return network.stops.filter((stop) => stop.routeId === routeId);
}

export function routeEntries(demand, stopIds, dayType) {
  let total = 0;
  for (const stopId of stopIds) {
    total += demand?.[stopId]?.[dayType]?.boardings ?? 0;
  }
  return total;
}

export function listStations(network, demand, service) {
  const dayType = service === 'MonFri' ? 'weekday' : 'weekend';
  const routeById = Object.fromEntries(network.routes.map((route) => [route.id, route]));
  return network.stops
    .map((stop) => {
      const stats = demand?.[stop.id]?.[dayType];
      const entries = stats?.boardings;
      const exits = stats?.alightings;
      const total =
        entries != null || exits != null
          ? (entries ?? 0) + (exits ?? (entries ?? 0))
          : null;
      const route = routeById[stop.routeId];
      return {
        id: stop.id,
        name: stop.name.trim(),
        routeId: stop.routeId,
        routeName: route?.name ?? stop.routeId,
        color: route?.color ?? '#64748b',
        entries,
        exits,
        total,
      };
    })
    .filter((station) => station.total != null && station.total > 0)
    .sort((a, b) => b.total - a.total);
}

export function stationAlternatives(network, stop) {
  const key = normalizeName(stop.name);
  return network.routes.filter((route) =>
    route.id !== stop.routeId &&
    network.stops.some(
      (item) => item.routeId === route.id && normalizeName(item.name) === key
    )
  );
}

export function routeServiceHours(network, routeId, service) {
  const templates = network.templates.filter(
    (template) => template.routeId === routeId && template.service === service
  );
  const hours = [];
  for (let hour = 0; hour < 24; hour += 1) {
    const marker = hour * 3600;
    if (
      templates.some((template) =>
        template.windows.some(([start, end]) => marker >= start && marker < end)
      )
    ) {
      hours.push(hour);
    }
  }
  return hours;
}

export function defaultSurgeHour(serviceHours) {
  if (!serviceHours || serviceHours.length === 0) return 17;
  if (serviceHours.includes(17)) return 17;
  let bestHour = serviceHours[0];
  let bestWeight = -1;
  for (const hour of serviceHours) {
    const weight = hourDemandWeight(hour);
    if (weight > bestWeight) {
      bestWeight = weight;
      bestHour = hour;
    }
  }
  return bestHour;
}

export function computeLocationSurge({
  network,
  demand,
  baselineDemand,
  stopId,
  increasePct,
  extraRiders = null,
  surgeType = 'both',
  service,
  hour,
}) {
  const stop = network.stops.find((item) => item.id === stopId);
  if (!stop) return null;
  const route = network.routes.find((item) => item.id === stop.routeId);
  const templates = network.templates.filter(
    (template) => template.routeId === stop.routeId && template.service === service
  );
  if (!route || templates.length === 0) return null;

  const dayType = service === 'MonFri' ? 'weekday' : 'weekend';
  const stats = demand?.[stop.id]?.[dayType];
  const dailyEntries = stats?.boardings ?? 0;
  const dailyExits = stats?.alightings ?? dailyEntries;

  const serviceHours = routeServiceHours(network, stop.routeId, service);
  if (serviceHours.length === 0) return null;
  const effectiveHour =
    Number.isInteger(hour) && hour >= 0 && hour <= 23
      ? hour
      : defaultSurgeHour(serviceHours);
  const hourWeight = hourDemandWeight(effectiveHour);
  const totalWeight =
    serviceHours.reduce((sum, value) => sum + hourDemandWeight(value), 0) || 1;

  const hourMarker = effectiveHour * 3600;
  const covering = templates.filter((template) =>
    template.windows.some(([start, end]) => hourMarker >= start && hourMarker < end)
  );
  let primary = covering.find((template) => template.direction === 0) ?? covering[0];
  let hourWindow = null;
  const hasScheduledService = Boolean(primary);
  if (primary) {
    hourWindow = primary.windows.find(
      ([start, end]) => hourMarker >= start && hourMarker < end
    );
  } else {
    primary = templates.find((template) => template.direction === 0) ?? templates[0];
    if (!primary || primary.windows.length === 0) return null;
    const sorted = [...primary.windows].sort((a, b) => b[1] - a[1]);
    hourWindow = sorted[0];
  }
  const hourHeadwayMin = hourWindow && hourWindow[2] > 0 ? hourWindow[2] / 60 : 0;
  if (hourHeadwayMin <= 0) return null;

  const stopIds = routeStops(network, stop.routeId).map((item) => item.id);
  const lineEntries = routeEntries(demand, stopIds, dayType);
  const lineBaseEntries = routeEntries(baselineDemand ?? demand, stopIds, dayType);
  const demandFactor = lineBaseEntries > 0 ? lineEntries / lineBaseEntries : 1;

  const capacity = Math.max(0, ...templates.map((template) => template.capacity ?? 0));
  const basePeak = Math.max(0, ...templates.map((template) => template.peakOccupancy ?? 0));
  const peakOccupancyBefore = basePeak * demandFactor;
  const occupancyBefore = peakOccupancyBefore * (hourWeight / 2.6);
  const trainsPerHour = 60 / hourHeadwayMin;
  const capPerHour = trainsPerHour * capacity;
  const hourlyDemandBefore = occupancyBefore * capPerHour;

  const stationHourlyEntriesBefore = dailyEntries * (hourWeight / totalWeight);
  const stationHourlyExitsBefore = dailyExits * (hourWeight / totalWeight);

  const effectiveType = ['entries', 'exits', 'both'].includes(surgeType)
    ? surgeType
    : 'both';
  const surgeMode = extraRiders != null ? 'riders' : 'percent';
  let extraEntries = 0;
  let extraExits = 0;
  if (surgeMode === 'riders') {
    const riders = Math.max(0, extraRiders);
    if (effectiveType === 'entries') {
      extraEntries = riders;
    } else if (effectiveType === 'exits') {
      extraExits = riders;
    } else {
      extraEntries = riders / 2;
      extraExits = riders / 2;
    }
  } else {
    if (effectiveType === 'entries' || effectiveType === 'both') {
      extraEntries = stationHourlyEntriesBefore * (increasePct / 100);
    }
    if (effectiveType === 'exits' || effectiveType === 'both') {
      extraExits = stationHourlyExitsBefore * (increasePct / 100);
    }
  }
  const extraTravelers = extraEntries + extraExits;
  const extraPerDirection = extraTravelers / 2;
  const hourlyDemandAfter = hourlyDemandBefore + extraPerDirection;
  const occupancyAfter = capPerHour > 0 ? hourlyDemandAfter / capPerHour : occupancyBefore;
  const leftBehindPerHour = Math.max(0, hourlyDemandAfter - capPerHour);
  const spareCapacityPerHour = Math.max(0, capPerHour - hourlyDemandAfter);
  const extraPerDirectionAtCapacity = Math.max(0, capPerHour - hourlyDemandBefore);
  const leftBehindThresholdRiders = extraPerDirectionAtCapacity * 2;
  const extraTravelersAt100Pct =
    effectiveType === 'entries'
      ? stationHourlyEntriesBefore
      : effectiveType === 'exits'
        ? stationHourlyExitsBefore
        : stationHourlyEntriesBefore + stationHourlyExitsBefore;
  const leftBehindThresholdPct =
    extraTravelersAt100Pct > 0
      ? (leftBehindThresholdRiders / extraTravelersAt100Pct) * 100
      : null;
  const trainsNeeded = capacity > 0 ? Math.ceil(hourlyDemandAfter / capacity) : 0;
  const trainsNeededComfort =
    capacity > 0 ? Math.ceil(hourlyDemandAfter / (capacity * 0.9)) : 0;
  const extraTrainsNeeded = Math.max(0, Math.ceil(trainsNeeded - trainsPerHour));
  const extraTrainsNeededComfort = Math.max(
    0,
    Math.ceil(trainsNeededComfort - trainsPerHour)
  );
  const headwayNeededMin = trainsNeeded > 0 ? 60 / trainsNeeded : null;
  const headwayNeededComfortMin =
    trainsNeededComfort > 0 ? 60 / trainsNeededComfort : null;

  let tripsPerDay = 0;
  for (const template of templates) {
    for (const [start, end, headway] of template.windows) {
      if (headway <= 0) continue;
      for (let k = 0; ; k += 1) {
        if (start + k * headway >= end) break;
        tripsPerDay += 1;
      }
    }
  }
  const dailyCapacity = tripsPerDay * capacity;
  const lineEntriesAfter = lineEntries + extraTravelers;

  const hourCapacityRef = STATION_CAPACITY * (hourWeight / totalWeight);
  const hourlyVolumeBefore = stationHourlyEntriesBefore + stationHourlyExitsBefore;
  const hourlyVolumeAfter = hourlyVolumeBefore + extraEntries + extraExits;
  const stationUtilBefore = hourlyVolumeBefore / hourCapacityRef;
  const stationUtilAfter = hourlyVolumeAfter / hourCapacityRef;
  let stationStatus = 'ok';
  if (stationUtilAfter >= 1) stationStatus = 'critical';
  else if (stationUtilAfter >= 0.65) stationStatus = 'warn';
  const dailyTotal = dailyEntries + dailyExits;

  return {
    route,
    stop,
    service,
    dayType,
    hour: effectiveHour,
    hourWeight,
    totalWeight,
    serviceHours,
    hasScheduledService,
    surgeType: effectiveType,
    surgeMode,
    baselineHeadwayMin: hourHeadwayMin,
    capacity,
    trainsPerHour,
    capPerHour,
    occupancyBefore,
    occupancyAfter,
    hourlyDemandBefore,
    hourlyDemandAfter,
    peakDemandBefore: hourlyDemandBefore,
    peakDemandAfter: hourlyDemandAfter,
    extraPeakPerHour: extraPerDirection,
    extraPerDirection,
    extraTravelers,
    leftBehindPerHour,
    spareCapacityPerHour,
    leftBehindThresholdPct,
    leftBehindThresholdRiders,
    trainsNeeded,
    trainsNeededComfort,
    extraTrainsNeeded,
    extraTrainsNeededComfort,
    headwayNeededMin,
    headwayNeededComfortMin,
    extraEntries,
    extraExits,
    lineEntries,
    lineEntriesAfter,
    tripsPerDay,
    dailyCapacity,
    lineUtilBefore: dailyCapacity > 0 ? lineEntries / dailyCapacity : 0,
    lineUtilAfter: dailyCapacity > 0 ? lineEntriesAfter / dailyCapacity : 0,
    station: {
      id: stop.id,
      name: stop.name.trim(),
      entries: stationHourlyEntriesBefore,
      exits: stationHourlyExitsBefore,
      total: hourlyVolumeBefore,
      hourlyEntriesAfter: stationHourlyEntriesBefore + extraEntries,
      hourlyExitsAfter: stationHourlyExitsBefore + extraExits,
      hourlyVolumeAfter,
      hourCapacityRef,
      dailyEntries,
      dailyExits,
      dailyTotal,
      dailyAfter: dailyTotal + extraEntries + extraExits,
      utilBefore: stationUtilBefore,
      utilAfter: stationUtilAfter,
      status: stationStatus,
      alternatives: stationAlternatives(network, stop),
    },
  };
}

export function routePeakHeadwayMin(network, routeId, service) {
  const templates = network.templates.filter(
    (template) => template.routeId === routeId && template.service === service
  );
  const headways = templates
    .flatMap((template) => template.windows.map((window) => window[2]))
    .filter((headway) => headway > 0);
  return headways.length ? Math.min(...headways) / 60 : null;
}

export function computeScenario({
  network,
  demand,
  baselineDemand,
  routeId,
  newHeadwayMin,
  service,
}) {
  const route = network.routes.find((item) => item.id === routeId);
  if (!route) return null;
  const templates = network.templates.filter(
    (template) => template.routeId === routeId && template.service === service
  );
  if (templates.length === 0) return null;

  const dayType = service === 'MonFri' ? 'weekday' : 'weekend';
  const stops = routeStops(network, routeId).map((stop) => ({
    ...stop,
    stats: demand?.[stop.id]?.[dayType],
  }));
  const stopIds = stops.map((stop) => stop.id);

  const headways = templates
    .flatMap((template) => template.windows.map((window) => window[2]))
    .filter((headway) => headway > 0);
  const baselineHeadwayMin = headways.length
    ? Math.min(...headways) / 60
    : newHeadwayMin;
  const effectiveHeadwayMin = Math.max(newHeadwayMin, baselineHeadwayMin);
  const capacity = Math.max(0, ...templates.map((template) => template.capacity ?? 0));
  const basePeak = Math.max(
    0,
    ...templates.map((template) => template.peakOccupancy ?? 0)
  );

  const activeEntries = routeEntries(demand, stopIds, dayType);
  const baseEntries = routeEntries(baselineDemand ?? demand, stopIds, dayType);
  const demandFactor = baseEntries > 0 ? activeEntries / baseEntries : 1;

  const occupancyBefore = basePeak * demandFactor;
  const headwayRatio = effectiveHeadwayMin / baselineHeadwayMin;
  const occupancyAfter = occupancyBefore * headwayRatio;

  const trainsPerHourBefore = baselineHeadwayMin > 0 ? 60 / baselineHeadwayMin : 0;
  const trainsPerHourAfter = effectiveHeadwayMin > 0 ? 60 / effectiveHeadwayMin : 0;
  const capPerHourBefore = trainsPerHourBefore * capacity;
  const capPerHourAfter = trainsPerHourAfter * capacity;
  const demandPerPeakHour = occupancyBefore * capPerHourBefore;
  const leftBehindPerHour = Math.max(0, demandPerPeakHour - capPerHourAfter);
  const trainsNeeded = capacity > 0 ? Math.ceil(demandPerPeakHour / capacity) : 0;
  const trainsNeededComfort =
    capacity > 0 ? Math.ceil(demandPerPeakHour / (capacity * 0.9)) : 0;
  const extraTrainsNeeded = Math.max(0, Math.ceil(trainsNeeded - trainsPerHourAfter));
  const extraTrainsNeededComfort = Math.max(
    0,
    Math.ceil(trainsNeededComfort - trainsPerHourAfter)
  );
  const headwayNeededMin = trainsNeeded > 0 ? 60 / trainsNeeded : null;
  const headwayNeededComfortMin =
    trainsNeededComfort > 0 ? 60 / trainsNeededComfort : null;

  const countTrips = (headwayOverrideSec) => {
    let total = 0;
    for (const template of templates) {
      for (const [start, end, headway] of template.windows) {
        if (headway <= 0) continue;
        const headwaySec =
          headwayOverrideSec != null
            ? Math.max(headway, headwayOverrideSec)
            : headway;
        let departures = 0;
        for (let k = 0; ; k += 1) {
          if (start + k * headwaySec >= end) break;
          departures += 1;
        }
        total += departures;
      }
    }
    return total;
  };
  const tripsBefore = countTrips(null);
  const tripsAfter = countTrips(effectiveHeadwayMin * 60);

  const stationAlternatives = new Map();
  for (const stop of network.stops) {
    const key = normalizeName(stop.name);
    if (!stationAlternatives.has(key)) stationAlternatives.set(key, new Set());
    stationAlternatives.get(key).add(stop.routeId);
  }
  const routeById = Object.fromEntries(network.routes.map((item) => [item.id, item]));

  const stations = stops
    .map((stop) => {
      const entries = stop.stats?.boardings;
      const exits = stop.stats?.alightings;
      const total =
        entries != null || exits != null
          ? (entries ?? 0) + (exits ?? (entries ?? 0))
          : null;
      const utilBefore = total != null ? total / STATION_CAPACITY : 0;
      const utilAfter = utilBefore * headwayRatio;
      const altRoutes = [
        ...(stationAlternatives.get(normalizeName(stop.name)) ?? []),
      ]
        .filter((id) => id !== routeId)
        .map((id) => routeById[id])
        .filter(Boolean);
      let status = 'ok';
      if (utilAfter >= 1) status = 'critical';
      else if (utilAfter >= 0.65) status = 'warn';
      return {
        id: stop.id,
        name: stop.name.trim(),
        entries,
        exits,
        total,
        utilBefore,
        utilAfter,
        status,
        alternatives: altRoutes,
      };
    })
    .filter((station) => station.total != null)
    .sort((a, b) => b.utilAfter - a.utilAfter);

  return {
    route,
    service,
    dayType,
    baselineHeadwayMin,
    newHeadwayMin,
    effectiveHeadwayMin,
    capacity,
    occupancyBefore,
    occupancyAfter,
    trainsPerHourBefore,
    trainsPerHourAfter,
    capPerHourBefore,
    capPerHourAfter,
    demandPerPeakHour,
    leftBehindPerHour,
    trainsNeeded,
    trainsNeededComfort,
    extraTrainsNeeded,
    extraTrainsNeededComfort,
    headwayNeededMin,
    headwayNeededComfortMin,
    waitBeforeMin: baselineHeadwayMin / 2,
    waitAfterMin: effectiveHeadwayMin / 2,
    tripsBefore,
    tripsAfter,
    dailyCapBefore: tripsBefore * capacity,
    dailyCapAfter: tripsAfter * capacity,
    dailyEntries: activeEntries,
    stations,
  };
}

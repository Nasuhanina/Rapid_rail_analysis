export function buildShapeIndex(network) {
  const shapes = {};
  for (const route of network.routes) {
    for (const [shapeId, points] of Object.entries(route.shapes)) {
      const cumulative = [0];
      for (let i = 1; i < points.length; i += 1) {
        const [lon1, lat1] = points[i - 1];
        const [lon2, lat2] = points[i];
        cumulative.push(cumulative[i - 1] + Math.hypot(lon2 - lon1, lat2 - lat1));
      }
      shapes[shapeId] = { points, cumulative, total: cumulative[cumulative.length - 1] };
    }
  }
  return shapes;
}

function sampleShape(shape, fraction) {
  const target = Math.max(0, Math.min(1, fraction)) * shape.total;
  const { cumulative, points } = shape;
  let lo = 0;
  let hi = cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  const idx = Math.max(1, lo);
  const d0 = cumulative[idx - 1];
  const d1 = cumulative[idx];
  const seg = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
  return [
    points[idx - 1][0] + (points[idx][0] - points[idx - 1][0]) * seg,
    points[idx - 1][1] + (points[idx][1] - points[idx - 1][1]) * seg,
  ];
}

function loadAtElapsed(template, elapsed) {
  const profile = template.loadProfile;
  const stops = template.stops;
  if (!profile || profile.length === 0 || !stops || stops.length < 2) return 0;
  let segment = stops.length - 2;
  for (let i = 0; i < stops.length - 1; i += 1) {
    if (elapsed <= stops[i + 1].t) {
      segment = i;
      break;
    }
  }
  return profile[Math.min(segment, profile.length - 1)] ?? 0;
}

export function hourDemandWeight(hour) {
  if (hour >= 6 && hour < 9) return 2.2;
  if (hour >= 9 && hour < 16) return 0.75;
  if (hour >= 16 && hour < 19) return 2.6;
  if (hour >= 19 && hour < 22) return 0.75;
  return 0.25;
}

export function computeTrains(network, shapes, timeSec, service, selectedRoutes) {
  const trains = [];
  const hasFilter = Array.isArray(selectedRoutes) && selectedRoutes.length > 0;
  for (const template of network.templates) {
    if (template.service !== service) continue;
    if (hasFilter && !selectedRoutes.includes(template.routeId)) continue;
    const shape = shapes[template.shapeId];
    if (!shape || template.duration <= 0) continue;

    template.windows.forEach(([start, end, headway], windowIndex) => {
      if (headway <= 0) return;
      const departures = Math.ceil((end - start) / headway);
      for (let k = 0; k < departures; k += 1) {
        const departure = start + k * headway;
        if (departure >= end) break;
        const elapsed = timeSec - departure;
        if (elapsed < 0 || elapsed > template.duration) continue;
        const progress = elapsed / template.duration;
        const [lon, lat] = sampleShape(shape, progress);

        let behindFraction = progress - 0.002;
        let aheadFraction = progress + 0.002;
        if (aheadFraction > 1) {
          aheadFraction = 1;
          behindFraction = Math.max(0, 1 - 0.004);
        }
        if (behindFraction < 0) {
          behindFraction = 0;
          aheadFraction = Math.min(1, 0.004);
        }
        const [aLon, aLat] = sampleShape(shape, aheadFraction);
        const [bLon, bLat] = sampleShape(shape, behindFraction);
        const dLon = (aLon - bLon) * Math.cos((lat * Math.PI) / 180);
        const dLat = aLat - bLat;
        const angle = Math.atan2(-dLat, dLon);

        const profileLoad = loadAtElapsed(template, elapsed);
        const departureHour = (departure % 86400) / 3600;
        const timeMultiplier = hourDemandWeight(departureHour) / 2.6;
        const occupancy = Math.min(
          1,
          Math.max(0, (template.peakOccupancy ?? 0) * timeMultiplier * profileLoad)
        );

        trains.push({
          id: `${template.tripId}_w${windowIndex}_${k}`,
          tripId: template.tripId,
          routeId: template.routeId,
          direction: template.direction,
          headsign: template.headsign,
          progress,
          lon,
          lat,
          angle,
          occupancy,
        });
      }
    });
  }
  return trains;
}

export function formatClock(seconds) {
  const total = Math.floor(seconds) % 86400;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((value) => String(value).padStart(2, '0')).join(':');
}

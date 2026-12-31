import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import { buildShapeIndex, computeTrains, formatClock, hourDemandWeight } from '../simulation';
import { STATION_CAPACITY, capacityColor } from '../utils';

const STATION_RADIUS = 4.5;
const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;
const MAPBOX_STYLE = 'mapbox/light-v11';
const BASEMAP = `https://api.mapbox.com/styles/v1/${MAPBOX_STYLE}/tiles/512/{z}/{x}/{y}?access_token=${MAPBOX_TOKEN}`;
const ATTRIBUTION =
  '&copy; <a href="https://www.mapbox.com/about/maps/">Mapbox</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
function formatNumber(value) {
  return value == null ? '–' : Math.round(value).toLocaleString('en-US');
}

function timeLoadFactor(timeSec) {
  const hourFloat = (((timeSec / 3600) % 24) + 24) % 24;
  if (hourFloat < 6 || hourFloat >= 23.5) return 0.03;
  const hour = Math.floor(hourFloat);
  const fraction = hourFloat - hour;
  const current = hourDemandWeight(hour % 24);
  const next = hourDemandWeight((hour + 1) % 24);
  return (current + (next - current) * fraction) / 2.6;
}

function roundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function occupancyColor(value) {
  if (value >= 0.7) return '#ef4444';
  if (value >= 0.45) return '#f97316';
  if (value >= 0.25) return '#eab308';
  return '#22c55e';
}

function drawTrain(ctx, occupancy, routeColor) {
  const length = 26;
  const width = 10;

  ctx.shadowColor = routeColor;
  ctx.shadowBlur = 8;
  ctx.fillStyle = 'rgba(9, 17, 27, 0.96)';
  roundedRectPath(ctx, -length / 2, -width / 2, length, width, 4);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1.15;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.stroke();

  const pad = 1.6;
  const fillLength =
    (length - pad * 2) * Math.max(0.04, Math.min(1, occupancy));
  ctx.fillStyle = occupancyColor(occupancy);
  roundedRectPath(
    ctx,
    -length / 2 + pad,
    -width / 2 + pad,
    Math.max(2.4, fillLength),
    width - pad * 2,
    2.2
  );
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(length / 2 - 2.1, 0, 1.05, 0, Math.PI * 2);
  ctx.fill();
}

export default function MapView({
  network,
  demand,
  selectedRoutes,
  selectedStop,
  onSelectStop,
  timeRef,
  service,
  showTrains = true,
  showStationCapacity = true,
}) {
  const containerRef = useRef(null);
  const trainCanvasRef = useRef(null);
  const mapRef = useRef(null);
  const routeLayersRef = useRef(new Map());
  const highlightRef = useRef(null);
  const onSelectRef = useRef(onSelectStop);
  const shapes = useMemo(() => (network ? buildShapeIndex(network) : {}), [network]);

  useEffect(() => {
    onSelectRef.current = onSelectStop;
  }, [onSelectStop]);

  useEffect(() => {
    const map = L.map(containerRef.current, {
      preferCanvas: true,
      zoomControl: false,
      minZoom: 10,
    }).setView([3.1, 101.68], 11);

    if (MAPBOX_TOKEN) {
      L.tileLayer(BASEMAP, {
        attribution: ATTRIBUTION,
        tileSize: 512,
        zoomOffset: -1,
        maxZoom: 19,
      }).addTo(map);
    }
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      routeLayersRef.current.clear();
      highlightRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !network) return;

    for (const layer of routeLayersRef.current.values()) {
      layer.lines.forEach((line) => map.removeLayer(line));
      layer.stations.forEach(({ marker, halo }) => {
        map.removeLayer(marker);
        map.removeLayer(halo);
      });
    }
    routeLayersRef.current.clear();

    const directionZeroShapes = new Set(
      network.templates.filter((t) => t.direction === 0).map((t) => t.shapeId)
    );

    for (const route of network.routes) {
      const routeShapeIds = Object.keys(route.shapes);
      const drawnShapeIds = routeShapeIds.filter(
        (shapeId) =>
          directionZeroShapes.has(shapeId) || !routeShapeIds.some((s) => s.endsWith('_0'))
      );
      const shapeIds = drawnShapeIds.length > 0 ? drawnShapeIds : routeShapeIds;
      const lines = shapeIds.map((shapeId) =>
        L.polyline(route.shapes[shapeId].map(([lon, lat]) => [lat, lon]), {
          color: route.color,
          weight: 4,
          opacity: 0.75,
          lineJoin: 'round',
        }).addTo(map)
      );

      const stations = network.stops
        .filter((stop) => stop.routeId === route.id)
        .map((stop) => {
          const stats = demand?.[stop.id]?.weekday;
          const boardings = stats?.boardings;
          const radius = STATION_RADIUS;
          const demandLabel =
            boardings == null
              ? 'no ridership data'
              : `${boardings.toLocaleString()} weekday boardings`;
          const halo = L.circleMarker([stop.lat, stop.lon], {
            radius: radius + 8,
            color: '#22c55e',
            weight: 2,
            opacity: 0.85,
            fillColor: '#22c55e',
            fillOpacity: 0.1,
            interactive: false,
          }).addTo(map);
          const marker = L.circleMarker([stop.lat, stop.lon], {
            radius,
            color: '#08111b',
            weight: 1.5,
            fillColor: route.color,
            fillOpacity: 1,
          })
            .bindTooltip(
              `<strong>${stop.name}</strong><br/><span class="tt-sub">${route.name} · ${demandLabel}</span>`,
              { direction: 'top', offset: [0, -8], opacity: 1, className: 'station-tip' }
            )
            .on('click', () => onSelectRef.current(stop))
            .addTo(map);
          return { stop, marker, halo };
        });

      routeLayersRef.current.set(route.id, { lines, stations });
    }

    const stopPoints = network.stops.map((stop) => [stop.lat, stop.lon]);
    if (stopPoints.length > 0) {
      map.fitBounds(L.latLngBounds(stopPoints), { padding: [36, 36] });
    }
  }, [network, demand]);

  useEffect(() => {
    const hasFilter = selectedRoutes.length > 0;
    const dayType = service === 'MonFri' ? 'weekday' : 'weekend';
    const routeNames = Object.fromEntries(
      network.routes.map((route) => [route.id, route.name])
    );

    let lastRendered = null;
    const updateStations = (force = false) => {
      if (!force && timeRef.current === lastRendered) return;
      lastRendered = timeRef.current;
      const factor = timeLoadFactor(timeRef.current);
      const clock = formatClock(timeRef.current);
      for (const [routeId, layer] of routeLayersRef.current) {
        const active = !hasFilter || selectedRoutes.includes(routeId);
        layer.stations.forEach(({ stop, marker, halo }) => {
          const stats = demand?.[stop.id]?.[dayType];
          const entries = stats?.boardings;
          const exits = stats?.alightings;
          const total =
            entries != null || exits != null
              ? (entries ?? 0) + (exits ?? (entries ?? 0))
              : null;
          const dailyUtilization = total != null ? total / STATION_CAPACITY : 0;
          const utilization = dailyUtilization * factor;
          const color = total != null ? capacityColor(utilization) : '#94a3b8';

          marker.setRadius(STATION_RADIUS);
          marker.setStyle({
            opacity: active ? 1 : 0.1,
            fillOpacity: active ? 1 : 0.12,
          });
          halo.setRadius(STATION_RADIUS + 5 + Math.min(11, utilization * 13));
          const visible = showStationCapacity && active;
          halo.setStyle({
            color,
            weight: showStationCapacity ? 2 : 0,
            opacity: visible ? 0.9 : 0,
            fillColor: color,
            fillOpacity: visible ? 0.1 : 0,
          });

          const entriesText = entries != null ? formatNumber(entries) : '–';
          const exitsText =
            exits != null
              ? formatNumber(exits)
              : entries != null
                ? `${formatNumber(entries)} est.`
                : '–';
          const loadText =
            total != null
              ? `${Math.round(utilization * 100)}% of est. capacity at ${clock}`
              : 'no ridership data';
          marker.setTooltipContent(
            `<strong>${stop.name}</strong><br/><span class="tt-sub">${routeNames[routeId]} · ${entriesText} entries · ${exitsText} exits</span><br/><span class="tt-sub">Station load ~${loadText}</span>`
          );
        });
      }
    };

    for (const [routeId, layer] of routeLayersRef.current) {
      const active = !hasFilter || selectedRoutes.includes(routeId);
      layer.lines.forEach((line) =>
        line.setStyle({ opacity: active ? 0.85 : 0.08, weight: active ? 5 : 3 })
      );
    }
    updateStations(true);
    const timer = setInterval(() => updateStations(), 1000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') updateStations(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [selectedRoutes, service, demand, network, timeRef, showStationCapacity]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (highlightRef.current) {
      map.removeLayer(highlightRef.current);
      highlightRef.current = null;
    }
    if (!selectedStop) return;
    highlightRef.current = L.circleMarker([selectedStop.lat, selectedStop.lon], {
      radius: 11,
      color: '#ffffff',
      weight: 2,
      dashArray: '4 4',
      fill: false,
      interactive: false,
    }).addTo(map);
  }, [selectedStop]);

  useEffect(() => {
    const map = mapRef.current;
    const canvas = trainCanvasRef.current;
    if (!map || !canvas || !network) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    if (!showTrains) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return undefined;
    }

    const routeColors = Object.fromEntries(
      network.routes.map((route) => [route.id, route.color])
    );

    const resetCanvas = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.round(width * dpr);
      const pixelHeight = Math.round(height * dpr);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      return true;
    };

    const reducedMotion = Boolean(
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    );
    let raf;
    let lastTime = null;
    const drawFrame = () => {
      if (!resetCanvas()) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const trains = computeTrains(
        network,
        shapes,
        timeRef.current,
        service,
        selectedRoutes
      );

      for (const train of trains) {
        const point = map.latLngToContainerPoint([train.lat, train.lon]);
        if (
          point.x < -40 ||
          point.y < -40 ||
          point.x > width + 40 ||
          point.y > height + 40
        ) {
          continue;
        }
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.rotate(train.angle);
        drawTrain(ctx, train.occupancy, routeColors[train.routeId] ?? '#38bdf8');
        ctx.restore();
      }
      lastTime = timeRef.current;
    };
    drawFrame();
    map.on('move zoom resize', drawFrame);

    const tick = () => {
      if (
        document.visibilityState === 'visible' &&
        timeRef.current !== lastTime &&
        (!reducedMotion || Math.abs(timeRef.current - lastTime) >= 60)
      ) {
        drawFrame();
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      map.off('move zoom resize', drawFrame);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [network, shapes, timeRef, service, selectedRoutes, showTrains]);

  return (
    <div className="map-root">
      <div ref={containerRef} className="map" />
      <canvas ref={trainCanvasRef} className="train-canvas" aria-hidden="true" />
      {!MAPBOX_TOKEN && (
        <div className="map-warning">
          Set <code>VITE_MAPBOX_TOKEN</code> in <code>frontend/.env</code> to load the Mapbox basemap.
        </div>
      )}
    </div>
  );
}

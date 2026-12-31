# Rapid Rail Live

Interactive dashboard for Klang Valley rail movement, station ridership and capacity, plus a 5-day ML-based ridership/capacity forecast.

The app combines:
- **GTFS static feed** from `data.gov.my` (`prasarana` · `rapid-rail-kl`): routes, stops, shapes, trips, stop times, frequencies and calendar.
- **Daily station ridership** (`rapidrail_2026_daily.csv`, 1 Jan – 28 Dec 2026, 362 days): entries/exits per station and date.

## Features

### Insights tab
- Summary cards: lines, stations, stations with ridership data, average weekday entries.
- Dashboard-wide **month filter** (All months / Jan–Dec 2026): filters summary cards, line weekday entries, quick stations, station stats/chart, capacity overview and service frequency (not the Prediction tab).
- **Train simulation controls**: starts at the current local time, ×1 default, speeds ×1/×10/×60/×144/×300, service day auto-selected from today, 10-minute snapshot step mode plus manual **Step +10m**.
- **Lines** multi-select for filtering the live map.
- **Service frequency** cards per line for the selected service day, with GTFS headway windows and operating hours.
- **Capacity overview**:
  - Bars view and heatmap view
  - Train capacity by line (peak load % vs capacity, pax/train)
  - Station capacity for top utilized stations
  - Heatmaps: lines × hours and top 10 stations × hours
- **Station insights**: average weekday/weekend entries and exits, monthly chart (or daily chart when a month is selected), model/date notes when exits are missing.
- Data source footer with ridership coverage and GTFS calendar validity.
- Shareable URL state (`?tab=prediction&month=YYYY-MM&station=STOP_ID`) plus a **Copy link** button.

### Prediction tab
- 5-day forecast starting from today (or chosen start date), day-by-day selector.
- Predicted entries/exits, change vs typical day, peak movement window, fullest line.
- Predicted peak train capacity per line; click a line to expand a chart with:
  - Last 21 days actual entries/exits
  - Next 5 days predicted entries/exits
  - Predicted peak train occupancy %
- Predicted busiest stations; click a station to expand a chart with the last 30 days actual values plus the predicted value.
- Forecast date picker; ignores the dashboard month filter by design.
- Collapsible **model validation** panel comparing ML vs heuristic on the last 28 days (metrics + network daily chart from `/api/model-comparison`).

### Scenario tab
Two what-if modes for the selected service day:
- **Line breakdown & headway stretch**: pick a line to break down and a stretched headway (slider from its baseline peak headway up to 30 min + 5/10/15/20 min presets; stretch only, never shorter than the GTFS baseline). Trains run at that headway across stretched windows; windows already longer than the selected headway keep their original frequency.
  - Results: peak train load before/after, trains per hour, peak and daily capacity, passengers left behind per peak hour, frequency needed (headway + trains/hour per direction at 100% and 90% comfort, extra trains), average wait, scheduled trips per day.
  - **Train capacity impact**: before/after load bars for the affected line with over-capacity warning.
  - **Station capacity impact**: top affected stations with before/after utilization, status (OK / High / Over capacity) and parallel-line alternatives at interchanges.
  - Assumptions: demand unchanged on the line, train load scales inversely with headway, station crowding scales with the headway ratio; no modal shift modeled.
- **Demand surge at a location**: searchable station picker, a single **surge hour** (any of the 24 hours; hours outside GTFS service are flagged and assume late-night trains at the line's last regular headway), **surge direction** (Leaving = entries/boardings after an event, Arriving = exits/alightings during an event, Both), and a surge size as % increase (10–500%) or absolute **event crowd** size (1k–100k riders, presets up to 100k).
  - Event example: New Year's Eve at Bukit Bintang → Leaving, 00:00–01:00, Event crowd.
  - Results: initial station entries/exits before surge (daily and for the surge hour), extra demand in the surge hour, train load before/after, passengers left behind (+ spare seats/hour and the surge size where left-behind starts), **frequency needed** (headway + trains/hour per direction at 100% and 90% comfort, extra trains vs current frequency), station load for that hour, daily line ridership.
  - **Train capacity impact**: hourly headway from GTFS for the chosen hour (or assumed late-night headway), before/after load bars and hourly demand per direction vs seats/hour.
  - **Station capacity impact**: surge-hour entries/exits and volume before/after against hourly station reference, full-day totals including the hourly surge, interchange alternatives.
  - Assumptions: surge occurs only in the selected hour and direction, baseline hourly shares use time-of-day demand weights, half of extra riders travel each direction, frequency/timetable unchanged, no modal shift modeled.

### Live map modal
- Mapbox light basemap (needs `VITE_MAPBOX_TOKEN`; shows a warning without one, rail overlay still works).
- Multi-line selection chips; route colors follow Rapid KL line colors.
- Moving trains with occupancy bar/color (green → yellow → orange → red).
- Fixed-size station markers with **station capacity rings** (ring size/color) that follow the simulation time of day.
- Toggles to show/hide moving trains and station capacity rings.
- Legend for train occupancy and station capacity; station tooltips with entries/exits and estimated load at the current simulated time.
- Compact playback controls including 10-minute snapshot steps.
- Click a station on the map to view details in the Insights tab.

## Architecture

```
backend/                    Flask API + data/model pipeline
  app.py                    API + serves built frontend from frontend/dist
  prepare_data.py           GTFS + ridership -> network.json, demand.json, daily_demand.csv, meta.json
  train_model.py            trains ML models, saves model artifacts + validation comparison
  requirements.txt
  data/                     generated JSON/CSV/model artifacts (gitignored)

frontend/                   React + Vite + Leaflet + Mapbox basemap
  src/
    App.jsx                 app state, data fetching, tabs/modal/filter wiring
    components/
      Dashboard.jsx         tabs, Insights layout
      ForecastPanel.jsx     5-day prediction panel
      ForecastLineChart.jsx historical + predicted line chart
      ForecastStationChart.jsx historical + predicted station chart
      ModelComparison.jsx   collapsible ML vs heuristic validation panel
      ScenarioPanel.jsx     scenario tab shell + line breakdown / headway mode
      DemandSurgePanel.jsx  demand surge at a selected station mode
      ScenarioStationMeter.jsx station before/after capacity meter
      StationPanel.jsx      station stats + monthly/daily chart
      DemandChart.jsx       SVG ridership chart
      CapacityPanel.jsx     capacity bars + heatmaps
      FrequencyPanel.jsx    service frequency cards + service day switch
      MapModal.jsx          fullscreen live map modal + controls/legend
      MapView.jsx           Leaflet map, station layers, train/station canvas animation
      TimelineControls.jsx  clock, play/pause, speed, day, snapshot controls
      MonthFilter.jsx       custom month dropdown
    api.js                  cached JSON fetch helper
    scenario.js             disruption scenario calculations
    simulation.js           GTFS-based train simulation + time helpers
    useSimulation.js        simulation clock hook
    utils.js                date/capacity helpers
  .env.example              VITE_MAPBOX_TOKEN placeholder

processing.ipynb            initial GTFS exploration notebook
```

## Setup

### 1. Backend (Python)

```powershell
python -m venv venv
.\venv\Scripts\pip.exe install -r backend\requirements.txt
```

Generate GTFS/ridership tables:

```powershell
# Uses existing gtfs/ if present; otherwise downloads the GTFS zip from data.gov.my
.\venv\Scripts\python.exe backend\prepare_data.py
```

Train the ML forecasting model and save artifacts:

```powershell
.\venv\Scripts\python.exe backend\train_model.py
```

Run the Flask server (also serves `frontend/dist` if built):

```powershell
.\venv\Scripts\python.exe backend\app.py
# http://127.0.0.1:5000
# set FLASK_DEBUG=1 for debug mode, PORT to change the port
```

JSON and text responses are gzip-compressed when the client sends `Accept-Encoding: gzip`.

### 2. Frontend (React)

```powershell
cd frontend
npm install
Copy-Item .env.example .env
# edit frontend/.env and set VITE_MAPBOX_TOKEN=pk....
npm run build        # builds dist served by Flask
npm run dev          # or dev server at http://localhost:5173, proxies /api to Flask
```

If `VITE_MAPBOX_TOKEN` is missing, the app still renders but shows a basemap token warning.

> The raw ridership CSV (`rapidrail_2026_daily.csv`) and `gtfs/` folder are inputs and are gitignored. `backend/data/` holds generated outputs and is gitignored too — run `prepare_data.py` then `train_model.py` before starting Flask on a fresh checkout.

## Data processing notes

- GTFS macOS resource-fork entries (`__MACOSX/`, `._*`) are skipped on extraction.
- Station code normalization matches ridership codes to GTFS stop IDs:
  - `PYL03` → `PY03` (Putrajaya line prefix)
  - `KG18` → `KG18A` (Bukit Bintang)
  - zero padding removed (`AG01` → `AG1`)
  - `A0: All Stations` is the marginal aggregate, not a station
- GTFS MRT stop `route_id` is `MRT`, mapped to route id `KGL` (Kajang Line).
- Entries are taken from rows `station → A0: All Stations`; exits from `A0: All Stations → station`. OD rows are not added on top to avoid double counting.
- Most Putrajaya line stations have no exit rows in the source data; exits are shown as `–`/estimated where noted.
- Color mapping for lines follows the provided Rapid KL line colors (`ROUTE_COLORS` in `prepare_data.py`). KTM/KLIA lines are not part of the `rapid-rail-kl` feed.

## Capacity & simulation assumptions

- Train capacity per mode: LRT 600, MRT 800, Monorail 300, BRT 80 passengers/train (`CAPACITY_BY_CATEGORY` in `prepare_data.py`).
- Train occupancy is estimated from GTFS service windows, station entries/exits distributed along stops, hourly demand weights (peak 06:00–09:00 / 16:00–19:00) and predicted-vs-baseline demand ratio.
- Station capacity visualizes estimated daily entries + exits against a 50,000 daily passenger reference, scaled by time of day for the map rings.
- Map station rings use simulation time; heatmaps and bars use the selected service day/month filter.

## ML forecasting

- Model: two `HistGradientBoostingRegressor` models (station entries, station exits), scikit-learn.
- Features: day-of-week, day, month, day-of-year, week, weekend flag, sin/cos day-of-year, station/route categorical codes, lags 1/7/14/21/28, rolling 7/14/28-day means, 24-day day-type mean, recency-weighted same-weekday average, expanding mean.
- Production artifacts: `backend/data/model_artifacts.joblib` trained through 28 Dec 2026.
- Live `/api/forecast` and `/api/forecast/range` use the ML models (heuristic remains only as fallback if the artifact is missing).
- Validation on last 28 days (1–28 Dec 2026, day-ahead) is written to `backend/data/model_comparison.json` and available via `/api/model-comparison`.

## API endpoints

| Endpoint | Description |
|---|---|
| `GET /api/network` | Routes, stops, shapes, simulation templates with stop positions and load profiles |
| `GET /api/demand` | Yearly average weekday/weekend station entries/exits |
| `GET /api/meta` | Ridership date range/days, data sources, GTFS calendar dates, available months |
| `GET /api/summary?month=YYYY-MM` | Month-filtered station averages |
| `GET /api/demand/daily/<stop_id>` | Daily entries/exits for one station |
| `GET /api/line/daily/<route_id>` | Daily aggregated entries/exits for one line |
| `GET /api/forecast?date=YYYY-MM-DD` | Single-day ML forecast + line capacities + top stations |
| `GET /api/forecast/range?start=YYYY-MM-DD&days=5` | Up to 5 daily ML forecasts |
| `GET /api/trains?time=HH:MM[:SS]&service=MonFri\|Sat\|Sun` | Schedule-based train positions computed server-side |
| `GET /api/model-comparison` | Saved ML vs heuristic validation metrics |

## Limitations

- Ridership data is daily, not hourly; hourly/live patterns are estimated using time-of-day weights.
- No real-time train positions, delays, weather, events or holiday calendar yet.
- Forecasts are station-level daily totals; 5-day forecasts run the same model for each target date using data up to the target-day cutoff.
- BRT has no ridership data in the source and is shown with zero occupancy / capacity.

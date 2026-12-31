import bisect
import csv
import gzip
import json
import math
import os
from datetime import date, datetime, timedelta
from pathlib import Path

import joblib
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS

BACKEND_DIR = Path(__file__).resolve().parent
DATA_DIR = BACKEND_DIR / "data"
DIST_DIR = BACKEND_DIR.parent / "frontend" / "dist"
SERVICES = {"MonFri", "Sat", "Sun"}

app = Flask(__name__)
CORS(app)


@app.after_request
def compress_response(response):
    if response.direct_passthrough or response.status_code != 200:
        return response
    if "Content-Encoding" in response.headers:
        return response
    if "gzip" not in request.headers.get("Accept-Encoding", "").lower():
        return response
    mimetype = response.mimetype or ""
    if not (
        mimetype.startswith("text/")
        or mimetype in ("application/json", "application/javascript", "image/svg+xml")
    ):
        return response
    data = response.get_data()
    if len(data) < 1024:
        return response
    response.set_data(gzip.compress(data, compresslevel=6))
    response.headers["Content-Encoding"] = "gzip"
    response.headers["Content-Length"] = str(len(response.get_data()))
    response.headers["Vary"] = "Accept-Encoding"
    return response

with open(DATA_DIR / "network.json", encoding="utf-8") as f:
    NETWORK = json.load(f)
with open(DATA_DIR / "demand.json", encoding="utf-8") as f:
    DEMAND = json.load(f)
with open(DATA_DIR / "meta.json", encoding="utf-8") as f:
    META = json.load(f)
MODEL_COMPARISON_PATH = DATA_DIR / "model_comparison.json"
MODEL_COMPARISON = (
    json.loads(MODEL_COMPARISON_PATH.read_text(encoding="utf-8"))
    if MODEL_COMPARISON_PATH.exists()
    else None
)
ARTIFACT_PATH = DATA_DIR / "model_artifacts.joblib"
MODEL_ARTIFACT = joblib.load(ARTIFACT_PATH) if ARTIFACT_PATH.exists() else None
STATION_CODES = MODEL_ARTIFACT["stationCodes"] if MODEL_ARTIFACT else {}
ROUTE_CODES = MODEL_ARTIFACT["routeCodes"] if MODEL_ARTIFACT else {}
EXITS_STATIONS = (
    set(MODEL_ARTIFACT.get("exitsStationIds", [])) if MODEL_ARTIFACT else set()
)

DAILY_DEMAND = {}
with open(DATA_DIR / "daily_demand.csv", newline="", encoding="utf-8") as f:
    for row in csv.DictReader(f):
        DAILY_DEMAND.setdefault(row["stop_id"], []).append(
            {
                "date": row["date"],
                "boardings": int(row["boardings"]) if row["boardings"] else None,
                "alightings": int(row["alightings"]) if row["alightings"] else None,
            }
        )

DATA_DATES = sorted(
    {
        record["date"]
        for records in DAILY_DEMAND.values()
        for record in records
        if record["date"]
    }
)
DATA_START = DATA_DATES[0] if DATA_DATES else None
DATA_END = DATA_DATES[-1] if DATA_DATES else None
if DATA_DATES:
    META.setdefault("months", sorted({value[:7] for value in DATA_DATES}))


def build_metric_series():
    series = {}
    for stop_id, records in DAILY_DEMAND.items():
        per_metric = {}
        for metric in ("boardings", "alightings"):
            dates_list = []
            weekdays_list = []
            values_list = []
            prefix = [0.0]
            for record in records:
                value = record[metric]
                if value is None:
                    continue
                day = date.fromisoformat(record["date"])
                dates_list.append(day)
                weekdays_list.append(day.weekday())
                values_list.append(float(value))
                prefix.append(prefix[-1] + float(value))
            if dates_list:
                per_metric[metric] = (dates_list, weekdays_list, values_list, prefix)
        if per_metric:
            series[stop_id] = per_metric
    return series


METRIC_SERIES = build_metric_series()


def build_route_daily():
    route_by_stop = {stop["id"]: stop["routeId"] for stop in NETWORK["stops"]}
    aggregated = {}
    for stop_id, records in DAILY_DEMAND.items():
        route_id = route_by_stop.get(stop_id)
        if not route_id:
            continue
        bucket = aggregated.setdefault(route_id, {})
        for record in records:
            entry = bucket.setdefault(
                record["date"], {"boardings": 0, "alightings": 0, "hasExits": False}
            )
            if record["boardings"] is not None:
                entry["boardings"] += record["boardings"]
            if record["alightings"] is not None:
                entry["alightings"] += record["alightings"]
                entry["hasExits"] = True
    result = {}
    for route_id, by_date in aggregated.items():
        result[route_id] = [
            {
                "date": day,
                "boardings": by_date[day]["boardings"],
                "alightings": by_date[day]["alightings"] if by_date[day]["hasExits"] else None,
            }
            for day in sorted(by_date)
        ]
    return result


ROUTE_DAILY = build_route_daily()
FORECAST_CACHE = {}
SUMMARY_CACHE = {}

WEEKDAY_NAMES = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
]

SHAPES = {}
for route in NETWORK["routes"]:
    for shape_id, points in route["shapes"].items():
        cumulative = [0.0]
        for (lon1, lat1), (lon2, lat2) in zip(points, points[1:]):
            cumulative.append(cumulative[-1] + math.hypot(lon2 - lon1, lat2 - lat1))
        SHAPES[shape_id] = {
            "points": points,
            "cumulative": cumulative,
            "total": cumulative[-1],
            "routeId": route["id"],
        }


def parse_time(value):
    if value is None:
        return 8 * 3600
    value = value.strip()
    if ":" in value:
        parts = [int(p) for p in value.split(":")]
        while len(parts) < 3:
            parts.append(0)
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return int(value)


def position_on_shape(shape_id, fraction):
    shape = SHAPES[shape_id]
    target = max(0.0, min(1.0, fraction)) * shape["total"]
    cumulative = shape["cumulative"]
    points = shape["points"]
    lo, hi = 0, len(cumulative) - 1
    while lo < hi:
        mid = (lo + hi) // 2
        if cumulative[mid] < target:
            lo = mid + 1
        else:
            hi = mid
    idx = max(1, lo)
    d0, d1 = cumulative[idx - 1], cumulative[idx]
    seg = (target - d0) / (d1 - d0) if d1 > d0 else 0.0
    lon = points[idx - 1][0] + (points[idx][0] - points[idx - 1][0]) * seg
    lat = points[idx - 1][1] + (points[idx][1] - points[idx - 1][1]) * seg
    return lon, lat


def simulate_trains(time_sec, service):
    trains = []
    for template in NETWORK["templates"]:
        if template["service"] != service:
            continue
        duration = template["duration"]
        if duration <= 0:
            continue
        for window_index, (start, end, headway) in enumerate(template["windows"]):
            if headway <= 0:
                continue
            departures = math.ceil((end - start) / headway)
            for k in range(departures):
                departure = start + k * headway
                if departure >= end:
                    break
                elapsed = time_sec - departure
                if elapsed < 0 or elapsed > duration:
                    continue
                fraction = elapsed / duration
                lon, lat = position_on_shape(template["shapeId"], fraction)
                trains.append(
                    {
                        "id": f"{template['tripId']}_w{window_index}_{k}",
                        "tripId": template["tripId"],
                        "routeId": template["routeId"],
                        "shapeId": template["shapeId"],
                        "direction": template["direction"],
                        "headsign": template["headsign"],
                        "progress": round(fraction, 4),
                        "lon": round(lon, 6),
                        "lat": round(lat, 6),
                    }
                )
    return trains


def parse_iso_date(value):
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


def weighted_same_weekday(records, key, target_weekday, cutoff):
    values = []
    for record in reversed(records):
        if record["date"] > cutoff:
            continue
        if date.fromisoformat(record["date"]).weekday() != target_weekday:
            continue
        value = record[key]
        if value is None:
            continue
        values.append(value)
        if len(values) >= 4:
            break
    if not values:
        return None
    weights = [4, 3, 2, 1][: len(values)]
    return sum(v * w for v, w in zip(values, weights)) / sum(weights)


def recent_day_type_mean(records, key, day_type, cutoff):
    values = []
    for record in reversed(records):
        if record["date"] > cutoff:
            continue
        weekday = date.fromisoformat(record["date"]).weekday()
        record_type = "weekend" if weekday >= 5 else "weekday"
        if record_type != day_type:
            continue
        value = record[key]
        if value is None:
            continue
        values.append(value)
        if len(values) >= 24:
            break
    return sum(values) / len(values) if values else None


def predict_metric(records, key, target_weekday, day_type, cutoff):
    recent_same = weighted_same_weekday(records, key, target_weekday, cutoff)
    day_type_mean = recent_day_type_mean(records, key, day_type, cutoff)
    if recent_same is not None and day_type_mean is not None:
        prediction = 0.65 * recent_same + 0.35 * day_type_mean
    elif recent_same is not None:
        prediction = recent_same
    elif day_type_mean is not None:
        prediction = day_type_mean
    else:
        prediction = None
    return prediction, day_type_mean


def change_pct(predicted, baseline):
    if predicted is None or baseline is None or baseline <= 0:
        return None
    return round((predicted - baseline) / baseline * 100, 1)


def ml_feature_row(series, target, cutoff_date, stop, route_id):
    dates_list, weekdays_list, values_list, prefix = series
    end = bisect.bisect_right(dates_list, cutoff_date)
    if end <= 0:
        return None
    expanding = prefix[end] / end

    def lag_value(days):
        limit = min(target - timedelta(days=days), cutoff_date)
        index = bisect.bisect_right(dates_list, limit, 0, end) - 1
        return values_list[index] if index >= 0 else None

    lag1 = lag_value(1)
    lag7 = lag_value(7)
    lag14 = lag_value(14)
    lag21 = lag_value(21)
    lag28 = lag_value(28)

    target_weekday = target.weekday()
    target_weekend = target_weekday >= 5
    same_values = []
    same_type_values = []
    for index in range(end - 1, -1, -1):
        weekday = weekdays_list[index]
        value = values_list[index]
        if len(same_values) < 4 and weekday == target_weekday:
            same_values.append(value)
        if len(same_type_values) < 24 and ((weekday >= 5) == target_weekend):
            same_type_values.append(value)
        if len(same_values) >= 4 and len(same_type_values) >= 24:
            break

    same_wd = None
    if same_values:
        weights = [4.0, 3.0, 2.0, 1.0][: len(same_values)]
        same_wd = sum(value * weight for value, weight in zip(same_values, weights)) / sum(
            weights
        )
    daytype24 = (
        sum(same_type_values) / len(same_type_values) if same_type_values else None
    )

    def window_mean(window):
        start = cutoff_date - timedelta(days=window - 1)
        low = bisect.bisect_left(dates_list, start, 0, end)
        if end <= low:
            return None
        return (prefix[end] - prefix[low]) / (end - low)

    mean7 = window_mean(7)
    mean14 = window_mean(14)
    mean28 = window_mean(28)

    fill = daytype24
    if fill is None:
        fill = mean7 if mean7 is not None else expanding

    def filled(value):
        return float(fill if value is None else value)

    doy = target.timetuple().tm_yday
    return [
        float(target.weekday()),
        float(target.day),
        float(target.month),
        float(doy),
        float(doy // 7),
        1.0 if target_weekend else 0.0,
        math.sin(2 * math.pi * doy / 365),
        math.cos(2 * math.pi * doy / 365),
        float(STATION_CODES.get(stop["id"], 0)),
        float(ROUTE_CODES.get(route_id, 0)),
        filled(lag1),
        filled(lag7),
        filled(lag14),
        filled(lag21),
        filled(lag28),
        filled(mean7),
        filled(mean14),
        filled(mean28),
        filled(daytype24),
        filled(same_wd),
        float(expanding),
    ]


def series_day_type_mean(series, day_type, cutoff_date):
    if not series:
        return None
    dates_list, weekdays_list, values_list, _ = series
    end = bisect.bisect_right(dates_list, cutoff_date)
    target_weekend = day_type == "weekend"
    values = []
    for index in range(end - 1, -1, -1):
        if (weekdays_list[index] >= 5) == target_weekend:
            values.append(values_list[index])
            if len(values) >= 24:
                break
    return sum(values) / len(values) if values else None


def build_prediction(target):
    if not DATA_END:
        return None

    cutoff_date = min(target - timedelta(days=1), date.fromisoformat(DATA_END))
    if cutoff_date < date.fromisoformat(DATA_START):
        cutoff_date = date.fromisoformat(DATA_END)
    cutoff = cutoff_date.isoformat()

    target_weekday = target.weekday()
    day_type = "weekend" if target_weekday >= 5 else "weekday"
    service = "MonFri" if target_weekday < 5 else ("Sat" if target_weekday == 5 else "Sun")

    route_by_id = {route["id"]: route for route in NETWORK["routes"]}
    route_totals = {
        route["id"]: {
            "predictedEntries": 0.0,
            "predictedExits": 0.0,
            "baselineEntries": 0.0,
            "baselineExits": 0.0,
            "hasExits": False,
        }
        for route in NETWORK["routes"]
    }
    station_predictions = []
    total_pred_entries = 0.0
    total_base_entries = 0.0
    total_pred_exits = 0.0
    total_base_exits = 0.0
    exits_partial = False

    board_predictions = {}
    exit_predictions = {}
    if MODEL_ARTIFACT is not None:
        entry_rows = []
        entry_ids = []
        exit_rows = []
        exit_ids = []
        for stop in NETWORK["stops"]:
            series = METRIC_SERIES.get(stop["id"])
            if not series:
                continue
            if series.get("boardings"):
                row = ml_feature_row(
                    series["boardings"], target, cutoff_date, stop, stop["routeId"]
                )
                if row is not None:
                    entry_rows.append(row)
                    entry_ids.append(stop["id"])
            if stop["id"] in EXITS_STATIONS and series.get("alightings"):
                row = ml_feature_row(
                    series["alightings"], target, cutoff_date, stop, stop["routeId"]
                )
                if row is not None:
                    exit_rows.append(row)
                    exit_ids.append(stop["id"])
        if entry_rows:
            values = MODEL_ARTIFACT["entriesModel"].predict(entry_rows)
            board_predictions = {
                stop_id: max(0.0, float(value))
                for stop_id, value in zip(entry_ids, values)
            }
        if exit_rows:
            values = MODEL_ARTIFACT["exitsModel"].predict(exit_rows)
            exit_predictions = {
                stop_id: max(0.0, float(value))
                for stop_id, value in zip(exit_ids, values)
            }

    for stop in NETWORK["stops"]:
        records = DAILY_DEMAND.get(stop["id"])
        if not records:
            continue
        series = METRIC_SERIES.get(stop["id"], {})
        if MODEL_ARTIFACT is not None:
            pred_b = board_predictions.get(stop["id"])
            pred_a = exit_predictions.get(stop["id"])
        else:
            pred_b, _ = predict_metric(records, "boardings", target_weekday, day_type, cutoff)
            pred_a, _ = predict_metric(records, "alightings", target_weekday, day_type, cutoff)
        base_b = series_day_type_mean(series.get("boardings"), day_type, cutoff_date)
        base_a = series_day_type_mean(series.get("alightings"), day_type, cutoff_date)
        if pred_b is None and pred_a is None:
            continue
        if pred_a is None:
            exits_partial = True

        route = route_by_id.get(stop["routeId"], {})
        route_data = route_totals.setdefault(
            stop["routeId"],
            {
                "predictedEntries": 0.0,
                "predictedExits": 0.0,
                "baselineEntries": 0.0,
                "baselineExits": 0.0,
                "hasExits": False,
            },
        )
        if pred_b is not None:
            total_pred_entries += pred_b
            route_data["predictedEntries"] += pred_b
            station_predictions.append(
                {
                    "stopId": stop["id"],
                    "name": stop["name"],
                    "routeId": stop["routeId"],
                    "routeName": route.get("name"),
                    "color": route.get("color"),
                    "predictedEntries": int(round(pred_b)),
                    "predictedExits": int(round(pred_a)) if pred_a is not None else None,
                    "baselineEntries": int(round(base_b)) if base_b is not None else None,
                    "changePct": change_pct(pred_b, base_b),
                    "_predEntries": pred_b,
                }
            )
        if base_b is not None:
            total_base_entries += base_b
            route_data["baselineEntries"] += base_b
        if pred_a is not None:
            total_pred_exits += pred_a
            route_data["predictedExits"] += pred_a
            route_data["hasExits"] = True
        if base_a is not None:
            total_base_exits += base_a
            route_data["baselineExits"] += base_a

    lines = []
    for route in NETWORK["routes"]:
        data = route_totals.get(route["id"], {})
        predicted_entries = data.get("predictedEntries", 0.0)
        baseline_entries = data.get("baselineEntries", 0.0)
        templates = [
            template
            for template in NETWORK["templates"]
            if template["service"] == service and template["routeId"] == route["id"]
        ]
        base_peak = max((template.get("peakOccupancy", 0) for template in templates), default=0)
        capacity = max((template.get("capacity", 0) for template in templates), default=0)
        factor = predicted_entries / baseline_entries if baseline_entries > 0 else 1.0
        peak_occupancy = min(1.0, max(0.0, base_peak * factor))
        predicted_exits = data.get("predictedExits", 0.0) if data.get("hasExits") else None
        lines.append(
            {
                "routeId": route["id"],
                "name": route["name"],
                "shortName": route["shortName"],
                "color": route["color"],
                "category": route["category"],
                "predictedEntries": int(round(predicted_entries)),
                "predictedExits": int(round(predicted_exits)) if predicted_exits is not None else None,
                "changePct": change_pct(predicted_entries, baseline_entries),
                "peakOccupancy": round(peak_occupancy * 100, 1),
                "capacity": capacity,
            }
        )
    lines.sort(key=lambda item: item["peakOccupancy"], reverse=True)
    busiest_line = lines[0] if lines else None

    station_predictions.sort(key=lambda item: item["_predEntries"], reverse=True)
    top_stations = []
    for station in station_predictions[:8]:
        station = dict(station)
        station.pop("_predEntries", None)
        top_stations.append(station)

    result = {
        "date": target.isoformat(),
        "model": MODEL_ARTIFACT["modelName"] if MODEL_ARTIFACT else "heuristic",
        "weekday": WEEKDAY_NAMES[target_weekday],
        "dayType": day_type,
        "service": service,
        "cutoff": cutoff,
        "dataEnd": DATA_END,
        "predicted": {
            "entries": int(round(total_pred_entries)),
            "exits": int(round(total_pred_exits)) if total_pred_exits > 0 else None,
        },
        "baseline": {
            "entries": int(round(total_base_entries)),
            "exits": int(round(total_base_exits)) if total_base_exits > 0 else None,
        },
        "changePct": change_pct(total_pred_entries, total_base_entries),
        "exitsChangePct": change_pct(total_pred_exits, total_base_exits),
        "exitsPartial": exits_partial,
        "peakWindow": "17:00–19:00",
        "busiestLine": {
            "routeId": busiest_line["routeId"],
            "name": busiest_line["name"],
            "peakOccupancy": busiest_line["peakOccupancy"],
        }
        if busiest_line
        else None,
        "lines": lines,
        "topStations": top_stations,
        "method": (
            (
                f"Station entries and exits forecast with the trained {MODEL_ARTIFACT['modelName']} "
                f"model (calendar + station/route + lagged and rolling ridership features), using data up to {cutoff}. "
            )
            if MODEL_ARTIFACT
            else (
                "Station entries and exits forecast from a recency-weighted same-weekday average "
                f"(last 4 occurrences) blended with the recent 24-day {day_type} baseline, using data up to {cutoff}. "
            )
        )
        + "Peak train occupancy scales each line's GTFS timetable load estimate by the predicted-vs-baseline demand ratio.",
    }
    return result


@app.get("/api/network")
def get_network():
    return jsonify(NETWORK)


@app.get("/api/summary")
def get_summary():
    month = request.args.get("month", "")
    if len(month) != 7:
        return jsonify({"error": "month must be YYYY-MM"}), 400
    try:
        datetime.strptime(month, "%Y-%m")
    except ValueError:
        return jsonify({"error": "month must be YYYY-MM"}), 400
    if month in SUMMARY_CACHE:
        return jsonify(SUMMARY_CACHE[month])

    demand = {}
    for stop_id, records in DAILY_DEMAND.items():
        month_records = [record for record in records if record["date"].startswith(month)]
        if not month_records:
            continue
        buckets = {}
        for record in month_records:
            weekday = date.fromisoformat(record["date"]).weekday()
            day_type = "weekend" if weekday >= 5 else "weekday"
            bucket = buckets.setdefault(day_type, {"b": [], "a": []})
            if record["boardings"] is not None:
                bucket["b"].append(record["boardings"])
            if record["alightings"] is not None:
                bucket["a"].append(record["alightings"])
        for day_type, bucket in buckets.items():
            demand.setdefault(stop_id, {})[day_type] = {
                "boardings": int(round(sum(bucket["b"]) / len(bucket["b"])))
                if bucket["b"]
                else None,
                "alightings": int(round(sum(bucket["a"]) / len(bucket["a"])))
                if bucket["a"]
                else None,
            }

    result = {"month": month, "demand": demand}
    SUMMARY_CACHE[month] = result
    return jsonify(result)


@app.get("/api/line/daily/<route_id>")
def get_line_daily(route_id):
    return jsonify({"routeId": route_id, "days": ROUTE_DAILY.get(route_id, [])})


@app.get("/api/forecast/range")
def get_forecast_range():
    raw_start = request.args.get("start")
    if raw_start:
        start = parse_iso_date(raw_start)
        if start is None:
            return jsonify({"error": "start must be YYYY-MM-DD"}), 400
    else:
        start = date.today()
    try:
        days = int(request.args.get("days", 5))
    except ValueError:
        days = 5
    days = max(1, min(5, days))

    forecasts = []
    for offset in range(days):
        target = start + timedelta(days=offset)
        key = target.isoformat()
        if key not in FORECAST_CACHE:
            FORECAST_CACHE[key] = build_prediction(target)
        forecasts.append(FORECAST_CACHE[key])
    return jsonify({"start": start.isoformat(), "days": forecasts})


@app.get("/api/forecast")
def get_forecast():
    raw_date = request.args.get("date")
    if raw_date:
        target = parse_iso_date(raw_date)
        if target is None:
            return jsonify({"error": "date must be YYYY-MM-DD"}), 400
    else:
        target = date.today()
    key = target.isoformat()
    if key not in FORECAST_CACHE:
        FORECAST_CACHE[key] = build_prediction(target)
    return jsonify(FORECAST_CACHE[key])


@app.get("/api/demand")
def get_demand():
    return jsonify(DEMAND)


@app.get("/api/meta")
def get_meta():
    return jsonify(META)


@app.get("/api/model-comparison")
def get_model_comparison():
    if MODEL_COMPARISON is None:
        return jsonify({"error": "model comparison not generated"}), 404
    return jsonify(MODEL_COMPARISON)


@app.get("/api/demand/daily/<stop_id>")
def get_daily_demand(stop_id):
    return jsonify({"stopId": stop_id, "days": DAILY_DEMAND.get(stop_id, [])})


@app.get("/api/trains")
def get_trains():
    try:
        time_sec = parse_time(request.args.get("time"))
    except ValueError:
        return jsonify({"error": "time must be HH:MM[:SS] or seconds since midnight"}), 400
    service = request.args.get("service", "MonFri")
    if service not in SERVICES:
        return jsonify({"error": f"service must be one of {sorted(SERVICES)}"}), 400
    trains = simulate_trains(time_sec % 86400, service)
    return jsonify({"time": time_sec, "service": service, "count": len(trains), "trains": trains})


@app.get("/")
@app.get("/<path:path>")
def serve_frontend(path=""):
    if not DIST_DIR.exists():
        return jsonify({"message": "Frontend not built. Run `npm run dev` in frontend/."})
    if path:
        target = DIST_DIR / path
        if target.exists() and target.is_file():
            response = send_from_directory(DIST_DIR, path)
            if path.startswith("assets/"):
                response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            return response
        if path.startswith("assets/"):
            return jsonify({"error": "asset not found"}), 404
    response = send_from_directory(DIST_DIR, "index.html")
    response.headers["Cache-Control"] = "no-store, max-age=0"
    response.headers["Pragma"] = "no-cache"
    return response


if __name__ == "__main__":
    debug = os.environ.get("FLASK_DEBUG", "").lower() in {"1", "true", "yes"}
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="127.0.0.1", port=port, debug=debug)

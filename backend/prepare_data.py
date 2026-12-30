import io
import json
import math
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

BACKEND_DIR = Path(__file__).resolve().parent
ROOT_DIR = BACKEND_DIR.parent
GTFS_DIR = ROOT_DIR / "gtfs"
DATA_DIR = BACKEND_DIR / "data"
RIDERSHIP_CSV = ROOT_DIR / "rapidrail_2026_daily.csv"
GTFS_URL = "https://api.data.gov.my/gtfs-static/prasarana?category=rapid-rail-kl"
GTFS_FILES = [
    "routes.txt",
    "trips.txt",
    "stops.txt",
    "stop_times.txt",
    "shapes.txt",
    "frequencies.txt",
]
ROUTE_COLORS = {
    "AG": "#F28C28",
    "PH": "#75404A",
    "KJ": "#E94B91",
    "KGL": "#087A45",
    "PYL": "#F2D21B",
    "MR": "#8BC34A",
    "BRT": "#176B45",
    "SA": "#63B9E8",
}
CAPACITY_BY_CATEGORY = {"LRT": 600, "MRT": 800, "MRL": 300, "BRT": 80}


def hour_demand_weight(hour):
    if 6 <= hour < 9:
        return 2.2
    if 9 <= hour < 16:
        return 0.75
    if 16 <= hour < 19:
        return 2.6
    if 19 <= hour < 22:
        return 0.75
    return 0.25


def ensure_gtfs():
    if all((GTFS_DIR / name).exists() for name in GTFS_FILES):
        return
    GTFS_DIR.mkdir(exist_ok=True)
    req = urllib.request.Request(GTFS_URL, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        payload = resp.read()
    with zipfile.ZipFile(io.BytesIO(payload)) as zf:
        members = [
            m
            for m in zf.namelist()
            if not m.startswith("__MACOSX/") and not Path(m).name.startswith("._")
        ]
        zf.extractall(GTFS_DIR, members=members)


def read_gtfs(name):
    df = pd.read_csv(GTFS_DIR / name, dtype=str)
    return df.fillna("")


def norm_stop_id(series):
    s = series.astype("string").str.strip().str.upper()
    s = s.str.replace(r"^KG18$", "KG18A", regex=True)
    s = s.str.replace(r"^PYL(?=\d)", "PY", regex=True)
    s = s.str.replace(r"^([A-Z]+)0*(\d)", r"\1\2", regex=True)
    return s


def parse_clock(value):
    h, m, s = (int(part) for part in value.split(":"))
    return h * 3600 + m * 60 + s


def build_network():
    routes = read_gtfs("routes.txt")
    trips = read_gtfs("trips.txt")
    stops = read_gtfs("stops.txt")
    stop_times = read_gtfs("stop_times.txt")
    shapes = read_gtfs("shapes.txt")
    frequencies = read_gtfs("frequencies.txt")

    stops["stop_lat"] = stops["stop_lat"].astype(float)
    stops["stop_lon"] = stops["stop_lon"].astype(float)
    stops["key"] = norm_stop_id(stops["stop_id"])
    stops["route_id"] = stops["route_id"].replace({"MRT": "KGL"})

    shape_points = {}
    shape_cum = {}
    shapes["shape_pt_lat"] = shapes["shape_pt_lat"].astype(float)
    shapes["shape_pt_lon"] = shapes["shape_pt_lon"].astype(float)
    shapes["shape_pt_sequence"] = shapes["shape_pt_sequence"].astype(int)
    for shape_id, group in shapes.sort_values(["shape_id", "shape_pt_sequence"]).groupby("shape_id"):
        points = [
            [round(float(lon), 6), round(float(lat), 6)]
            for lon, lat in zip(group["shape_pt_lon"], group["shape_pt_lat"])
        ]
        cumulative = [0.0]
        for (lon1, lat1), (lon2, lat2) in zip(points, points[1:]):
            cumulative.append(cumulative[-1] + math.hypot(lon2 - lon1, lat2 - lat1))
        shape_points[shape_id] = points
        shape_cum[shape_id] = cumulative

    stop_coords = {
        row.stop_id: (float(row.stop_lat), float(row.stop_lon))
        for row in stops.itertuples(index=False)
    }

    def project_stop(shape_id, stop_id):
        lat, lon = stop_coords[stop_id]
        points = shape_points[shape_id]
        cumulative = shape_cum[shape_id]
        best_index = min(
            range(len(points)),
            key=lambda i: (points[i][0] - lon) ** 2 + (points[i][1] - lat) ** 2,
        )
        total = cumulative[-1] or 1.0
        return cumulative[best_index] / total

    trip_shape = dict(zip(trips["trip_id"], trips["shape_id"]))

    st = stop_times.copy()
    st["stop_sequence"] = st["stop_sequence"].astype(int)
    st["departure_sec"] = st["departure_time"].map(parse_clock)
    st["arrival_sec"] = st["arrival_time"].map(parse_clock)
    st = st.sort_values(["trip_id", "stop_sequence"])

    trip_meta = {}
    for trip_id, group in st.groupby("trip_id", sort=False):
        shape_id = trip_shape.get(trip_id)
        if shape_id not in shape_points:
            continue
        first = group.iloc[0]
        last = group.iloc[-1]
        first_departure = int(first["departure_sec"])
        duration = int(last["arrival_sec"] - first_departure)
        if duration <= 0:
            continue

        raw_stops = []
        for row in group.itertuples(index=False):
            if row.stop_id not in stop_coords:
                continue
            raw_stops.append(
                (
                    row.stop_id,
                    int(row.departure_sec) - first_departure,
                    int(row.arrival_sec) - first_departure,
                    project_stop(shape_id, row.stop_id),
                )
            )
        if len(raw_stops) < 2:
            continue

        first_pos = raw_stops[0][3]
        last_pos = raw_stops[-1][3]
        span = last_pos - first_pos if last_pos > first_pos else 1.0
        stop_list = []
        prev_pos = 0.0
        prev_t = 0.0
        for index, (stop_id, dep_offset, arr_offset, raw_pos) in enumerate(raw_stops):
            pos = min(1.0, max(0.0, (raw_pos - first_pos) / span))
            pos = max(pos, prev_pos)
            prev_pos = pos
            if index == 0:
                offset = 0
            elif index == len(raw_stops) - 1:
                offset = duration
            else:
                offset = max(dep_offset, int(prev_t))
            prev_t = offset
            stop_list.append(
                {"stopId": stop_id, "t": max(0, offset), "pos": round(pos, 4)}
            )

        trip_meta[trip_id] = {
            "duration": duration,
            "firstStop": first["stop_id"],
            "lastStop": last["stop_id"],
            "stops": stop_list,
        }

    freq_windows = {}
    for trip_id, group in frequencies.groupby("trip_id", sort=True):
        windows = []
        for row in group.itertuples(index=False):
            windows.append(
                [
                    parse_clock(row.start_time),
                    parse_clock(row.end_time),
                    int(row.headway_secs),
                ]
            )
        freq_windows[trip_id] = sorted(windows)

    templates = []
    for row in trips.itertuples(index=False):
        meta = trip_meta.get(row.trip_id)
        windows = freq_windows.get(row.trip_id)
        if not meta or not windows or row.shape_id not in shape_points:
            continue
        templates.append(
            {
                "tripId": row.trip_id,
                "routeId": row.route_id,
                "service": row.service_id,
                "direction": int(row.direction_id),
                "shapeId": row.shape_id,
                "headsign": row.trip_headsign,
                "duration": meta["duration"],
                "firstStop": meta["firstStop"],
                "lastStop": meta["lastStop"],
                "windows": windows,
                "stops": meta["stops"],
            }
        )

    routes_out = []
    for row in routes.itertuples(index=False):
        route_shape_ids = sorted(
            {t["shapeId"] for t in templates if t["routeId"] == row.route_id}
        )
        routes_out.append(
            {
                "id": row.route_id,
                "shortName": row.route_short_name,
                "name": row.route_long_name,
                "description": row.route_desc,
                "color": ROUTE_COLORS.get(row.route_id, f"#{row.route_color}"),
                "category": row.category,
                "shapes": {sid: shape_points[sid] for sid in route_shape_ids if sid in shape_points},
            }
        )

    stops_out = [
        {
            "id": row.stop_id,
            "key": row.key,
            "name": row.stop_name,
            "routeId": row.route_id,
            "lat": round(float(row.stop_lat), 6),
            "lon": round(float(row.stop_lon), 6),
        }
        for row in stops.itertuples(index=False)
        if row.status == "valid" or row.status == ""
    ]

    return {
        "routes": routes_out,
        "stops": stops_out,
        "templates": templates,
    }


def build_demand():
    stops = read_gtfs("stops.txt")
    stops["key"] = norm_stop_id(stops["stop_id"])
    key_to_stop = dict(zip(stops["key"], stops["stop_id"]))

    daily_parts = []
    for chunk in pd.read_csv(
        RIDERSHIP_CSV,
        usecols=["origin", "destination", "date", "ridership"],
        dtype={"origin": "string", "destination": "string", "ridership": "int64"},
        parse_dates=["date"],
        chunksize=1_000_000,
    ):
        origin_key = norm_stop_id(chunk["origin"].str.split(":", n=1).str[0])
        dest_key = norm_stop_id(chunk["destination"].str.split(":", n=1).str[0])
        from_station = origin_key != "A0"
        to_station = dest_key != "A0"

        boards_mask = from_station & ~to_station
        boards = (
            chunk.loc[boards_mask, ["date", "ridership"]]
            .assign(key=origin_key[boards_mask])
            .groupby(["key", "date"], as_index=False)["ridership"].sum()
            .rename(columns={"ridership": "boardings"})
        )
        alights_mask = ~from_station & to_station
        alights = (
            chunk.loc[alights_mask, ["date", "ridership"]]
            .assign(key=dest_key[alights_mask])
            .groupby(["key", "date"], as_index=False)["ridership"].sum()
            .rename(columns={"ridership": "alightings"})
        )
        daily_parts.append(boards.merge(alights, on=["key", "date"], how="outer"))

    daily = pd.concat(daily_parts, ignore_index=True)
    daily = daily.groupby(["key", "date"], as_index=False)[["boardings", "alightings"]].sum(min_count=1)
    daily["weekend"] = daily["date"].dt.day_of_week >= 5
    daily["dayType"] = np.where(daily["weekend"], "weekend", "weekday")

    summary = daily.groupby(["key", "dayType"], as_index=False)[["boardings", "alightings"]].mean()

    def clean_avg(value):
        return None if pd.isna(value) else int(round(value))

    demand = {}
    for row in summary.itertuples(index=False):
        stop_id = key_to_stop.get(row.key)
        if stop_id is None:
            continue
        demand.setdefault(stop_id, {})[row.dayType] = {
            "boardings": clean_avg(row.boardings),
            "alightings": clean_avg(row.alightings),
        }

    daily["stop_id"] = daily["key"].map(key_to_stop)
    daily_out = (
        daily.loc[daily["stop_id"].notna(), ["stop_id", "date", "boardings", "alightings"]]
        .sort_values(["stop_id", "date"])
        .reset_index(drop=True)
    )
    daily_out["date"] = daily_out["date"].dt.strftime("%Y-%m-%d")
    daily_out["boardings"] = daily_out["boardings"].astype("Int64")
    daily_out["alightings"] = daily_out["alightings"].astype("Int64")
    return demand, daily_out


def attach_profiles(network, demand):
    route_categories = {route["id"]: route["category"] for route in network["routes"]}
    for template in network["templates"]:
        capacity = CAPACITY_BY_CATEGORY.get(
            route_categories.get(template["routeId"]), 600
        )
        template["capacity"] = capacity
        template["peakOccupancy"] = 0.0

        stops = template["stops"]
        n = len(stops)
        if n < 2:
            template["loadProfile"] = []
            continue
        day_type = "weekday" if template["service"] == "MonFri" else "weekend"
        entries = []
        exits = []
        for stop in stops:
            stats = demand.get(stop["stopId"], {}).get(day_type, {})
            entries.append(max(0, stats.get("boardings") or 0))
            exits.append(max(0, stats.get("alightings") or 0))

        total_entries = sum(entries)
        if total_entries <= 0:
            template["loadProfile"] = [0.0] * (n - 1)
            continue
        if sum(exits) < 0.5 * total_entries:
            exits = entries[:]
        total_exits = sum(exits) or 1

        board_share = [value / total_entries for value in entries]
        exit_share = [value / total_exits for value in exits]
        segment_loads = [0.0] * (n - 1)

        for origin in range(n - 1):
            later = exit_share[origin + 1 :]
            later_total = sum(later)
            if later_total <= 0:
                weights = [1.0 / (n - 1 - origin)] * (n - 1 - origin)
            else:
                weights = [value / later_total for value in later]
            for offset, weight in enumerate(weights):
                flow = board_share[origin] * weight
                if flow <= 0:
                    continue
                end_segment = min(n - 2, origin + offset)
                for segment in range(origin, end_segment + 1):
                    segment_loads[segment] += flow

        departures = []
        for start, end, headway in template["windows"]:
            if headway <= 0:
                continue
            count = math.ceil((end - start) / headway)
            for k in range(count):
                departure = start + k * headway
                if departure >= end:
                    break
                departures.append(departure)
        if not departures:
            template["loadProfile"] = [0.0] * (n - 1)
            continue

        weights = [
            hour_demand_weight((departure % 86400) / 3600) for departure in departures
        ]
        mean_weight = sum(weights) / len(weights) or 1.0
        peak_multiplier = max(weights) / mean_weight
        avg_board_per_train = total_entries * 0.5 / len(departures)
        peak_fraction = max(segment_loads) or 1.0
        peak_load = peak_fraction * avg_board_per_train * peak_multiplier
        template["peakOccupancy"] = round(min(1.0, peak_load / capacity), 4)
        template["loadProfile"] = [
            round(value / peak_fraction, 4) for value in segment_loads
        ]


def build_meta(daily):
    calendar = read_gtfs("calendar.txt")
    calendar_start = pd.to_datetime(calendar["start_date"], format="%Y%m%d").min()
    calendar_end = pd.to_datetime(calendar["end_date"], format="%Y%m%d").max()
    dates = pd.to_datetime(daily["date"])
    return {
        "ridership_source": "Rapid Rail daily ridership (data.gov.my)",
        "ridership_start": dates.min().strftime("%Y-%m-%d"),
        "ridership_end": dates.max().strftime("%Y-%m-%d"),
        "ridership_days": int(dates.dt.date.nunique()),
        "gtfs_source": "data.gov.my GTFS static · prasarana / rapid-rail-kl",
        "gtfs_calendar_start": calendar_start.strftime("%Y-%m-%d"),
        "gtfs_calendar_end": calendar_end.strftime("%Y-%m-%d"),
    }


def main():
    ensure_gtfs()
    DATA_DIR.mkdir(exist_ok=True)
    network = build_network()
    demand, daily = build_demand()
    attach_profiles(network, demand)
    meta = build_meta(daily)

    (DATA_DIR / "network.json").write_text(
        json.dumps(network, separators=(",", ":")), encoding="utf-8"
    )
    (DATA_DIR / "demand.json").write_text(
        json.dumps(demand, separators=(",", ":")), encoding="utf-8"
    )
    daily.to_csv(DATA_DIR / "daily_demand.csv", index=False)
    (DATA_DIR / "meta.json").write_text(
        json.dumps(meta, separators=(",", ":")), encoding="utf-8"
    )

    print(
        f"network.json: {len(network['routes'])} routes, "
        f"{len(network['stops'])} stops, {len(network['templates'])} trip templates"
    )
    print(f"demand.json: {len(demand)} stations, daily_demand.csv: {len(daily)} station-days")


if __name__ == "__main__":
    main()

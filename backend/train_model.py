import json
from datetime import datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

BACKEND_DIR = Path(__file__).resolve().parent
DATA_DIR = BACKEND_DIR / "data"
DAILY_CSV = DATA_DIR / "daily_demand.csv"
NETWORK_JSON = DATA_DIR / "network.json"
OUTPUT_JSON = DATA_DIR / "model_comparison.json"
ARTIFACT_PATH = DATA_DIR / "model_artifacts.joblib"


def make_model(categorical):
    return HistGradientBoostingRegressor(
        learning_rate=0.05,
        max_iter=250,
        max_leaf_nodes=31,
        min_samples_leaf=20,
        l2_regularization=1.0,
        categorical_features=categorical,
        random_state=42,
        early_stopping=True,
        validation_fraction=0.1,
        n_iter_no_change=15,
    )

TEST_DAYS = 28
FEATURE_COLS = [
    "dow",
    "day",
    "month",
    "doy",
    "week",
    "is_weekend",
    "sin_doy",
    "cos_doy",
    "stop_code",
    "route_code",
    "lag1",
    "lag7",
    "lag14",
    "lag21",
    "lag28",
    "mean7",
    "mean14",
    "mean28",
    "daytype24",
    "same_wd_w",
    "expanding",
]


def weighted_same_weekday(frame):
    weights = {"lag7": 4.0, "lag14": 3.0, "lag21": 2.0, "lag28": 1.0}
    numerator = sum(frame[col] * weight for col, weight in weights.items())
    denominator = sum(frame[col].notna() * weight for col, weight in weights.items())
    return numerator / denominator.replace(0, np.nan)


def build_metric_frame(base, metric):
    frame = base.sort_values(["stop_id", "date"]).copy()
    group = frame.groupby("stop_id", sort=False)[metric]

    for lag in (1, 7, 14, 21, 28):
        frame[f"lag{lag}"] = group.shift(lag)

    frame["same_wd_w"] = weighted_same_weekday(frame)
    frame["daytype24"] = frame.groupby(["stop_id", "is_weekend"], sort=False)[
        metric
    ].transform(lambda values: values.shift(1).rolling(24, min_periods=1).mean())

    for window in (7, 14, 28):
        frame[f"mean{window}"] = group.transform(
            lambda values, w=window: values.shift(1).rolling(w, min_periods=1).mean()
        )

    frame["expanding"] = group.transform(
        lambda values: values.shift(1).expanding(min_periods=1).mean()
    )
    frame = frame.dropna(subset=[metric])
    return frame


def evaluate(actual, predicted):
    actual = np.asarray(actual, dtype=float)
    predicted = np.asarray(predicted, dtype=float)
    errors = actual - predicted
    non_zero = actual > 0
    return {
        "mae": round(float(mean_absolute_error(actual, predicted)), 2),
        "rmse": round(float(np.sqrt(mean_squared_error(actual, predicted))), 2),
        "mape": round(float(np.mean(np.abs(errors[non_zero]) / actual[non_zero]) * 100), 2),
        "wape": round(float(np.sum(np.abs(errors)) / np.sum(actual) * 100), 2),
        "r2": round(float(r2_score(actual, predicted)), 4),
    }


def run_metric(frame, metric, test_start, feature_cols):
    train = frame[frame["date"] < test_start].dropna(
        subset=["same_wd_w", "daytype24"] + feature_cols
    )
    test = frame[frame["date"] >= test_start].copy()

    baseline_pred = (
        0.65 * test["same_wd_w"].fillna(test["daytype24"])
        + 0.35 * test["daytype24"].fillna(test["same_wd_w"])
    )
    baseline_pred = baseline_pred.clip(lower=0)

    categorical = [
        feature_cols.index("stop_code"),
        feature_cols.index("route_code"),
    ]
    model = make_model(categorical)
    model.fit(train[feature_cols].to_numpy(dtype=float), train[metric].to_numpy())
    ml_pred = model.predict(test[feature_cols].to_numpy(dtype=float))
    ml_pred = np.clip(ml_pred, 0, None)

    actual = test[metric].to_numpy(dtype=float)
    heuristic_metrics = evaluate(actual, baseline_pred.to_numpy())
    ml_metrics = evaluate(actual, ml_pred)

    improvement = {}
    for key in ("mae", "rmse", "mape", "wape"):
        base_value = heuristic_metrics[key]
        ml_value = ml_metrics[key]
        improvement[key] = (
            round((base_value - ml_value) / base_value * 100, 1) if base_value else None
        )

    test = test.assign(
        heuristic=baseline_pred.to_numpy(),
        ml=ml_pred,
        actual=actual,
    )
    daily = (
        test.groupby("date")[["actual", "heuristic", "ml"]]
        .sum()
        .sort_index()
    )

    return {
        "metrics": {
            "heuristic": heuristic_metrics,
            "ml": ml_metrics,
            "improvementPct": improvement,
        },
        "trainRows": int(len(train)),
        "testRows": int(len(test)),
        "networkDaily": {
            "dates": [d.strftime("%Y-%m-%d") for d in daily.index],
            "actual": [round(float(v), 2) for v in daily["actual"]],
            "heuristic": [round(float(v), 2) for v in daily["heuristic"]],
            "ml": [round(float(v), 2) for v in daily["ml"]],
        },
    }


def main():
    daily = pd.read_csv(DAILY_CSV, parse_dates=["date"], dtype={"stop_id": str})
    network = json.loads(NETWORK_JSON.read_text(encoding="utf-8"))
    routes = {stop["id"]: stop["routeId"] for stop in network["stops"]}
    daily["route_id"] = daily["stop_id"].map(routes).fillna("UNKNOWN")

    daily = daily.sort_values(["stop_id", "date"]).reset_index(drop=True)
    daily["dow"] = daily["date"].dt.day_of_week
    daily["day"] = daily["date"].dt.day
    daily["month"] = daily["date"].dt.month
    daily["doy"] = daily["date"].dt.day_of_year
    daily["week"] = daily["doy"] // 7
    daily["is_weekend"] = (daily["dow"] >= 5).astype(int)
    daily["sin_doy"] = np.sin(2 * np.pi * daily["doy"] / 365)
    daily["cos_doy"] = np.cos(2 * np.pi * daily["doy"] / 365)
    daily["stop_code"] = pd.Categorical(
        daily["stop_id"], categories=sorted(daily["stop_id"].unique())
    ).codes
    daily["route_code"] = pd.Categorical(
        daily["route_id"], categories=sorted(daily["route_id"].unique())
    ).codes

    dates = sorted(daily["date"].unique())
    test_start = pd.Timestamp(dates[-TEST_DAYS])
    train_start = pd.Timestamp(dates[0])
    test_end = pd.Timestamp(dates[-1])

    entries_frame = build_metric_frame(daily, "boardings")
    entries_result = run_metric(entries_frame, "boardings", test_start, FEATURE_COLS)

    exits_base = daily[daily["alightings"].notna()].copy()
    exits_frame = build_metric_frame(exits_base, "alightings")
    exits_result = run_metric(exits_frame, "alightings", test_start, FEATURE_COLS)

    station_categories = sorted(daily["stop_id"].unique().tolist())
    route_categories = sorted(daily["route_id"].unique().tolist())
    station_to_code = {value: index for index, value in enumerate(station_categories)}
    route_to_code = {value: index for index, value in enumerate(route_categories)}
    exits_station_ids = sorted(exits_base["stop_id"].unique().tolist())

    def train_production(frame, metric):
        data = frame.dropna(subset=["same_wd_w", "daytype24"] + FEATURE_COLS)
        model = make_model(
            [FEATURE_COLS.index("stop_code"), FEATURE_COLS.index("route_code")]
        )
        model.fit(data[FEATURE_COLS].to_numpy(dtype=float), data[metric].to_numpy())
        return model, int(len(data))

    entries_model, entries_rows = train_production(entries_frame, "boardings")
    exits_model, exits_rows = train_production(exits_frame, "alightings")
    joblib.dump(
        {
            "modelName": "HistGradientBoostingRegressor",
            "featureCols": FEATURE_COLS,
            "stationCodes": station_to_code,
            "routeCodes": route_to_code,
            "exitsStationIds": exits_station_ids,
            "entriesModel": entries_model,
            "exitsModel": exits_model,
            "trainedUntil": test_end.strftime("%Y-%m-%d"),
        },
        ARTIFACT_PATH,
        compress=3,
    )

    output = {
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "model": {
            "name": "HistGradientBoostingRegressor",
            "targets": ["station entries", "station exits"],
            "learningRate": 0.05,
            "maxIter": 250,
            "features": FEATURE_COLS,
        },
        "trainPeriod": {
            "start": train_start.strftime("%Y-%m-%d"),
            "end": (test_start - pd.Timedelta(days=1)).strftime("%Y-%m-%d"),
        },
        "testPeriod": {
            "start": test_start.strftime("%Y-%m-%d"),
            "end": test_end.strftime("%Y-%m-%d"),
            "days": TEST_DAYS,
        },
        "heuristic": {
            "formula": "0.65 * recency-weighted same-weekday mean (lags 7/14/21/28, weights 4/3/2/1) + 0.35 * last-24-day-type mean",
        },
        "entries": entries_result,
        "exits": exits_result,
        "notes": [
            "Evaluated day-ahead on the last 28 days of available data (2026-12-01 to 2026-12-28).",
            "Both models use only data before each evaluated date for features; station exits are evaluated only for stations that report exits.",
            "ML model features include calendar seasonality, station/route categoricals, lagged values, recent rolling means and same-weekday recency averages.",
        ],
    }
    OUTPUT_JSON.write_text(json.dumps(output, separators=(",", ":")), encoding="utf-8")

    for key in ("entries", "exits"):
        result = output[key]
        print(f"--- {key} (train {result['trainRows']}, test {result['testRows']}) ---")
        print("heuristic:", result["metrics"]["heuristic"])
        print("ml       :", result["metrics"]["ml"])
        print("improve  :", result["metrics"]["improvementPct"])

    print(
        f"production model trained on {entries_rows} entry rows and {exits_rows} exit rows "
        f"through {test_end.strftime('%Y-%m-%d')} -> {ARTIFACT_PATH.name}"
    )


if __name__ == "__main__":
    main()

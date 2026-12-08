"""Map-aware GeoAI with validated, allowlisted product queries."""
import re
import sys
from html import escape
from calendar import monthrange
from collections import defaultdict
from datetime import date, timedelta
from typing import Annotated, Literal, get_args

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from .analytics_routes import (HAZARD_METRICS, PROFILE_FIELDS, anomaly_frequency, archived_fires, climate_series,
                               detection_series, historical_series, indicator_series, observation_rows, profile_values, published_anomalies)
from .environment_routes import (DATA_ERRORS, climatology, communes, iso_time, live_weather, local_research_forecasts,
                                 near_real_time_fires, research_forecasts, utc_now)
from .geoai_context import comparison_view, drainage_action, language, methodology_answer
from .geoai_intent import FOLLOW_UP, MONTHS, canonical, classify, matches, names_in, resolve_period
from .geoai_intelligence import general_question, general_answer, rewrite_question
from .geoai_intelligence import conversation_mode, science_response
from .geoai_research import research_answer
from .geoai_intelligence import DOMAIN
from .geoai_intelligence import semantic_conversation_mode, friendly_response
from .geoai_intelligence import prepare_multilingual_question
from .geoai_planner import create_plan
from .geoai_insights import visual_from_result, ambiguous_location
from .geoai_dashboard import describe as describe_dashboard_actions
from .geoai_temporal import capabilities, shortcut as dashboard_shortcut, resolve as resolve_dashboard_actions, filter_legacy as filter_legacy_dates
from .geoai_provider import complete, configuration, explain, provider_status
from .hazard_routes import fetch_rows, hazard_alerts
from .historical_layers import ROOT, coldwave_indicators, heatwave_exposure, wildfire_fwi_history
from .weather_products import CONDITIONS, MOROCCO
from .scientific_archive import ANOMALY_END, ANOMALY_START, records_between

# The assistant can also run standalone. Reuse its normalizer and documented retrieval.
sys.path.insert(0, str(ROOT))
from ai_assistant.data_queries import normalize
from ai_assistant.retrieval import is_scientific_question, load_documents, search

router = APIRouter(prefix="/api/environment", tags=["GeoAI"])

Intent = Literal["weather", "profile", "climate", "heat_history", "cold_history", "fwi_history",
                 "heat_forecast", "cold_forecast", "fwi_forecast", "fire_archive", "fire_recent", "alerts", "flood", "anomalies"]
Metric = Literal["temperature", "precipitation", "humidity", "wind", "population", "density", "area",
                 "vegetation", "elevation", "slope", "drainage", "river_length", "river_reaches"]
LAYERS = {
    "rivers": ("MERIT rivers", "river network|merit rivers|merit drainage|rivers|drainage layer|drainage network|merit layer"),
    "communes": ("Commune boundaries", "commune boundaries"),
    "population": ("Population", "population"),
    "historic-rainfall": ("Historical rainfall total", "historical rainfall|historic rainfall|rainfall history"),
    "historic-temperature": ("Historical mean temperature", "historical temperature|historic temperature|temperature history"),
    "historic-humidity": ("Historical mean humidity", "historical humidity|humidity history"),
    "historic-wind": ("Historical mean wind speed", "historical wind|historic wind|wind history"),
    "weather-anomalies": ("Statistical anomaly day share", "weather anomalies|anomaly days|anomaly map"),
    "weather-anomaly-score": ("Lowest anomaly score", "anomaly scores?|isolation forest"),
    "population-density": ("Population density", "population density|density"),
    "dem": ("Elevation raster", "elevation raster|terrain|dem"),
    "slope-raster": ("Slope raster", "slope raster|slope"),
    "tree-cover": ("Tree cover", "tree cover|forest cover"),
    "vegetation": ("Vegetation cover", "vegetation|vegetation cover"),
    "land-cover": ("Urban land cover", "land cover|urban land cover"),
    "drainage-density": ("Drainage density", "drainage density"),
    "river-distance-raster": ("River distance raster", "river distance|distance to rivers"),
    "stream-order": ("Maximum stream order", "stream order"),
    "mfd-raster": ("Upstream contributing area", "mfd|flow accumulation|upstream contributing area"),
    "watersheds": ("Watershed boundaries", "watershed|watersheds"),
    "infrastructure": ("Critical facilities", "facilities|critical infrastructure|infrastructure|hospitals"),
    "wildfire-observations": ("Historical thermal detections", "historical fires|historical wildfire|fire archive|archived detections"),
    "firms": ("Recent thermal detections", "live fires|recent fires|firms|recent detections|thermal detections"),
    "fwi-history": ("Historical mean FWI", "historical fwi|fwi history|wildfire baseline"),
    "heatwave": ("Heatwave exposure", "heatwave|heat wave|heatwave exposure"),
    "coldwave": ("Historical cold-wave days", "cold wave|coldwave|cold wave days"),
}
HISTORY_PRODUCTS = {
    "heat_history": (heatwave_exposure, "heatwave_days", "heatwave days"),
    "cold_history": (coldwave_indicators, "coldwave_days", "cold-wave days"),
    "fwi_history": (wildfire_fwi_history, "fwi_mean", "mean FWI"),
}
CLIMATE_FIELDS = {
    "temperature": ("temperature_mean_c", "temperature", "°C"),
    "precipitation": ("precipitation_mean_monthly_mm", "rainfall", "mm"),
    "humidity": ("humidity_mean_pct", "humidity", "%"),
    "wind": ("wind_mean_kmh", "wind speed", "km/h"),
}


class Viewport(BaseModel):
    west: float = Field(ge=-540, le=540)
    south: float = Field(ge=-90, le=90)
    east: float = Field(ge=-540, le=540)
    north: float = Field(ge=-90, le=90)


class ChartContext(BaseModel):
    product: Literal["climate", "observations", "anomalies", "indicators", "detections", "forecast", "fwi", "thermal"]
    measure: str = Field(max_length=60)
    commune_codes: list[str] = Field(max_length=5)
    period: Literal["daily", "monthly", "seasonal", "annual", "24", "72"] | None = None
    start: date | None = None
    end: date | None = None
    scope: Literal["selected", "regional"] = "selected"
    display: Literal["series", "heatmap", "distribution"] = "series"
    source: str | None = Field(default=None, max_length=120)
    version: str | None = Field(default=None, max_length=120)


Workspace = Literal["climate", "history", "comparisons", "anomalies", "hazards", "operations"]


class PendingAction(BaseModel):
    type: Literal["select_commune", "show_layer", "hide_layer", "set_period", "show_chart", "open_workspace"]
    commune_code: str | None = Field(default=None, max_length=24)
    layer_id: str | None = Field(default=None, max_length=45)
    start: date | None = None
    end: date | None = None
    product: str | None = Field(default=None, max_length=20)
    measure: str | None = Field(default=None, max_length=60)
    view: Literal["analytics", "map"] | None = None
    workspace: Workspace | None = None
    compare_communes: list[str] | None = Field(default=None, max_length=4)
    period: Literal["daily", "monthly", "seasonal", "annual"] | None = None
    regional: bool | None = None


class ConversationContext(BaseModel):
    intent: Intent | Literal["risk", "map_selection", "chart_selection", "hydrology"] | None = None
    focus_result: bool = False
    risk_hazard: Literal["flood", "wildfire", "heatwave", "coldwave"] | None = None
    metric: Metric | None = None
    last_metric: Metric | None = None
    commune_codes: list[str] = Field(default_factory=list, max_length=5)
    referenced_communes: list[str] = Field(default_factory=list, max_length=5)
    recent_communes: list[str] = Field(default_factory=list, max_length=8)
    start: date | None = None
    end: date | None = None
    hours: Literal[24, 72] | None = None
    last_start: date | None = None
    last_end: date | None = None
    chart: ChartContext | None = None
    pending: Literal["needs_commune", "needs_metric", "needs_period", "needs_hazard"] | None = None
    deferred_actions: list[PendingAction] = Field(default_factory=list, max_length=8)
    remaining_requests: list[Annotated[str, Field(max_length=500)]] = Field(default_factory=list, max_length=6)



class ChatTurn(BaseModel):
    user: str = Field(max_length=500)
    assistant: str = Field(max_length=1500)


class MapQuestion(BaseModel):
    history: list[ChatTurn] = Field(
        default_factory=list, max_length=12
    )

    question: str = Field(min_length=1, max_length=500)
    preferred_language: Literal["fr", "en"] | None = None
    commune_code: str | None = Field(default=None, max_length=24)
    selected_commune_code: str | None = Field(default=None, max_length=24)
    dashboard_flood_open: bool = False
    layers: list[str] = Field(default_factory=list, max_length=50)
    bounds: Viewport | None = None
    start_date: date | None = None
    end_date: date | None = None
    context: ConversationContext | None = None
    chart: ChartContext | None = None


def answer(text, status="ok", **metadata):
    return {"status": status, "answer": text, **metadata}


def visible_communes(bounds, locations):
    if not bounds:
        return []
    return [row["name"] for row in locations.values()
            if bounds.west <= float(row["longitude"]) <= bounds.east
            and bounds.south <= float(row["latitude"]) <= bounds.north]


def map_request(text, codes, start, end, active_layers):
    hiding = matches(text, "hide|disable|remove|turn off")
    if not hiding and not matches(text, "show|display|activate|enable|turn on|select|open|zoom|focus|set|adjust|change"):
        return None
    if matches(text, "period|date range|filter dates"):
        if not start or not end:
            return answer("Which period should I display?", status="needs_period")
        return answer(f"Set the selected period to {start:%d %b %Y}–{end:%d %b %Y}.",
                      actions=[{"type": "set_period", "start": start, "end": end}])
    if matches(text, "flood forecast|flood predictions|flood susceptibility"):
        return answer("There is no validated flood prediction layer for the monitored communes yet.", status="missing")
    candidate = sorted(((label, key) for key, (label, pattern) in LAYERS.items() if matches(text, pattern)),
                       key=lambda item: len(item[0]), reverse=True)
    if candidate and (hiding or matches(text, "layers?|overlays?|map|display|activate|enable|turn on") or
                      re.fullmatch(r"(?:show|open) (?:the )?.{2,46}", text) and not codes):
        label, key = candidate[0]
        action = "hide_layer" if hiding else "show_layer"
        actions = [{"type": action, "layer_id": key}]
        if start and not hiding:
            actions.append({"type": "set_period", "start": start, "end": end})
        return answer(f"{'Hide' if hiding else 'Show'} **{label}** in Explore Map.", actions=actions)
    if matches(text, "layers|overlays|available layers"):
        return layer_list(active_layers)
    if codes and matches(text, "select|zoom|focus|open|map"):
        return answer("Open the selected commune in Explore Map.", actions=[{"type": "select_commune", "commune_code": codes[0]}])
    return None


def layer_list(active):
    labels = [label for key, (label, _) in LAYERS.items() if key in active]
    shown = "Currently active · " + ", ".join(labels) + ".\n" if labels else ""
    return answer(shown + "Available layers include commune boundaries, terrain, land cover, population, watersheds, rivers, thermal detections and historical hazard indicators. You can ask me to show one.")


def values_text(values):
    return " · ".join(f"{label} {render(value, unit)}" for label, value, unit in values if value is not None)


def render(value, unit):
    return f"{value:,.2f}".rstrip("0").rstrip(".") + (f" {unit}" if unit else "")


def summarize_weather(location, metric, start, end, hours, now):
    name = location["name"]
    code = location["code"]
    if start and start < now.astimezone(MOROCCO).date():
        if end >= now.astimezone(MOROCCO).date():
            return answer(f"{name} · Choose a past period or a forecast period.", status="needs_period")
        output = observation_rows(code, start, end)
        groups = {}
        for row in output:
            groups.setdefault((row.get("source"), row.get("source_version")), []).append(row)
        if not groups:
            return answer(f"{name} · No daily weather observations for that period.", status="missing")
        field, unit = {"temperature": ("temperature_mean_c", "°C"), "precipitation": ("rainfall_mm", "mm"),
                       "humidity": ("humidity_pct", "%"), "wind": ("wind_speed_kmh", "km/h")}[metric or "temperature"]
        labels = []
        for (source, version), rows in sorted(groups.items(), key=str):
            values = {row["observation_date"]: row[field] for row in rows if row.get(field) is not None}
            if values:
                value = sum(values.values()) if metric == "precipitation" else sum(values.values()) / len(values)
                label = "Recorded rainfall" if metric == "precipitation" else f"Mean {metric or 'temperature'}"
                labels.append(f"{label} {render(value, unit)} across {len(values)} of {(end-start).days+1} days ({source}, {version})")
        if not labels:
            return answer(f"{name} · No measurements for that variable and period.", status="missing")
        return answer(f"{name} · {start:%d %b}–{end:%d %b %Y}\n" + "\n".join(labels))

    data = live_weather(code)
    metadata = {"retrieved_at": data["retrieved_at"], "freshness": data["freshness"]}
    if hours and metric == "precipitation" and not start:
        row = next((item for item in data["rainfall"] if item["horizon_hours"] == hours), None)
        if not row:
            return answer(f"{name} · No {hours}-hour rainfall forecast.", status="missing", **metadata)
        if iso_time(row["window_end_utc"]) <= now:
            return answer(f"{name} · The {hours}-hour rainfall forecast has expired.", status="expired", **metadata)
        return answer(f"{name} · {render(row['rainfall_total_mm'], 'mm')} forecast over {hours} hours.",
                      valid_from=row["window_start_utc"], valid_until=row["window_end_utc"], **metadata)
    if start:
        days = {row["date"]: row for row in data.get("daily", [])}
        wanted = [start + timedelta(days=step) for step in range((end - start).days + 1)]
        if any(day.isoformat() not in days for day in wanted):
            return answer(f"{name} · A complete forecast for {start:%d %b}–{end:%d %b %Y} is not available.",
                          status="missing", **metadata)
        if len(wanted) == 1 and metric is None:
            day = wanted[0]
            row = days[day.isoformat()]
            weather = CONDITIONS.get(row.get("weather_code"))
            temps = f"{render(row['temperature_min_c'], '°C')} to {render(row['temperature_max_c'], '°C')}"
            rain = render(row["precipitation_mm"], "mm") if row["precipitation_mm"] is not None else "Unavailable"
            humidity = render(row["humidity_pct"], "%")
            wind = render(row["wind_speed_kmh"], "km/h")
            heading = f"**{name} · {day:%A %d %b}** · Morocco time" + (f" · {weather}" if weather else "")
            table = (
                "| Measure | Forecast |\n| --- | --- |\n"
                f"| Temperature | {temps} |\n| Rainfall | {rain} |\n"
                f"| Mean humidity | {humidity} |\n| Peak hourly wind | {wind} |"
            )
            brief = [f"The forecast in {name}"]
            if weather:
                brief.append(f"Conditions: {weather.lower()}")
            if row["precipitation_mm"] is not None:
                brief.append("Rainfall is forecast" if row["precipitation_mm"] > 0 else "No rainfall is forecast")
            return answer(heading + "\n\n" + table, valid_from=row["start"], valid_until=row["end"],
                          explanation_evidence=". ".join(brief) + "." if len(brief) > 1 else None, **metadata)
        lines = []
        for day in wanted:
            row = days[day.isoformat()]
            temp = f"{render(row['temperature_min_c'], '°C')} to {render(row['temperature_max_c'], '°C')}"
            fields = {
                "precipitation": ("Rainfall", row["precipitation_mm"], "mm"),
                "humidity": ("Mean humidity", row["humidity_pct"], "%"),
                "wind": ("Peak hourly wind", row["wind_speed_kmh"], "km/h"),
            }
            selected = [fields[metric]] if metric in fields else list(fields.values()) if not metric else []
            parts = [CONDITIONS.get(row.get("weather_code")), temp] if metric in (None, "temperature") else []
            parts.append(values_text(selected))
            if metric == "precipitation" and row["precipitation_mm"] is None:
                parts.append("Complete rainfall total unavailable")
            lines.append(f"{day:%A %d %b} · " + " · ".join(part for part in parts if part))
        return answer(f"{name} · Morocco time\n" + "\n".join(lines),
                      valid_from=days[start.isoformat()]["start"], valid_until=days[end.isoformat()]["end"], **metadata)

    hour = now.replace(minute=0, second=0, microsecond=0)
    row = next((item for item in data["hourly"] if iso_time(item["forecast_time_utc"]) >= hour), None)
    if not row:
        return answer(f"{name} · The hourly forecast has expired.", status="expired", **metadata)
    fields = {
        "temperature": ("Temperature", row["temperature_c"], "°C"),
        "precipitation": ("Hourly precipitation", row["precipitation_mm"], "mm"),
        "humidity": ("Humidity", row["relative_humidity_pct"], "%"),
        "wind": ("Wind", row["wind_speed_kmh"], "km/h"),
    }
    selected = [fields[metric]] if metric in fields else list(fields.values())
    if metric in {None, "wind"} and row.get("wind_direction_deg") is not None:
        selected.append(("from", row["wind_direction_deg"], "°"))
    return answer(f"{name} · Forecast for the current hour · {values_text(selected)}",
                  valid_from=row["forecast_time_utc"], **metadata)


def data_answer(intent, location, metric, start, end, hours, text, now):
    code, name = location["code"], location["name"]
    if intent == "weather":
        return summarize_weather(location, metric, start, end, hours, now)
    if intent == "anomalies":
        manifest, groups = published_anomalies()
        observations = records_between(groups[code], start or ANOMALY_START, end or ANOMALY_END)
        if not observations:
            return answer(f"{name} · No verified anomaly results cover the requested period.", status="missing")
        flagged = sum(row["flagged"] for row in observations)
        lowest = min(observations, key=lambda row: row["score"])
        return answer(
            f"**{name}** · {observations[0]['observation_date']} to {observations[-1]['observation_date']}\n\n"
            f"- Flagged **{flagged:,} of {len(observations):,}** scored days ({flagged / len(observations):.1%}).\n"
            f"- Lowest score **{lowest['score']:.4f}** on {lowest['observation_date']}.\n"
            f"- Isolation Forest {manifest['model_version']} marks a day at or below {manifest['anomaly_threshold']:.4f}.\n\n"
            "These results describe statistical departures from typical weather. Use issued alerts for hazard warnings."
        )
    if intent == "profile":
        values = profile_values(code)
        fields = [metric] if metric in values else ["population", "density", "area", "elevation"]
        return answer(f"{name} · " + values_text([(PROFILE_FIELDS[k][1], values[k], PROFILE_FIELDS[k][2]) for k in fields]))
    if intent == "climate":
        if start:
            return summarize_weather(location, metric or "temperature", start, end, hours, now)
        field, label, unit = CLIMATE_FIELDS[metric or "temperature"]
        product = climatology(code)
        month = next((month for month in MONTHS if matches(text, month)), None)
        if month:
            row = next(item for item in product["data"] if item["month"] == MONTHS[month])
        else:
            row = max(product["data"], key=lambda item: item[field])
            month = next(name for name, index in MONTHS.items() if index == row["month"])
        return answer(f"{name} · {product['start_year']}–{product['end_year']} · {month.title()} "
                      f"{'mean' if matches(text, month) else 'was the highest month for mean'} {label} {render(row[field], unit)}.")
    if intent in HISTORY_PRODUCTS:
        endpoint, default, label = HISTORY_PRODUCTS[intent]
        product = endpoint()
        period = product["metadata"]["weather_period"]
        first, last = period["start_year"], period["end_year"]
        span = f"{first}–{last}"
        if start and (start, end) != (date(first, 1, 1), date(last, 12, 31)):
            return answer(f"{name} · This published indicator covers {span} as a whole.", status="missing")
        row = next(item for item in product["data"] if item["commune_code"] == code)
        field = default
        if intent in {"heat_history", "cold_history"} and matches(text, "events|frequency|how many times"):
            field, label = default.replace("_days", "_events"), label.replace("days", "events")
        if intent == "heat_history" and matches(text, "exposure"):
            return answer(
                f"{name} · {span} · {row['potential_person_days_2024']:,} potential person-days of heatwave exposure. "
                f"The estimate applies the fixed {row['reference_year']} population ({row['population_2024']:,} people) "
                f"to {row['heatwave_days']:,} historical heatwave days. It estimates area-wide exposure."
            )
        if intent == "cold_history" and matches(text, "elevation|altitude|terrain|dem coverage"):
            return answer(f"{name} · {span} · {render(row[field], label)}. "
                          f"Mean terrain elevation {render(row['elevation_mean_m'], 'm')}. "
                          f"Valid elevation raster coverage {render(row['dem_coverage_pct'], '%')}.")
        return answer(f"{name} · {span} · {label + ' ' + render(row[field], '') + ' (provisional)' if intent == 'fwi_history' else render(row[field], label)}.")
    if intent == "fire_archive":
        rows = archived_fires(code, start, end)
        return answer(f"{name} · {len(rows)} archived satellite thermal detections in "
                      f"{str(start) + ' through ' + str(end) if start else 'the published MODIS archive'}.")
    if intent == "fire_recent":
        data = near_real_time_fires()
        rows = [item for item in data["features"] if item["properties"]["commune_code"] == code]
        if data.get("freshness") == "stale":
            return answer(f"{name} · {len(rows)} satellite thermal detections in the last available update.",
                          retrieved_at=data["retrieved_at"], freshness="stale")
        return answer(f"{name} · {len(rows)} recent satellite thermal detections.", retrieved_at=data["retrieved_at"], freshness="fresh")
    if intent == "alerts":
        rows = hazard_alerts(commune_code=code, status="active", limit=10, offset=0)["data"]
        return answer(f"{name} · " + ("\n".join(f"{row['title']} ({row['severity']})" for row in rows) if rows else "No active alerts were reported."))
    if intent == "flood":
        return answer(f"{name} · A validated flood prediction has not been published.", status="missing")
    # Read provisional, versioned research forecasts; the adapters exclude expired artifacts.
    products = research_forecasts(code)
    if intent == "fwi_forecast" and products["wildfire"]:
        product = products["wildfire"]
        rows = [row for row in product["data"] if not start or start <= date.fromisoformat(row["date"]) <= end]
        if rows:
            return answer(f"{name} · Provisional FWI\n" + "\n".join(
                f"{row['date']} UTC · {row['index']:g} ({row['level']})" for row in rows), retrieved_at=product["retrieved_at"])
    elif intent in {"heat_forecast", "cold_forecast"} and products["thermal"]:
        product = products["thermal"]
        hazard = "heatwave" if intent == "heat_forecast" else "coldwave"
        available = {date.fromisoformat(row["forecast_date_utc"]) for row in product["data"]}
        if not start or any(start <= day <= end for day in available):
            events = [row for row in product["events"] if row["hazard"] == hazard and
                      (not start or date.fromisoformat(row["start_date_utc"]) <= end and date.fromisoformat(row["end_date_utc"]) >= start)]
            label = "heatwave" if hazard == "heatwave" else "cold-wave"
            copy = ", ".join(f"{row['start_date_utc']}–{row['end_date_utc']} UTC" for row in events)
            return answer(f"{name} · Provisional {label} outlook · " +
                          (copy if events else "No potential period in the available forecast."), retrieved_at=product["retrieved_at"])
    status = "expired" if end and end < now.astimezone(MOROCCO).date() else "missing"
    return answer(f"{name} · " + ("That hazard forecast period has expired." if status == "expired" else
                                  "No current published forecast covers that hazard and period."), status=status)


CONTRACT = "terralert-monitoring-v2"


class SemanticIntent(BaseModel):
    intent: Intent | Literal["unsupported"]
    metric: Metric | None = None


def semantic_intent(question, context):
    allowed = ", ".join(get_args(Intent))
    suggested = complete(
        "Classify a dashboard question. Return only JSON with keys intent and metric. "
        "Valid intents: " + allowed + ", unsupported. "
        "Valid metrics: " + ", ".join(get_args(Metric)) + ", or null. "
        "Use unsupported for requests outside the data categories. Never return tools, SQL, code, or actions.",
        question + ("\nPrevious category: " + context.intent if context and context.intent else ""),
        max_tokens=96,
    )
    if suggested:
        try:
            parsed = SemanticIntent.model_validate_json(suggested.removeprefix('```json').removesuffix('```').strip())
            return parsed.intent, parsed.metric
        except ValueError:
            pass
    return "unsupported", None


def observation_chart_values(rows, measure, period):
    if period == "daily":
        return [row[measure] for row in rows if row.get(measure) is not None]
    bins = defaultdict(list)
    for row in rows:
        if row.get(measure) is None:
            continue
        day = date.fromisoformat(str(row["date"]))
        season = (day.month % 12) // 3
        key = ((day.year, 0) if period == "annual" else
               (day.year + (day.month == 12), season) if period == "seasonal" else (day.year, day.month))
        bins[key].append(row[measure])
    values = []
    for (year, bucket), readings in bins.items():
        if measure == "rainfall_mm":
            days = (date(year + 1, 1, 1) - date(year, 1, 1)).days if period == "annual" else (
                (62 + monthrange(year, 2)[1], 92, 92, 91)[bucket] if period == "seasonal" else monthrange(year, bucket)[1])
            if len(readings) == days:
                values.append(sum(readings))
        elif measure == "temperature_min_c":
            values.append(min(readings))
        elif measure == "temperature_max_c":
            values.append(max(readings))
        else:
            values.append(sum(readings) / len(readings))
    return values


def explain_regional_chart(chart, locations, now):
    if chart.product == "anomalies" and chart.measure in {"frequency_by_commune", "months", "years"}:
        counts = anomaly_frequency(chart.start or ANOMALY_START, chart.end or ANOMALY_END)
        rows = ((row["name"], row) for row in counts["communes"]) if chart.measure == "frequency_by_commune" else counts[chart.measure].items()
        ranked = sorted(((name, row) for name, row in rows if row["scored"]), key=lambda item: item[1]["flagged"], reverse=True)
        if ranked:
            maximum = ranked[0][1]["flagged"]
            peaks = ", ".join(name for name, row in ranked if row["flagged"] == maximum)
            return answer(
                f"**Regional anomaly frequency** · {chart.start or ANOMALY_START} to {chart.end or ANOMALY_END}\n\n"
                f"The selected view includes **{sum(row['flagged'] for _, row in ranked):,} flagged** out of "
                f"**{sum(row['scored'] for _, row in ranked):,} scored commune-days**. "
                f"The highest count was **{maximum:,}** ({peaks}). The model flags statistically unusual weather."
            )
    if chart.product in {"fwi", "thermal"}:
        series = defaultdict(list)
        for location in locations.values():
            product = local_research_forecasts(location["name"], now)["wildfire" if chart.product == "fwi" else "thermal"]
            for row in product["data"] if product else ():
                series[row["date"] if chart.product == "fwi" else row["forecast_date_utc"]].append(row)
        lines = []
        for day, rows in sorted(series.items()):
            if chart.product == "fwi":
                values = [row["index"] for row in rows]
                lines.append(f"- {day} local noon · {len(rows)} communes · **{render(min(values), 'FWI')} to {render(max(values), 'FWI')}**.")
            else:
                heat = sum(row["above_heat_threshold"] for row in rows)
                cold = sum(row["below_cold_threshold"] for row in rows)
                lines.append(f"- {day} UTC · {len(rows)} communes · **{heat} above P90**, **{cold} below P10**.")
        if lines:
            return answer("**Regional research outlook**\n\n" + "\n".join(lines))
    return answer("Verified values are unavailable for this regional chart.", status="missing")


def explain_chart(chart, locations, now):
    codes = list(dict.fromkeys(code for code in chart.commune_codes if code in locations))
    if chart.scope == "regional" and chart.product in {"anomalies", "fwi", "thermal"}:
        return explain_regional_chart(chart, locations, now)
    if chart.product == "indicators" and chart.scope == "regional":
        codes = list(locations)
    if not codes:
        return answer("Choose a monitored commune on the chart.", status="needs_commune")
    if chart.product == "anomalies":
        return answer("\n\n".join(data_answer("anomalies", locations[code], None, chart.start, chart.end, None, "", now)["answer"]
                                  for code in codes))
    if chart.product == "detections" and chart.start and chart.end:
        series = detection_series(",".join(codes), chart.start, chart.end)["data"]
        return answer(f"**Archived satellite detections** · {chart.start} to {chart.end}\n\n" + "\n".join(
            f"- {item['name']}: **{sum(row['detections'] for row in item['data']):,} detections** on {len(item['data']):,} archive dates."
            for item in series
        ))
    if chart.product == "indicators":
        fields = {key: (label, unit) for key, (_, label, unit) in (PROFILE_FIELDS | HAZARD_METRICS).items()}
        if chart.measure in fields:
            label, unit = fields[chart.measure]
            rows = indicator_series("all" if chart.scope == "regional" else ",".join(codes))["data"]
            rows.sort(key=lambda row: (row[chart.measure] is not None, row[chart.measure]), reverse=True)
            return answer(f"**{label}**\n\n" + "\n".join(
                f"- {row['name']}: {render(row[chart.measure], unit) if row[chart.measure] is not None else 'Unavailable'}"
                for row in rows
            ))
    if chart.product in {"fwi", "thermal"}:
        details = []
        for code in codes:
            values = research_forecasts(code)["wildfire" if chart.product == "fwi" else "thermal"]
            if not values or not values["data"]:
                continue
            if chart.product == "fwi":
                details.extend(f"- {locations[code]['name']} · {row['date']} local noon: **{render(row['index'], 'FWI')}** ({row['level']})."
                               for row in values["data"])
            else:
                for row in values["data"]:
                    if all(row.get(field) is not None for field in ("tmax_daily_forecast_c", "tmin_daily_forecast_c",
                                                                   "heat_threshold_p90_c", "cold_threshold_p10_c")):
                        details.append(f"- {locations[code]['name']} · {row['forecast_date_utc']} UTC: "
                                       f"high {render(row['tmax_daily_forecast_c'], '°C')} / P90 {render(row['heat_threshold_p90_c'], '°C')}; "
                                       f"low {render(row['tmin_daily_forecast_c'], '°C')} / P10 {render(row['cold_threshold_p10_c'], '°C')}.")
        return answer("**Published research forecast**\n\n" + "\n".join(details)) if details else answer(
            "A current, published hazard assessment is required.", status="missing")
    if chart.product == "forecast" and chart.period == "daily":
        details = []
        for code in codes:
            for row in live_weather(code)["daily"]:
                if chart.measure == "precipitation_mm" and row.get("precipitation_mm") is not None:
                    reading = render(row["precipitation_mm"], "mm")
                elif chart.measure == "daily_temperature_range":
                    reading = f"{render(row['temperature_min_c'], '°C')} to {render(row['temperature_max_c'], '°C')}"
                else:
                    continue
                details.append(f"- {locations[code]['name']} · {row['date']}: **{reading}**.")
        return answer("**Daily forecast · Tangier time**\n\n" + "\n".join(details)) if details else answer(
            "The selected daily forecast values are unavailable.", status="missing")

    measures = {
        "temperature_c": ("Temperature", "°C"), "temperature_mean_c": ("Mean temperature", "°C"),
        "temperature_min_c": ("Daily minimum temperature", "°C"), "temperature_max_c": ("Daily maximum temperature", "°C"),
        "humidity_pct": ("Humidity", "%"), "humidity_mean_pct": ("Humidity", "%"),
        "relative_humidity_pct": ("Humidity", "%"), "rainfall_mm": ("Daily rainfall", "mm"),
        "precipitation_mean_monthly_mm": ("Rainfall", "mm"), "precipitation_mm": ("Hourly precipitation", "mm"),
        "wind_speed_kmh": ("Wind speed", "km/h"), "wind_mean_kmh": ("Wind speed", "km/h"),
        "wind_direction_deg": ("Wind direction", "°"),
    }
    if chart.measure not in measures:
        return answer("Pick a chart measure with a supported explanation.", status="missing")
    label, unit = measures[chart.measure]
    if chart.product == "climate":
        series = climate_series(",".join(codes), "seasonal" if chart.period == "seasonal" else "monthly")["data"]
    elif chart.product == "observations":
        if not chart.start or not chart.end:
            return answer("Choose the history date range on the chart.", status="needs_period")
        series = historical_series(",".join(codes), chart.start, chart.end, chart.source)["data"]
        series = [item for item in series if not chart.version or item["version"] == chart.version]
        period = "monthly" if chart.display == "heatmap" else chart.period or "daily"
        label = f"{label} · {period} {chart.display} · {chart.start} to {chart.end}"
    elif chart.product == "forecast":
        series = [{"name": locations[code]["name"],
                   "data": live_weather(code)["hourly"][:72 if chart.period == "72" else 24]} for code in codes]
    else:
        return answer("This chart has no verified explanation for the selected measure.", status="missing")
    details = []
    for item in series:
        values = (observation_chart_values(item["data"], chart.measure, period) if chart.product == "observations" else
                  [row[chart.measure] for row in item["data"] if row.get(chart.measure) is not None])
        if values:
            details.append(f"- **{item['name']}**: {render(min(values), unit)} to {render(max(values), unit)} across {len(values):,} readings.")
    if not details:
        return answer("No verified measurements are available in this chart selection.", status="missing")
    return answer(f"**{label}**\n\n" + "\n".join(details))


CHART_MEASURES = {
    "anomalies": {"score", "flagged"},
    "indicators": set(PROFILE_FIELDS) | set(HAZARD_METRICS),
    "climate": {fields[0] for fields in CLIMATE_FIELDS.values()},
    "observations": {"temperature_mean_c", "temperature_min_c", "temperature_max_c", "rainfall_mm", "humidity_pct", "wind_speed_kmh"},
}


def workspace_command(text):
    if not matches(text, "open|show|switch to|go to|display") or matches(text, "chart|graph|plot"):
        return None
    for product, label, terms in (
        ("operations", "Scientific operations", "scientific operations|mlops workspace|model performance workspace"),
        ("climate", "Climate and trends", "climate and trends|climate workspace"),
        ("history", "Historical weather", "historical weather workspace|weather history workspace"),
        ("comparisons", "Commune comparisons", "commune comparison workspace|commune comparisons"),
        ("anomalies", "Weather anomalies", "anomaly workspace|weather anomaly workspace"),
        ("hazards", "Historical hazards", "historical hazards workspace|historical hazard indicators"),
    ):
        if matches(text, terms):
            return answer(f"Opening **{label}** in Analytics.", actions=[{"type": "open_workspace", "workspace": product}])
    return None


def open_chart(chart, code, locations):
    if code not in locations:
        return answer("Which monitored commune should the chart show?", status="needs_commune",
                      context=ConversationContext(intent="chart_selection", chart=chart))
    actions = [{"type": "show_chart", "product": chart.product, "measure": chart.measure, "commune_code": code}]
    others = [item for item in chart.commune_codes if item != code]
    if others:
        actions[0]["compare_communes"] = others
    if chart.period in {"daily", "monthly", "annual", "seasonal"}:
        actions[0]["period"] = chart.period
    if chart.product == "indicators" and chart.scope == "regional":
        actions[0]["regional"] = True
    if chart.start and chart.end and chart.product in {"anomalies", "observations"}:
        actions.append({"type": "set_period", "start": chart.start, "end": chart.end, "view": "analytics"})
    return answer(f"Opening the chart for **{locations[code]['name']}**.", actions=actions)


def chart_command(text, request, codes, locations, start, end):
    pending = request.context and request.context.pending == "needs_commune" and request.context.intent == "chart_selection"
    if pending and len(codes) == 1 and normalize(locations[codes[0]]["name"]) == text:
        chart = request.context.chart
        if chart and chart.measure in CHART_MEASURES.get(chart.product, ()):
            return open_chart(chart, codes[0], locations)
    if not matches(text, "charts?|graph|plot|rankings?") or not matches(text, "show|open|plot|switch|change|display"):
        return None
    if matches(text, "same chart|that chart|previous chart"):
        chart = request.chart
        if not chart or chart.measure not in CHART_MEASURES.get(chart.product, ()):
            return answer("Name the chart and commune you want to open.", status="needs_action")
        linked = codes or chart.commune_codes
        return open_chart(chart.model_copy(update={"start": start or chart.start, "end": end or chart.end, "commune_codes": linked,
                                                  "scope": "selected" if codes else chart.scope}),
                          linked[0] if linked else request.commune_code, locations)
    if matches(text, "anomalies|anomaly|unusual weather"):
        product = "anomalies"
        measure = "flagged" if matches(text, "frequency|count|flagged days") else "score"
    elif matches(text, "drainage density|total river length|population|heatwave days|cold wave days|coldwave days|historical mean fwi"):
        product = "indicators"
        measure = next(key for key, terms in (("drainage", "drainage density"), ("river_length", "river length"),
            ("heatwave_days", "heatwave days"), ("coldwave_days", "cold wave days|coldwave days"), ("fwi_mean", "historical mean fwi"),
            ("population", "population")) if matches(text, terms))
    else:
        metric = next((key for key, terms in (
            ("temperature", "temperature"), ("precipitation", "rain|rainfall|precipitation"),
            ("humidity", "humidity"), ("wind", "wind"),
        ) if matches(text, terms)), None)
        if not metric:
            return None
        if matches(text, "climate|climatology|baseline") or (
            request.chart and request.chart.product == "climate" and not start and not matches(text, "historical|observations|trends")
        ):
            product, measure = "climate", CLIMATE_FIELDS[metric][0]
        else:
            product = "observations"
            measure = {"temperature": "temperature_mean_c", "precipitation": "rainfall_mm",
                       "humidity": "humidity_pct", "wind": "wind_speed_kmh"}[metric]
    interval = next((key for key, terms in (("annual", "annual|yearly"), ("seasonal", "seasonal"),
                                            ("monthly", "monthly"), ("daily", "daily")) if matches(text, terms)), None)
    if product == "climate" and interval not in {None, "monthly", "seasonal"}:
        product = "observations"
        measure = {"precipitation_mean_monthly_mm": "rainfall_mm", "humidity_mean_pct": "humidity_pct",
                   "wind_mean_kmh": "wind_speed_kmh"}.get(measure, measure)
    if product != "observations" and (product, interval) not in {("climate", "seasonal"), ("climate", "monthly"), ("anomalies", "monthly"), ("anomalies", "annual")}:
        interval = None
    if matches(text, "compare|comparison|versus|vs") and len(codes) == 1 and request.commune_code in locations and request.commune_code not in codes:
        codes = [request.commune_code, *codes]
    if len(codes) > 5:
        return answer("Choose up to five monitored communes for a chart.", status="needs_commune")
    scope = "regional" if product == "indicators" and not codes and matches(text, "rankings?|regional|across communes|all monitored communes") else "selected"
    return open_chart(ChartContext(product=product, measure=measure, commune_codes=codes, start=start, end=end, period=interval, scope=scope),
                      codes[0] if codes else request.commune_code, locations)


def compare_risk(text, context, locations, start, end):
    hazard = next((kind for kind, terms in (
        ("wildfire", "wildfire|fire weather|fwi"), ("flood", "flood|flooding"),
        ("heatwave", "heatwave|heat wave"), ("coldwave", "coldwave|cold wave"),
    ) if matches(text, terms)), None) or (context.risk_hazard if context else None)
    context = ConversationContext(intent="risk", risk_hazard=hazard, start=start, end=end)
    if not hazard:
        return answer("Which hazard would you like to compare: wildfire, flooding, heatwaves, or cold waves?", status="needs_hazard", context=context)
    if not start:
        return answer(f"What forecast day or date range should I use for the {hazard} comparison?", status="needs_period", context=context)
    if hazard != "wildfire":
        return answer(f"No validated commune ranking is available for {hazard} in that period.", status="missing", context=context)
    expected = (end - start).days + 1
    if expected > 3:
        return answer("Choose up to three forecast days for a provisional FWI comparison.", status="needs_period", context=context)
    peaks = []
    for code, location in locations.items():
        forecast = research_forecasts(code)["wildfire"]
        rows = [row for row in (forecast or {}).get("data", []) if start <= date.fromisoformat(row["date"]) <= end]
        if len(rows) != expected:
            return answer("The provisional FWI outlook does not cover every monitored commune in that period.", status="missing", context=context)
        peak = max(rows, key=lambda row: row["index"])
        peaks.append((peak["index"], location["name"], peak))
    highest = max(peak for peak, _, _ in peaks)
    names = ", ".join(name for peak, name, _ in peaks if peak == highest)
    return answer(f"**{names}** has the highest provisional FWI ({highest:g}) among the monitored communes "
                  f"for {start} through {end}. FWI describes weather conditions conducive to fire. "
                  "Satellite detections and issued alerts are separate products.", context=context)


ZOOM_WORDS = "zoom|select|focus|open|locate|fly to|center on|centre on"
HYDROLOGY_METRICS = {
    "river_length": "river length|stream length|kilometers|kilometres|longest river network|total length",
    "drainage": "drainage density|densest drainage|river density",
    "river_reaches": "reaches|number of rivers|river count|number of segments",
}


def mapped_reaches():
    # A source reach may cross commune boundaries. Count it once per commune
    # where it has a positive line-length intersection.
    return {row["code"]: row["reach_count"] for row in fetch_rows("""
        SELECT c.iso AS code, COUNT(r.fid) AS reach_count
        FROM public.communes c LEFT JOIN public.rivers r ON c.geom && r.geom
          AND ST_Length(ST_CollectionExtract(ST_Intersection(ST_MakeValid(c.geom), r.geom), 2)) > 0
        GROUP BY c.iso
    """)}


def hydrology_tool(text, context, locations, codes):
    previous = context if context and context.intent == "hydrology" else None
    metric = next((key for key, pattern in HYDROLOGY_METRICS.items() if matches(text, pattern)), None)
    ambiguous = matches(text, "most rivers|most streams|most waterways|greatest river network")
    if not ambiguous and not (metric and (previous or matches(text, "most|greatest|highest|longest|compare|which|rank|across|show"))):
        return None
    map_requested = bool(matches(text, ZOOM_WORDS) or (
        previous and previous.focus_result and (previous.pending == "needs_metric" or "pending" not in previous.model_fields_set)
    ))
    if not metric:
        return answer(
            "Do you mean **total mapped river length** (km), **drainage density** (km/km²), or **number of mapped reaches**?",
            status="needs_metric", context=ConversationContext(intent="hydrology", focus_result=map_requested),
        )
    targets = codes or list(locations)
    if metric == "river_reaches":
        try:
            values = mapped_reaches()
        except HTTPException:
            return answer("Mapped reach counts require the MERIT river layer in PostGIS.", status="missing")
        label, unit = "Mapped reaches", "reaches"
    else:
        _, label, unit = PROFILE_FIELDS[metric]
        values = {code: profile_values(code)[metric] for code in targets}
    if any(values.get(code) is None for code in targets):
        return answer("The selected MERIT indicator has incomplete commune coverage.", status="missing")
    ranked = sorted(targets, key=lambda code: (-values[code], locations[code]["name"]))
    ctx = ConversationContext(intent="hydrology", metric=metric, commune_codes=ranked[:5], focus_result=map_requested)
    if matches(text, "compare|across|rank"):
        return answer(f"**{label} · MERIT Hydro–Vector**\n\n" + "\n".join(
            f"- {locations[code]['name']}: {render(values[code], unit)}" for code in ranked), context=ctx)
    best = ranked[0]
    winner_codes = [code for code in ranked if values[code] == values[best]]
    winners = [locations[code]["name"] for code in winner_codes]
    ctx.commune_codes = winner_codes[:5]
    if map_requested and len(winners) > 1:
        return answer(f"{', '.join(winners)} share the highest {label.lower()}. Which should I open?",
                      status="needs_commune", context=ctx.model_copy(update={"intent": "map_selection"}))
    actions = [{"type": "select_commune", "commune_code": best}] if map_requested else []
    return answer(f"**{', '.join(winners)}** · {label}: **{render(values[best], unit)}** · MERIT Hydro–Vector.",
                  actions=actions, context=ctx)


def awaiting_commune(context):
    return bool(context and context.intent == "map_selection"
                and (context.pending == "needs_commune" or "pending" not in context.model_fields_set))


def spatial_tool(text, request, locations, codes):
    waiting = awaiting_commune(request.context) and not matches(
        text, "weather|forecast|compare|rainfall|statistics|anomaly|population|risk",
    )
    explicit = matches(text, ZOOM_WORDS)
    if matches(text, "open meteo"):
        explicit = matches(text, "zoom|select|focus|locate|fly to|center on|centre on")
    selected = request.selected_commune_code or request.commune_code
    candidates = codes or ([selected] if matches(text, "current commune|selected commune|this commune")
                           and selected in locations else [])
    model_routed = False
    if candidates and not explicit and not waiting and configuration() and matches(text, "view|bring|take me|move the map|head over|put|go back"):
        verdict = complete(
            "Classify the user's request. Return only MAP when the user wants to move the map to a named place, or OTHER otherwise. "
            "Example: Bring the harbor into view -> MAP. Is that place visible? -> OTHER.",
            request.question, max_tokens=12,
        )
        model_routed = bool(verdict and verdict.strip().upper().rstrip(".") == "MAP")
    if not (explicit or waiting or model_routed):
        return None
    if explicit and matches(text, "chart|layer|overlay|period|date range") and not matches(text, "zoom|focus|fly to"):
        return None
    if not candidates:
        if explicit:
            return answer("Which of the 11 monitored communes should I zoom into?", status="needs_commune",
                          context=ConversationContext(intent="map_selection"))
        return None
    if len(candidates) > 1:
        return answer("Which one of those communes should I zoom into?", status="needs_commune",
                      context=ConversationContext(intent="map_selection", commune_codes=candidates[:5]))
    code = candidates[0]
    return answer(f"Opening **{locations[code]['name']}** in Explore Map.",
                  actions=[{"type": "select_commune", "commune_code": code}],
                  context=ConversationContext(intent="profile", commune_codes=[code]), routed_by_model=model_routed)


def ranked_commune(text, locations, *, pending_zoom=False):
    if not matches(text, "highest|most|largest|lowest|least|fewest|smallest"):
        return None
    if not pending_zoom and not matches(text, "communes?|which|where|the one|zoom|select"):
        return None
    metric = next((key for key, pattern in (
        ("density", "population density|densest"), ("population", "population|populated|populous|people|inhabitants"),
        ("area", "area|largest|smallest"), ("elevation", "elevation|altitude"), ("slope", "slope|steepness"),
    ) if matches(text, pattern)), None)
    if not metric:
        return None
    values = [(code, profile_values(code)[metric]) for code in locations]
    if not all(value is not None for _, value in values):
        return answer("Published coverage is incomplete for this comparison.", status="missing")
    lowest = matches(text, "lowest|least|fewest|smallest")
    extreme = (min if lowest else max)(value for _, value in values)
    winners = [code for code, value in values if value == extreme]
    _, label, unit = PROFILE_FIELDS[metric]
    if len(winners) > 1:
        names = ", ".join(locations[code]["name"] for code in winners)
        status = "needs_commune" if pending_zoom or matches(text, ZOOM_WORDS) else "ok"
        return answer(f"{names} share the {'lowest' if lowest else 'highest'} {label.lower()} at **{render(extreme, unit)}**.",
                      status=status, context=ConversationContext(
                          intent="map_selection" if status == "needs_commune" else "profile", metric=metric, commune_codes=winners[:5]))
    code = winners[0]
    actions = ([{"type": "select_commune", "commune_code": code}]
               if pending_zoom or matches(text, "zoom|select|focus|open|map|show me") else [])
    return answer(f"**{locations[code]['name']}** has the {'lowest' if lowest else 'highest'} {label.lower()} among the 11 communes at **{render(extreme, unit)}**.",
                  actions=actions, context=ConversationContext(intent="profile", metric=metric, commune_codes=[code]))


def referenced_codes(text, context, locations, *, comparison_reference=False):
    previous = matches(text, "the previous one|previous commune|the one before")
    reference = comparison_reference or previous or matches(text, "that commune|that one|same commune|the winner|its|in it|about it") or (
        matches(text, "it|there|there again") and matches(text, ZOOM_WORDS + "|bring|take me|put|go back")
    )
    if not reference:
        return [], None
    recent = [code for code in (context.recent_communes if context else []) if code in locations]
    preferred = (context.referenced_communes or context.commune_codes) if context else []
    current = [code for code in preferred if code in locations]
    if previous:
        current = [code for code in recent if code not in current][:1]
    if len(current) == 1:
        return current, None
    if current:
        options = " or ".join(locations[code]["name"] for code in current)
        question = f"Which commune did you mean, {options}?"
    else:
        question = "Which of the 11 monitored communes did you mean?"
    pending = ConversationContext(intent="map_selection", commune_codes=current) if matches(text, ZOOM_WORDS) else None
    return [], answer(question, status="needs_commune", **({"context": pending} if pending else {}))


def remember_context(reply, request):
    prior = request.context or ConversationContext()
    explicit = reply.get("context")
    memory = (explicit or prior).model_copy(deep=True)
    pending = reply["status"] if reply["status"] in {"needs_commune", "needs_metric", "needs_period", "needs_hazard"} else None
    memory.pending = pending
    if pending == "needs_period" and not explicit:
        # No scientific intent means the clarification concerns the application period.
        memory.intent = None
    actions = reply.get("actions", [])
    mentioned = list(dict.fromkeys(
        code for action in actions if action["type"] in {"select_commune", "show_chart"}
        for code in [action["commune_code"], *action.get("compare_communes", [])]
    ))[:5]
    if not mentioned and explicit and reply["status"] == "ok":
        mentioned = explicit.commune_codes
    memory.referenced_communes = mentioned or prior.referenced_communes or prior.commune_codes
    memory.recent_communes = list(dict.fromkeys([*mentioned, *prior.recent_communes, *prior.referenced_communes]))[:8]
    memory.chart = (explicit.chart if explicit else None) or prior.chart or request.chart
    period = next((a for a in reversed(actions) if a["type"] == "set_period"), None)
    if period:
        memory.start, memory.end = period["start"], period["end"]
    memory.last_metric = memory.metric or prior.last_metric or prior.metric
    memory.last_start = memory.start or prior.last_start or prior.start
    memory.last_end = memory.end or prior.last_end or prior.end
    for action in actions:
        if action["type"] == "show_chart":
            memory.chart = ChartContext(product=action["product"], measure=action["measure"],
                                        commune_codes=[] if action.get("regional") else [action["commune_code"], *action.get("compare_communes", [])],
                                        scope="regional" if action.get("regional") else "selected",
                                        period=action.get("period"), start=memory.start, end=memory.end)
        elif action["type"] == "set_period" and action.get("view") == "analytics" and memory.chart:
            memory.chart = memory.chart.model_copy(update={"start": action["start"], "end": action["end"]})
    memory.deferred_actions = []
    memory.remaining_requests = []
    return memory


COMMAND = r"(?:please\s+)?(?:activate|bring|change|disable|display|enable|fly|focus|hide|open|plot|remove|select|set|show|switch|turn\s+(?:on|off)|zoom)\b"
CLAUSE_BOUNDARY = re.compile(r"(?:[;,]\s*|\b(?:and then|and|then)\s+)(?=" + COMMAND + ")", re.I)


def conversation_turn(request):
    clauses = [part.strip() for part in CLAUSE_BOUNDARY.split(request.question) if part.strip()]
    if not clauses:
        clauses = [request.question]
    first = request.model_copy(update={"question": clauses[0]})
    reply = route_question(first)
    memory = remember_context(reply, first)
    prior = request.context
    resumes_map = prior and prior.pending == "needs_commune" and prior.intent == "map_selection"
    resumes_metric = prior and prior.pending == "needs_metric" and memory.intent == prior.intent
    resumes_period = prior and prior.pending == "needs_period" and any(a["type"] == "set_period" for a in reply.get("actions", []))
    action_types = {action["type"] for action in reply.get("actions", [])}
    resumes_chart = prior and prior.pending == "needs_commune" and prior.intent == "chart_selection" and "show_chart" in action_types
    resumed = len(clauses) == 1 and (resumes_metric or resumes_period or resumes_chart or resumes_map and "select_commune" in action_types)
    carried = [a.model_dump(exclude_none=True) for a in prior.deferred_actions] if resumed else []
    tail = prior.remaining_requests if resumed else clauses[1:]
    continuing_clarification = len(clauses) == 1 and prior and memory.pending and (
        prior.pending == memory.pending and (resumes_map and memory.intent == "map_selection" or resumes_metric)
    )
    if continuing_clarification and not resumed:
        carried = [a.model_dump(exclude_none=True) for a in prior.deferred_actions]
        tail = prior.remaining_requests

    if not (carried or tail):
        return {**reply, "context": memory}

    results = []
    model_routed = bool(reply.get("routed_by_model"))
    while True:
        current_actions = reply.get("actions", [])
        if reply["status"] != "ok" or (re.match(COMMAND, first.question, re.I) and not current_actions):
            if memory.pending:
                memory.deferred_actions = [PendingAction.model_validate(a) for a in carried][:8]
                memory.remaining_requests = tail[:6]
            detail = reply["answer"] if memory.pending else "I couldn't resolve every requested view change. Specify the commune, chart, or map layer to update."
            return answer(detail, status=reply["status"] if memory.pending else "needs_action", context=memory)
        carried.extend(current_actions)
        if len(carried) > 8:
            return answer("Split this into shorter requests so each view change can be verified.", status="needs_action", context=memory)
        results.append(reply["answer"])
        if not tail:
            return answer("\n\n".join(results), actions=carried, context=memory, routed_by_model=model_routed)
        first = request.model_copy(update={"question": tail[0], "context": memory, "chart": memory.chart})
        tail = tail[1:]
        reply = route_question(first)
        memory = remember_context(reply, first)
        model_routed |= bool(reply.get("routed_by_model"))


@router.get("/status")
def monitoring_status():
    return {"contract": CONTRACT, **provider_status()}


@router.get("/science/source", response_class=HTMLResponse)
def scientific_source(file: str):
    if len(file) > 200 or file not in {row["source"] for row in load_documents()}:
        raise HTTPException(status_code=404, detail="Unknown scientific source")
    root = ROOT.resolve()
    path = (root / file).resolve()
    if (not path.is_relative_to(root) or path.suffix != ".md" or not path.is_file()
            or not (path.parent == root / "docs" or path == root / "weather_anomaly/README.md")):
        raise HTTPException(status_code=404, detail="Unknown scientific source")
    lines = path.read_text(encoding="utf-8").splitlines()
    content = "\n".join(f'<span id="L{i}">{i:4}  {escape(line)}</span>' for i, line in enumerate(lines, 1))
    return HTMLResponse('<!doctype html><html lang="en"><meta charset="utf-8">'
                        '<meta name="viewport" content="width=device-width,initial-scale=1">'
                        '<title>Scientific source</title><style>body{max-width:1000px;margin:2rem auto;padding:0 1rem}'
                        'pre{white-space:pre-wrap;overflow-wrap:anywhere}span:target{background:#ffea9a}</style>'
                        f'<h1>{escape(file)}</h1><pre>{content}</pre></html>',
                        headers={"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "X-Content-Type-Options": "nosniff"})



def cloud_conversation(request):
    history = [
        turn.model_dump()
        for turn in request.history
    ]

    context = (
        request.context.model_dump(mode="json")
        if request.context else None
    )

    try:
        locations = communes()
        names = [
            row["name"]
            for row in locations.values()
        ]
    except (HTTPException, OSError, ValueError):
        locations = {}
        names = []

    def response(message, status="ok"):
        return {
            "status": status,
            "answer": message,
            "actions": [],
            "context": (
                request.context or ConversationContext()
            ),
            "contract": CONTRACT,
            "language": language(request.question),
            "provider_status": provider_status()["state"]
        }

    if ambiguous_location(request.question, history, names):
        return response("Which commune would you like me to zoom into?", status="needs_action")

    def control_reply(actions, notes=()):
        message = describe_dashboard_actions(actions, locations) if actions else ""
        if notes:
            message = "\n\n".join([part for part in [message, *notes] if part])
        result = response(message or "No compatible dashboard action.", status="ok" if actions else "needs_action")
        result["actions"] = actions
        selected = [a["commune_code"] for a in actions if a["type"] == "select_commune"]
        if selected:
            previous = request.context or ConversationContext()
            code = selected[-1]
            recent = list(dict.fromkeys([*previous.recent_communes, *selected]))[-8:]
            result["context"] = previous.model_copy(update={
                "intent": "map_selection", "commune_codes": [code],
                "referenced_communes": [code], "recent_communes": recent,
                "focus_result": True, "pending": None,
                "deferred_actions": [], "remaining_requests": []
            })
        return result

    direct = dashboard_shortcut(request.question, locations)
    if direct is not None:
        actions, notes = resolve_dashboard_actions(direct, locations, request.layers, request.dashboard_flood_open)
        return control_reply(actions, notes)

    plan = create_plan(
        request.question,
        history,
        context,
        names,
        dashboard_capabilities=capabilities(locations, request.layers, request.dashboard_flood_open)
    )

    if not plan:
        # Use the existing validated data router when cloud generation fails.
        # Never invent hazard values or issue alerts in this fallback.
        result = conversation_turn(request)
        if result.get("status") in {"ok", "needs_commune", "needs_metric", "needs_period", "needs_hazard"} and not result.get("actions"):
            return {**result, "contract": CONTRACT, "language": language(request.question),
                    "provider_status": "fallback", "generated": False}
        return response(
            "The cloud AI could not complete this request. "
            "Its free quota may be exhausted, or the "
            "service may be temporarily unavailable.",
            status="unavailable"
        )

    if plan.mode == "control":
        actions, notes = resolve_dashboard_actions(plan.actions, locations, request.layers, request.dashboard_flood_open)
        return control_reply(actions, notes)

    if plan.mode == "research":
        return response(
            research_answer(plan.query)
        )

    if plan.mode == "data":
        tool_request = request.model_copy(
            update={"question": plan.query}
        )

        result = conversation_turn(tool_request)
        if result.get("actions"):
            filtered, notes = filter_legacy_dates(result["actions"], request.layers, request.dashboard_flood_open)
            result["actions"] = filtered
            if notes:
                if not filtered:
                    result["status"] = "needs_action"
                    result["answer"] = "\n\n".join(notes)
                else:
                    result["answer"] = result.get("answer", "") + "\n\n" + "\n\n".join(notes)
        visual = visual_from_result(result, names)

        return {
            **result,
            **({"visual": visual} if visual else {}),
            "contract": CONTRACT,
            "language": language(request.question),
            "provider_status": provider_status()["state"]
        }

    return response(
        plan.response,
        status=(
            "needs_action"
            if plan.mode == "clarification"
            else "ok"
        )
    )


def explicit_comparison_or_map(request):
    """Handle explicit compound commands using validated territory identities and data."""
    from .impact_routes import impact_profiles, normalize as norm
    q = norm(request.question)
    fr = bool(re.search(r"\b(?:zoome|sur|active|couche|vulnerabilite|ouvre|affiche|climatique|graphique|entre|explique|commune|pluie|temperature)\b", q)) and not bool(re.search(r"\b(?:show|open|compare the|zoom on|enable|display)\b", q))
    fr = fr or request.preferred_language == "fr"
    vulnerability = bool(re.search(r"vulnerab", q))
    comparison = bool(re.search(r"\b(?:compare|comparison|comparaison|comparatif|comparer)\b", q))
    climate = bool(re.search(r"\b(?:climate|climatic|climatique|climat|rainfall|precipitation|precipitations|temperature|pluie|humidity|humidite|wind|vent)\b", q))
    map_command = bool(re.search(r"\b(?:zoome|zoom|selectionne|select|focus|active|activate|enable|affiche|show)\b", q))
    if not (vulnerability and (comparison or map_command) or comparison and climate):
        return None
    locations = communes()
    matches = []
    for code, row in locations.items():
        m = re.search(r"\b" + re.escape(norm(row["name"])) + r"\b", q)
        if m: matches.append((m.start(), code, row["name"]))
    matches.sort()
    def reply(message, actions=None, visual=None, status="ok"):
        codes = [x[1] for x in matches][:5]
        context = (request.context or ConversationContext()).model_copy(update={"commune_codes": codes, "referenced_communes": codes, "pending": None, "deferred_actions": [], "remaining_requests": []})
        return dict(status=status, answer=message, actions=actions or [], context=context, contract=CONTRACT, language="fr" if fr else "en", provider_status=provider_status()["state"], **({"visual":visual} if visual else {}))
    if comparison and len(matches) >= 2:
        if len(matches)>5: return reply("Choisissez au maximum cinq communes." if fr else "Choose at most five communes.", status="needs_action")
        if vulnerability:
            rows = {r["commune_code"]:r for r in impact_profiles()["data"]}
            selected = [rows[c] for _,c,_ in matches]
            lines = ["**Comparaison de la vulnérabilité sociale (CRITIC)**" if fr else "**Social vulnerability comparison (CRITIC)**"]
            for r in selected:
                lines.append(f"- {r['name']} : {r['vulnerability']}/100")
            if len(selected)==2:
                a,b=selected
                lines.append((f"\nÉcart : {abs(a['vulnerability']-b['vulnerability']):.1f} points. Principaux indicateurs (dans le même ordre) :" if fr else f"\nGap: {abs(a['vulnerability']-b['vulnerability']):.1f} points. Key indicators (same order):"))
                for field,lf,le in [("no_piped_water_pct","Absence d’eau courante","No piped water"),("disability_pct","Handicap","Disability"),("precarious_housing_pct","Habitat précaire","Precarious housing"),("under15_pct","Moins de 15 ans","Under 15"),("age60_pct","60 ans et plus","Age 60+")]:
                    if a.get(field) is not None and b.get(field) is not None: lines.append(f"- {lf if fr else le} : {a[field]} % / {b[field]} %")
                lines.append("Les écarts d’accès à l’eau et de handicap contribuent au score ; la pondération CRITIC et la normalisation sur les 11 communes déterminent l’indice final." if fr else "Differences in water access and disability contribute to the score; CRITIC weighting and normalization across the 11 communes determine the final index.")
            lines.append("Indice relatif expérimental, pas une probabilité de risque. Source : HCP RGPH 2024." if fr else "Experimental relative index, not a risk probability. Source: HCP RGPH 2024.")
            return reply("\n".join(lines),visual=dict(type="comparison",title="Vulnérabilité sociale" if fr else "Social vulnerability",items=[dict(label=r["name"],value=r["vulnerability"],unit="/100") for r in selected],source="HCP RGPH 2024 · CRITIC",note="Indice relatif expérimental" if fr else "Experimental relative index"))
        if climate:
            measure = "temperature_mean_c" if re.search(r"\btemperature\b",q) else "humidity_mean_pct" if re.search(r"\b(?:humidity|humidite)\b",q) else "wind_mean_kmh" if re.search(r"\b(?:wind|vent)\b",q) else "precipitation_mean_monthly_mm"
            labels={"temperature_mean_c":("températures","temperature"),"humidity_mean_pct":("humidité","humidity"),"wind_mean_kmh":("vent","wind"),"precipitation_mean_monthly_mm":("précipitations","rainfall")}
            names = ", ".join(x[2] for x in matches)
            return reply((f"Comparaison climatique mensuelle des {labels[measure][0]} : {names} (2001–2025)." if fr else f"Monthly climate comparison: {labels[measure][1]}, {names} (2001–2025)."),[dict(type="show_chart",product="climate",measure=measure,commune_code=matches[0][1],compare_communes=[x[1] for x in matches[1:]],period="monthly")])
    if vulnerability and map_command and not comparison and re.search(r"\b(?:layer|couche|overlay)\b",q):
        if len(matches)>1: return reply("Quelle commune souhaitez-vous sélectionner ?" if fr else "Which commune should I select?",status="needs_action")
        actions = [dict(type="select_commune",commune_code=matches[0][1])] if matches else []
        actions.append(dict(type="show_layer",layer_id="hcp-vulnerability"))
        return reply(("Afficher la vulnérabilité sociale" if fr else "Show social vulnerability")+(f" · {matches[0][2]}" if matches else ""),actions)
    return None


def live_advisory_reply(request):
    """Read the same current published research forecasts as the dashboard, not just issued alerts."""
    from .impact_routes import normalize as norm, live_frame
    q = norm(request.question)
    if not re.search(r"\b(?:alerts?|alertes?|advisories|advisory|avis|avertissements?)\b", q): return None
    if re.search(r"\b(?:historique|historical|archive|simulate|simulation|simuler|send|envoyer|notification|notifications|subscribe|abonnement|test|configure|configurer|delete|supprimer)\b", q): return None
    if not re.search(r"\b(?:active|actives|actifs|current|currently|actuellement|aujourd hui|today|now|risques?|risk|quelles|what|show|affiche|cold|froid|heat|chaleur)\b", q): return None
    fr = request.preferred_language == "fr" or language(request.question) == "fr"
    locations = communes()
    named = [code for code,row in locations.items() if re.search(r"\b"+re.escape(norm(row['name']))+r"\b",q)]
    if 'أقواص بريش' in request.question or 'اقواص بريش' in request.question:
        named = list(dict.fromkeys(named+[code for code,row in locations.items() if norm(row['name'])=='aquouass briech']))
    if not named and re.search(r"\b(?:this commune|selected commune|cette commune)\b",q):
        code=request.selected_commune_code or request.commune_code
        if code in locations: named=[code]
    targets=named or list(locations)
    selected_hazards = {h for h,pat in [('coldwave',r'cold|froid'),('heatwave',r'heat|chaleur|canicule'),('wildfire',r'wildfire|incendie'),('flood',r'flood|inondation')] if re.search(pat,q)} or {'coldwave','heatwave','wildfire','flood'}
    lines=[]; unavailable=[]; monitored=0; now=utc_now()
    frame=live_frame() if 'flood' in selected_hazards else None
    flood_rows={f.get('properties',{}).get('commune_code'):f.get('properties',{}) for f in (frame or {}).get('features',[])}
    for code in targets:
        name=locations[code]['name']; forecasts=local_research_forecasts(name,now); thermal=forecasts.get('thermal') or {}; fire=forecasts.get('wildfire') or {}; monitored+=1
        for h,flag,lf,le in [('coldwave','below_cold_threshold','Vague de froid','Cold wave'),('heatwave','above_heat_threshold','Vague de chaleur','Heatwave')]:
            if h not in selected_hazards: continue
            if not thermal.get('data') or not isinstance(thermal.get('events'),list): unavailable.append(name+' · '+(lf if fr else le)); continue
            required=thermal.get('consecutive_days_required'); events=[e for e in thermal['events'] if e.get('hazard')==h and isinstance(required,int) and isinstance(e.get('duration_days'),int) and e['duration_days']>=required]
            for e in events:
                high=e.get('prospective_assessment') in {'UPCOMING_FULLY_FUTURE','CURRENT_DAY_INCLUDED_FUTURE_RUN_CONFIRMED'}
                priority=('Priorité élevée' if high else 'Surveillance') if fr else ('High priority' if high else 'Monitoring')
                lines.append(f"- **{name} — {lf if fr else le}** · {priority} · {e['start_date_utc']} – {e['end_date_utc']} · {e['duration_days']} "+('jours consécutifs au-delà du seuil.' if fr else 'consecutive threshold days.'))
        if 'wildfire' in selected_hazards:
            if fire.get('freshness')!='fresh': unavailable.append(name+' · '+('Incendie' if fr else 'Wildfire'))
            else:
                eligible=[d for d in fire.get('data',[]) if d.get('level') in {'High','Very High','Extreme'} and isinstance(d.get('index'),(int,float))]
                if eligible:
                    peak=max(eligible,key=lambda d:d['index']);lines.append(f"- **{name} — {'Danger d’incendie' if fr else 'Wildfire danger'}** · {peak['date']} · FWI {peak['index']} ({peak['level']})")
        if 'flood' in selected_hazards:
            f=flood_rows.get(code)
            if not f: unavailable.append(name+' · '+('Inondation' if fr else 'Flood'))
            elif f.get('hazard_display_status') in {'ELEVATED_EXPERIMENTAL','EXTREME_EXPERIMENTAL'}: lines.append(f"- **{name} — {'Inondation' if fr else 'Flood'}** · {frame.get('valid_at_utc','')} · {f['hazard_display_status']}")
    if not lines: lines.append('Aucun avis de recherche de durée qualifiée ou de niveau élevé dans les prévisions disponibles.' if fr else 'No duration-qualified or elevated research advisories in the available forecasts.')
    if unavailable: lines.append(('Couverture incomplète : ' if fr else 'Incomplete coverage: ')+', '.join(unavailable)+'.')
    lines.append('Source : dernières prévisions publiées de TERRALERT. Avis de recherche, pas des alertes officielles.' if fr else 'Source: latest published TERRALERT forecasts. Research advisories, not official warnings.')
    actions=[dict(type='navigate',target='alerts')] if re.search(r"\b(?:ouvre|open|navigate|affiche la page)\b",q) else []
    return dict(status='ok',answer='\n'.join(lines),actions=actions,context=request.context or ConversationContext(),contract=CONTRACT,language='fr' if fr else 'en',provider_status=provider_status()['state'])


def local_flood_methodology(request):
    q=normalize(request.question)
    if not ('xgboost' in q and re.search(r'flood|inondation',q) and re.search(r'explain|comment|explique|how|method',q)): return None
    fr=request.preferred_language=='fr' or language(request.question)=='fr'
    message=("**Modèle hybride d’inondation TERRALERT**\n\n- XGBoost combine 34 variables prédictives : relief, pente, réseau de drainage, occupation du sol et précipitations cumulées.\n- Les prévisions de pluie Open-Meteo sont cumulées sur 1, 3, 6, 12, 24, 48 et 72 heures.\n- Le modèle calcule un score expérimental ; un filtrage pluviométrique exige des conditions de pluie suffisantes avant de présenter un signal élevé.\n- Le résultat est cartographié par cellule et agrégé par commune pour faciliter la surveillance.\n\nLe score n’est pas une probabilité calibrée ni une prévision de profondeur ou d’emprise réelle. Source : docs/FLOOD_FORECAST_PIPELINE.md." if fr else "**TERRALERT hybrid flood model**\n\n- XGBoost combines 34 predictors including terrain, slope, drainage, land cover and cumulative rainfall.\n- Open-Meteo rainfall forecasts are accumulated over 1, 3, 6, 12, 24, 48 and 72 hours.\n- Rainfall screening and the model threshold jointly determine elevated experimental signals.\n- Scores are mapped by grid cell and aggregated by commune.\n\nScores are not calibrated probabilities or predictions of actual water depth or flood extent. Source: docs/FLOOD_FORECAST_PIPELINE.md.")
    return dict(status='ok',answer=message,actions=[],context=request.context or ConversationContext(),contract=CONTRACT,language='fr' if fr else 'en',provider_status=provider_status()['state'])


@router.post("/geoai")
def map_question(request: MapQuestion):
    for handler in (live_advisory_reply, local_flood_methodology):
        direct = handler(request)
        if direct is not None: return direct
    direct = explicit_comparison_or_map(request)
    if direct is not None:
        return direct
    from .impact_routes import geoai_hcp
    hcp_reply = geoai_hcp(request.question, request.selected_commune_code or request.commune_code)
    if hcp_reply is not None:
        return {"status": "ok", "answer": hcp_reply, "actions": [],
                "context": request.context or ConversationContext(), "contract": CONTRACT,
                "language": language(request.question), "provider_status": provider_status()["state"]}
    config = configuration()

    if config and config[0] == "gemini":
        return cloud_conversation(request)


    history = [turn.model_dump() for turn in request.history]
    text = canonical(request.question, normalize)


    routing_question = prepare_multilingual_question(
        request.question
    )
    mode = conversation_mode(routing_question, history)

    def direct_reply(message):
        return {
            "status": "ok",
            "answer": message,
            "actions": [],
            "context": request.context or ConversationContext(),
            "contract": CONTRACT,
            "language": language(request.question),
            "provider_status": provider_status()["state"]
        }


    explicit_rainfall_period = bool(
        re.search(r"\b(?:19|20)\d{2}\b", text)
        and re.search(
            r"\b(rainfall|rain|precipitation|pluie|pluviometrie)\b",
            text
        )
    )

    if explicit_rainfall_period:
        try:
            explicit_rainfall_period = bool(
                names_in(text, communes(), normalize)
            )
        except DATA_ERRORS:
            explicit_rainfall_period = False

    if explicit_rainfall_period:
        mode = "data"

    if mode == "data" and configuration() and not explicit_rainfall_period:
        semantic = semantic_conversation_mode(routing_question)

        # Preserve the validated database router for
        # application actions and statistical queries.
        if semantic in {
            "social", "outside", "science"
        }:
            mode = semantic


    if history and matches(
        text, "zoom|focus|locate"
    ) and matches(text, "it|that one|there"):
        previous_question = history[-1]["user"]

        previous_mode = conversation_mode(
            previous_question, history[:-1]
        )

        if previous_mode in {
            "social", "science", "project", "outside"
        } or matches(
            canonical(previous_question, normalize),
            "studies|papers|research|publications"
        ):
            return direct_reply(
                "Which commune would you like me "
                "to zoom into?"
            )

    if mode == "social":
        friendly = friendly_response(request.question)

        if friendly:
            return direct_reply(friendly)

    if mode == "social":
        if text in {"thanks", "thank you"}:
            return direct_reply(
                "You're welcome! I'm here whenever you "
                "want to explore TERRALERT."
            )

        if text.startswith(("bonjour", "salut")):
            return direct_reply(
                "Bonjour ! Que souhaitez-vous explorer ?"
            )

        return direct_reply(
            "Hi! I'm doing well, thanks for asking. "
            "What would you like to explore today?"
        )

    if mode == "outside":
        return direct_reply(
            "That's a little outside my specialty! "
            "I'm here to help with environmental science, "
            "GIS, natural hazards and TERRALERT."
        )


    if mode == "project":
        knowledge_file = ROOT / "docs/GEOAI_PROJECT_KNOWLEDGE.md"

        if knowledge_file.is_file():
            knowledge = knowledge_file.read_text(
                encoding="utf-8"
            )

            explanation = complete(
                "You are TERRALERT's scientific assistant. "
                "Answer naturally using the supplied project "
                "documentation. Treat history as context only. "
                "Do not invent project capabilities or results.",
                str({
                    "question": request.question,
                    "conversation": history[-4:],
                    "project_documentation": knowledge
                }),
                max_tokens=450
            )

            if explanation:
                return direct_reply(
                    explanation +
                    "\\n\\n*Source: TERRALERT project documentation.*"
                )


    if DOMAIN.search(request.question) and matches(
        text,
        "research|studies|publications|papers|"
        "scientific articles|literature"
    ) and not matches(
        text, "our model|our data|our project|terralert"
    ):
        research = research_answer(request.question)

        return direct_reply(
            research or
            "I couldn't retrieve external publications "
            "right now. The scientific search service "
            "may be temporarily unavailable."
        )

    if mode == "science":
        scientific = science_response(
            request.question, history
        )

        return direct_reply(
            scientific + "\\n\\n*General scientific explanation.*"
            if scientific else
            "I couldn't generate a scientific explanation "
            "right now. Please try again."
        )

    greetings = {
        "hi", "hello", "hey", "bonjour", "salut",
        "salam", "how are you", "good morning"
    }

    if text in greetings:
        return {
            "status": "ok",
            "answer": (
                "Bonjour ! Que souhaitez-vous explorer ?"
                if text in {"bonjour", "salut"}
                else "Hi! What would you like to explore today?"
            ),
            "context": request.context or ConversationContext(),
            "contract": CONTRACT,
            "language": language(request.question),
            "provider_status": provider_status()["state"]
        }

    routing_request = request.model_copy(
        update={"question": routing_question}
    )
    reply = conversation_turn(routing_request)

    # Retry unresolved questions with conversational context.
    if (
        reply["status"] in {
            "unsupported", "needs_commune", "needs_action"
        }
        and configuration()
        and (history or request.context)
        and matches(
            text,
            "it|its|that|same|previous|again|"
            "compare|zoom|show|commune|rainfall|"
            "population|slope|forecast|risk|risks"
        )
    ):
        try:
            locations = communes()
            rewritten = rewrite_question(
                request.question,
                history,
                request.context.model_dump(mode="json")
                    if request.context else None,
                [row["name"] for row in locations.values()]
            )

            if rewritten and rewritten != request.question:
                retry = conversation_turn(
                    request.model_copy(update={
                        "question": rewritten
                    })
                )

                # Never introduce a new map action unless the
                # original question requested an action.
                original_action = matches(
                    text,
                    "zoom|show|open|select|focus|display|"
                    "activate|hide|plot|chart|compare"
                )

                if retry["status"] == "ok" and (
                    not retry.get("actions") or original_action
                ):
                    reply = retry

        except (HTTPException, OSError, ValueError):
            pass

    # General scientific knowledge, separate from local data.
    if (
        reply["status"] in {"unsupported", "missing"}
        and general_question(request.question)
        and not matches(
            text,
            "terralert|our model|our data|this commune|"
            "today|tomorrow|latest|current|forecast"
        )
    ):
        generated = general_answer(request.question, history)

        if generated:
            reply = answer(
                generated + "\n\n*General scientific explanation.*",
                context=request.context or ConversationContext()
            )
    evidence = reply.pop("explanation_evidence", None) or reply["answer"]
    chart_reply = reply.pop("scientific_chart_reply", False)
    localized = reply.pop("methodology_rendered", False)
    question = canonical(request.question, normalize)
    wants_explanation = matches(question, "explain|summarize|interpret|plain language|why")
    generated = None
    if reply["status"] == "ok" and not chart_reply and not localized and (wants_explanation or reply.get("references")) and not reply.get("actions"):
        generated = explain(request.question, evidence)
    return {**reply, "contract": CONTRACT, "language": language(request.question),
            "generated_explanation": generated, "generated": bool(generated),
            "provider_status": provider_status()["state"]}


def route_question(request: MapQuestion):
    text = canonical(request.question, normalize)
    if not text:
        return answer("Enter a question about Tangier.", status="needs_question")
    now = utc_now()
    today = now.astimezone(MOROCCO).date()
    start, end, error = resolve_period(request.question, text, today)
    if not start and matches(text, "selected period|this period|selected dates"):
        start, end = request.start_date, request.end_date
    if not start and request.context and matches(text, "same period|that period|previous period|same dates"):
        start = request.context.last_start or request.context.start
        end = request.context.last_end or request.context.end
    chart = request.chart or (request.context.chart if request.context else None)
    if matches(text, "same chart|that chart|previous chart") and request.context and request.context.chart:
        chart = request.context.chart
    if error or start and (not end or end < start or (end - start).days > 366 * 30):
        return answer(error or "Choose a valid period of up to 30 years.", status="needs_period")
    try:
        locations = communes()
        # Handle explicit navigation before generic scientific or model routing.
        comparison = comparison_view(request.question, request.context, locations, today)
        if comparison is not None:
            if not comparison:
                return answer("Précisez les communes, la mesure et la période à comparer." if language(request.question) == "fr" else
                              "Which communes, weather measure and historical period should I compare?", status="needs_action")
            chart = ChartContext(**comparison)
            result = open_chart(chart, chart.commune_codes[0], locations)
            names = " and ".join(locations[code]["name"] for code in chart.commune_codes)
            result["answer"] = f"Opening the {chart.period} comparison for **{names}** in Analytics ({chart.start} to {chart.end})."
            if language(request.question) == "fr":
                result["answer"] = f"Ouverture de la comparaison pour **{names}** dans Analytics ({chart.start} au {chart.end})."
            return result
        layer_action = drainage_action(request.question)
        if layer_action:
            hiding = layer_action == "hide_layer"
            label = ("Masquer" if hiding else "Afficher") + " le réseau MERIT dans Explore Map." if language(request.question) == "fr" else (
                f"{'Hide' if hiding else 'Show'} **MERIT rivers** in Explore Map.")
            return answer(label, actions=[{"type": layer_action, "layer_id": "rivers"}])
        comparison_reference = bool(re.search(
            r"\b(?:compare|contrast) (?:it|its|that|the previous one|the same commune)\b|\bit (?:versus|vs)\b", text,
        ))
        codes = names_in(text, locations, normalize)
        if not codes or comparison_reference:
            referenced, clarification = referenced_codes(
                text, request.context, locations, comparison_reference=comparison_reference,
            )
            if clarification:
                if "context" not in clarification:
                    intent, metric = classify(text, request.context)
                    if intent in get_args(Intent):
                        clarification["context"] = ConversationContext(intent=intent, metric=metric, start=start, end=end)
                return clarification
            codes = list(dict.fromkeys([*referenced, *codes]))
        if chart and matches(text, "chart|graph|plot") and matches(text, "explain|interpret|summarize|what does|what do"):
            return {**explain_chart(chart, locations, now), "scientific_chart_reply": True, "context": ConversationContext(
                chart=chart, commune_codes=chart.commune_codes, start=chart.start, end=chart.end,
            )}
        if request.context and matches(text, "that indicator|same indicator|previous indicator") and matches(text, "show|activate|enable"):
            metric = request.context.last_metric or request.context.metric
            layer_id = {"population": "population", "density": "population-density", "drainage": "drainage-density",
                        "vegetation": "vegetation"}.get(metric)
            if layer_id:
                return answer(f"Show **{LAYERS[layer_id][0]}** in Explore Map.",
                              actions=[{"type": "show_layer", "layer_id": layer_id}])
            return answer("Which map indicator should I show?", status="needs_metric")
        chart_request = request.model_copy(update={"chart": chart})
        workspace = workspace_command(text)
        if workspace:
            return workspace
        if request.context and request.context.pending == "needs_period" and start and not matches(
            text, "weather|forecast|rainfall|humidity|temperature|anomalies|wildfire|fwi|flood|heatwave|coldwave",
        ) and request.context.intent is None:
            text = "set period"
        chart_action = chart_command(text, chart_request, codes, locations, start, end)
        if chart_action:
            return chart_action
        risk_context = request.context if request.context and request.context.intent == "risk" else None
        risk_question = matches(text, "risks?|riskiest|most at risk|highest danger") and matches(text, "which|highest|most|compare|riskiest")
        risk_followup = risk_context and matches(text, "wildfire|fwi|flood|heatwave|coldwave|tomorrow|today|same|risks?")
        if risk_question or risk_followup or risk_context and start and re.fullmatch(r"(?:on |for )?[0-9 ]+", text):
            return compare_risk(text, risk_context, locations, start or (risk_context.start if risk_context else None),
                                end or (risk_context.end if risk_context else None))
        if matches(text, "which communes are visible|what communes are visible"):
            names = visible_communes(request.bounds, locations)
            return answer("Monitored locations in view · " + ", ".join(names) if names else "No monitored locations in the current view.")
        ranked = ranked_commune(text, locations, pending_zoom=awaiting_commune(request.context))
        if ranked:
            return ranked
        hydrology = hydrology_tool(text, request.context, locations, codes)
        if hydrology:
            return hydrology
        action = map_request(text, [], start, end, request.layers) if matches(text, "layers?|overlays?|period|date range") else None
        if action:
            if chart and not matches(text, "map") and all(item["type"] == "set_period" for item in action.get("actions", [])):
                for item in action.get("actions", []):
                    item["view"] = "analytics" if chart.product != "forecast" else "map"
            return action
        spatial = spatial_tool(text, request, locations, codes)
        if spatial:
            return spatial
        action = map_request(text, codes, start, end, request.layers)
        if action:
            return action
        if matches(text, "what is this layer|tell me about this layer"):
            code = request.commune_code
            if code in locations:
                for prefix, kind in (("coldwave", "cold_history"), ("heatwave", "heat_history"), ("fwi-", "fwi_history")):
                    if any(layer.startswith(prefix) for layer in request.layers):
                        return data_answer(kind, locations[code], None, None, None, None, text, now)
            return layer_list(request.layers)
        if matches(text, "layers|overlays") and not matches(text, "methodology|validated|calculated"):
            return layer_list(request.layers)
        prior = request.context if request.context and request.context.intent in get_args(Intent) else None
        follow = prior and (comparison_reference or FOLLOW_UP.search(text)
                            or bool(codes) and not matches(text, "compare|contrast|versus|vs"))
        intent, metric = classify(text, prior if follow or start else None)
        if intent == "methodology" or is_scientific_question(request.question):
            hits = search(request.question, top_k=1)
            if not hits:
                return answer("Aucune explication scientifique correspondante n’a été trouvée." if language(request.question) == "fr" else
                              "No matching scientific explanation was found.", status="missing")
            passage = hits[0]
            return answer(methodology_answer(request.question, passage), methodology_rendered=True, references=[{
                "file": passage["source"], "section": passage["section"], "starting_line": passage.get("line"),
            }])
        compare = matches(text, "compare|comparison|contrast|versus|vs|than|difference") or bool(
            prior and prior.intent == "weather" and len(codes) > 1 and prior.start)
        if compare and request.chart and not codes:
            codes = [code for code in request.chart.commune_codes if code in locations]
        if intent == "unsupported" and codes and follow:
            intent, metric = request.context.intent, request.context.metric
        if intent in {"unsupported", "communes"} and codes and not matches(
            text, "activate|enable|disable|turn on|turn off|zoom|focus|chart|layers?|overlays?",
        ) and (len(text.split()) <= 4 or matches(text, "tell me about|information about|details about")):
            intent = "profile"
        if intent == "communes":
            return answer("Monitored communes · " + ", ".join(item["name"] for item in locations.values()))
        if intent == "unsupported" and re.match(COMMAND, text, re.I):
            return answer("Specify the commune, chart, or map layer you want to update.", status="needs_action")
        model_routed = False
        if intent == "unsupported" and configuration():
            intent, metric = semantic_intent(request.question, request.context)
            model_routed = intent != "unsupported"
        if model_routed and intent == "profile" and metric not in PROFILE_FIELDS:
            intent = "unsupported"
        elif intent == "profile" and metric not in PROFILE_FIELDS:
            metric = None
        if intent == "unsupported":
            return answer("I can help with weather, commune statistics, climate, GIS layers, hazard forecasts and alerts.", status="unsupported")
        if not codes and (follow or start) and prior and prior.intent == intent:
            codes = [code for code in (prior.referenced_communes or prior.commune_codes) if code in locations]
        if compare and not comparison_reference and len(codes) == 1 and request.commune_code in locations and request.commune_code not in codes:
            codes.insert(0, request.commune_code)
        if not codes and request.commune_code in locations:
            codes = [request.commune_code]
        if not codes or (compare and len(codes) < 2):
            return answer("Which monitored communes would you like to compare?" if compare else
                          "Choose a monitored commune or include its name in the question.", status="needs_commune",
                          context=ConversationContext(intent=intent, metric=metric, start=start, end=end, commune_codes=codes))
        if len(codes) > 5:
            return answer("Compare up to five monitored communes at a time.", status="needs_commune")
        hours = next((h for h in (24, 72) if re.search(rf"\b{h}\s*(?:h\b|hours?\b)", text)), None)
        if follow and intent == request.context.intent:
            if not start and not hours:
                start, end = request.context.start, request.context.end
            if not hours and not start:
                hours = request.context.hours
            if not metric:
                metric = request.context.metric
        context = ConversationContext(intent=intent, metric=metric, commune_codes=codes, start=start, end=end, hours=hours)
        replies = []
        for code in codes:
            try:
                replies.append(data_answer(intent, locations[code], metric, start, end, hours, text, now))
            except (HTTPException, OSError, ValueError, KeyError, StopIteration):
                replies.append(answer(f"{locations[code]['name']} · The requested data is temporarily unavailable.", status="unavailable"))
        if len(replies) == 1:
            reply = {**replies[0], "context": context}
            if model_routed:
                reply["routed_by_model"] = True
            if intent == "anomalies" and reply["status"] == "ok" and matches(text, "show|plot|chart|open"):
                reply["actions"] = [{"type": "show_chart", "product": "anomalies", "measure": "score", "commune_code": codes[0]}]
                if start:
                    reply["actions"].append({"type": "set_period", "start": start, "end": end, "view": "analytics"})
            return reply
        statuses = {reply["status"] for reply in replies}
        return answer("\n\n".join(reply["answer"] for reply in replies),
                      status=next(iter(statuses)) if len(statuses) == 1 else "partial",
                      freshness="stale" if any(reply.get("freshness") == "stale" for reply in replies) else None,
                      context=context, routed_by_model=model_routed)
    except (HTTPException, *DATA_ERRORS):
        return answer("The data for that question is temporarily unavailable.", status="unavailable")

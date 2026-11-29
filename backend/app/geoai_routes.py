"""Map-aware adapter for the team's text retrieval and published products."""
import re
import sys
from datetime import date

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .environment_routes import climatology, communes, live_weather, research_forecasts
from .historical_layers import ROOT, coldwave_indicators, heatwave_exposure, wildfire_fwi_history

# The original assistant also runs as a standalone app from the repository root.
sys.path.insert(0, str(ROOT))
from ai_assistant.chatbot import is_methodology_question
from ai_assistant.data_queries import normalize
from ai_assistant.retrieval import search

router = APIRouter(prefix="/api/environment", tags=["GeoAI"])


class Viewport(BaseModel):
    west: float = Field(ge=-540, le=540)
    south: float = Field(ge=-90, le=90)
    east: float = Field(ge=-540, le=540)
    north: float = Field(ge=-90, le=90)


class MapQuestion(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    commune_code: str | None = Field(default=None, max_length=24)
    layers: list[str] = Field(default_factory=list, max_length=50)
    bounds: Viewport | None = None
    start_date: date | None = None
    end_date: date | None = None


def answer(text, status="ok", **metadata):
    return {"status": status, "answer": text, **metadata}


def historical_answer(kind, code, name):
    choices = {
        "heatwave": (heatwave_exposure, "heatwave_days", "heatwave days"),
        "coldwave": (coldwave_indicators, "coldwave_days", "cold-wave days"),
        "fwi": (wildfire_fwi_history, "fwi_mean", "mean FWI"),
    }
    endpoint, field, label = choices[kind]
    product = endpoint()
    row = next(item for item in product["data"] if item["commune_code"] == code)
    description = f"{row[field]:,} {label}" if kind != "fwi" else f"{label} {row[field]:g} (provisional)"
    return answer(f"{name} · 2001–2025 · {description}.", product=product["metadata"])


def visible_communes(bounds, locations):
    west, east = bounds.west, bounds.east
    return [row["name"] for row in locations.values()
            if west <= float(row["longitude"]) <= east and bounds.south <= float(row["latitude"]) <= bounds.north]


@router.post("/geoai")
def map_question(request: MapQuestion):
    text = normalize(request.question)
    if not text:
        return answer("Enter a question about Tangier.", status="needs_question")
    if is_methodology_question(request.question):
        matches = search(request.question, top_k=2)
        if not matches:
            return answer("No matching explanation was found.", status="unavailable")
        top = matches[0]
        return answer(top["text"], references=[{"file": row["source"], "section": row["section"]} for row in matches])
    try:
        locations = communes()
        if request.bounds and text in {"which communes are visible", "what communes are visible"}:
            names = visible_communes(request.bounds, locations)
            return answer("Commune monitoring locations in this view · " + ", ".join(names) if names
                          else "No commune monitoring locations are in this view.")
        explicit = [row for row in locations.values() if f" {normalize(row['name'])} " in f" {text} "]
        if len(explicit) > 1:
            return answer("Choose one commune for this question.", status="needs_commune")
        selected = explicit[0] if explicit else locations.get(request.commune_code)
        if not selected:
            return answer("Choose a monitored commune or include its name in the question.", status="needs_commune")
        code, name = selected["code"], selected["name"]
        heat = bool(re.search(r"\b(heatwave|heat wave|canicule)s?\b", text))
        cold = bool(re.search(r"\b(coldwave|cold wave)s?\b", text))
        fire = bool(re.search(r"\b(fwi|wildfire|fire weather)\b", text))
        historical = any(word in text for word in ("historical", "history", "baseline", "2001"))
        rainfall = bool(re.search(r"\b(rain|rainfall|precipitation|pluie)\b", text))
        if text in {"what is this layer", "tell me about this layer"}:
            if any(layer.startswith("coldwave") for layer in request.layers):
                return historical_answer("coldwave", code, name)
            if "heatwave" in request.layers:
                return historical_answer("heatwave", code, name)
            if any(layer.startswith("fwi-") for layer in request.layers):
                return historical_answer("fwi", code, name)
        if (heat or cold or fire) and historical:
            return historical_answer("heatwave" if heat else "coldwave" if cold else "fwi", code, name)
        if rainfall and historical:
            product = climatology(code)
            wettest = max(product["data"], key=lambda row: row["precipitation_mean_monthly_mm"])
            month = date(2000, wettest["month"], 1).strftime("%B")
            total = wettest["precipitation_mean_monthly_mm"]
            return answer(f"{name} · {product['start_year']}–{product['end_year']}. "
                          f"{month} had the highest mean monthly rainfall at {total:.1f} mm.",
                          product="Monthly climatology")
        if heat or cold or fire:
            forecasts = research_forecasts(code)
            if fire and forecasts["wildfire"]:
                first = forecasts["wildfire"]["data"][0]
                return answer(f"{name} · {first['date']} UTC · Provisional FWI {first['index']:g} ({first['level']}).",
                              retrieved_at=forecasts["wildfire"]["retrieved_at"])
            if (heat or cold) and forecasts["thermal"]:
                hazard = "heatwave" if heat else "coldwave"
                label = "heatwave" if heat else "cold-wave"
                events = [row for row in forecasts["thermal"]["events"] if row["hazard"] == hazard]
                if not events:
                    return answer(f"{name} · No potential {label} period in the current provisional forecast.",
                                  retrieved_at=forecasts["thermal"]["retrieved_at"])
                windows = ", ".join(f"{row['start_date_utc']}–{row['end_date_utc']} UTC" for row in events)
                return answer(f"{name} · Provisional potential {label} periods · {windows}.",
                              retrieved_at=forecasts["thermal"]["retrieved_at"])
            return answer(f"No current forecast for that hazard is available for {name}.", status="unavailable")
        if rainfall or re.search(r"\b(weather|temperature|wind|humidity|forecast)\b", text):
            if request.start_date or request.end_date:
                return answer("Ask for the next 24 or 72 hours, or ask about historical averages.", status="needs_period")
            data = live_weather(code)
            if rainfall:
                hours = 72 if re.search(r"\b72\b", text) or "72h" in text else 24
                row = next(item for item in data["rainfall"] if item["horizon_hours"] == hours)
                return answer(f"{name} · {row['rainfall_total_mm']:g} mm forecast over {hours} hours.",
                              valid_from=row["window_start_utc"], valid_until=row["window_end_utc"],
                              retrieved_at=data["retrieved_at"], freshness=data["freshness"])
            row = data["hourly"][0]
            return answer(f"{name} · Forecast temperature {row['temperature_c']:g} °C, humidity "
                          f"{row['relative_humidity_pct']:g}%, wind {row['wind_speed_kmh']:g} km/h.",
                          valid_from=row["forecast_time_utc"], retrieved_at=data["retrieved_at"], freshness=data["freshness"])
    except (HTTPException, OSError, ValueError, KeyError, StopIteration):
        return answer("The data for that question is unavailable right now.", status="unavailable")
    return answer("Try asking about weather, 24-hour or 72-hour rainfall, heatwaves, cold waves, or wildfire weather.",
                  status="unsupported")

"""Deterministic intent and period resolution for the monitored communes."""
import re
from calendar import monthrange
from datetime import date, timedelta
from difflib import get_close_matches

ALIASES = {
    "tmrw": "tomorrow", "tmr": "tomorrow", "tmw": "tomorrow", "tomorow": "tomorrow",
    "demain": "tomorrow", "aujourdhui": "today", "hier": "yesterday",
    "wether": "weather", "meteo": "weather", "temp": "temperature", "temps": "temperature",
    "precip": "precipitation", "pluie": "rainfall", "humidite": "humidity",
    "vent": "wind", "pop": "population", "habitants": "population",
    "canicule": "heatwave", "canicules": "heatwaves", "vague de chaleur": "heatwave", "vagues de chaleur": "heatwaves",
    "vague de froid": "cold wave", "vagues de froid": "cold waves", "historique": "historical", "exposition": "exposure",
    "incendie": "wildfire", "inondation": "flood",
    "comparez": "compare", "par rapport": "versus", "hjar enhal": "hjar ennhal",
    "gzenaia": "gueznaia", "gzenaya": "gueznaia", "guezneyya": "gueznaia", "tanger medina": "medina",
}
METRICS = {
    "temperature": r"temperature|temperatures|hotter|warmer|coldest|tmax|tmin",
    "precipitation": r"rain|rains|raining|rainfall|precipitation|wetter|drier",
    "humidity": r"humidity|humid",
    "wind": r"wind|winds|windy|gusts|direction",
    "density": r"density|densite",
    "population": r"population|populated|people",
    "elevation": r"elevation|altitude",
    "slope": r"slope",
    "vegetation": r"vegetation|land cover",
    "drainage": r"drainage|river density",
    "area": r"area|size|larger|smaller",
}
PROFILE_METRICS = {"population", "density", "elevation", "slope", "vegetation", "drainage", "area"}
MONTHS = {name: index for index, name in enumerate(
    ("january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"), 1)}
FOLLOW_UP = re.compile(r"^(?:and\b|what about\b|how about\b|there\b|same\b|it\b|in\s)")


def matches(text, terms):
    return bool(re.search(r"\b(?:" + terms + r")\b", text))


def canonical(text, normalize):
    text = normalize(text)
    for original, replacement in ALIASES.items():
        text = re.sub(r"\b" + re.escape(original) + r"\b", replacement, text)
    return text


def names_in(text, locations, normalize):
    candidates = [(normalize(row["name"]), code) for code, row in locations.items()]
    found = [(position, code) for name, code in candidates
             if (position := f" {text} ".find(f" {name} ")) >= 0]
    if found:
        return [code for _, code in sorted(found)]
    # Fuzz only the phrase naming a commune, never the whole weather or data question.
    suffix = (re.search(r"(?:\b(?:in|for|at|with|versus|vs|than|select|open|focus on|commune of) |^what about |^and )([a-z ]{4,28})$", text)
              or re.fullmatch(r"([a-z ]{4,28})", text))
    if suffix:
        possible = get_close_matches(suffix.group(1).strip(), [name for name, _ in candidates], n=2, cutoff=.80)
        if len(possible) == 1:
            return [code for name, code in candidates if name == possible[0]]
    return []


def resolve_period(raw, text, today):
    dates = re.findall(r"\b\d{4}-\d{2}-\d{2}\b", raw)
    if dates:
        try:
            return date.fromisoformat(dates[0]), date.fromisoformat(dates[-1]), None
        except ValueError:
            return None, None, "Use a valid date in YYYY-MM-DD format."
    relative = (("day after tomorrow|after tomorrow", 2), ("tomorrow", 1), ("today|tonight", 0), ("yesterday", -1))
    for terms, offset in relative:
        if matches(text, terms):
            day = today + timedelta(days=offset)
            return day, day, None
    if matches(text, "next week"):
        start = today + timedelta(days=7 - today.weekday())
        return start, start + timedelta(days=6), None
    if matches(text, "last week"):
        start = today - timedelta(days=today.weekday() + 7)
        return start, start + timedelta(days=6), None
    years = re.search(r"\b((?:19|20)\d{2})(?:\s*(?:[–—-]|to|through|and)\s*((?:19|20)\d{2}))?\b", raw, re.I)
    if years:
        first, final = int(years[1]), int(years[2] or years[1])
        month = next((index for name, index in MONTHS.items() if matches(text, name)), None)
        if month and first == final:
            return date(first, month, 1), date(first, month, monthrange(first, month)[1]), None
        return date(first, 1, 1), date(final, 12, 31), None
    return None, None, None


def classify(text, inherited=None):
    metric = next((name for name, terms in METRICS.items() if matches(text, terms)), None)
    history = matches(text, "historical|history|climate|climatology|baseline|usually|average|typically|recorded")
    method = matches(text, r"methodology|scientific method|algorithm|validation|calibrat\w*|how (?:is|are|do you) .{1,50}(?:calculated|computed|derived|validated|measured)")
    map_display = matches(text, "layer|layers|overlay|overlays|map")
    if method:
        return "methodology", metric
    if matches(text, "weather anomalies|weather anomaly|anomaly scores?|isolation forest|anomalous|anomalies|unusual weather|unusual observations"):
        return "anomalies", None
    if matches(text, "alerts?|warnings?|advisories|watches"):
        return "alerts", None
    if matches(text, "flood|floods|flooding|susceptibility"):
        return "flood", None
    if matches(text, "heat ?waves?"):
        return ("heat_history" if history or matches(text, "frequency|duration|exposure") else "heat_forecast"), None
    if matches(text, "cold ?waves?"):
        return ("cold_history" if history or matches(text, "frequency|duration|elevation|altitude|terrain|dem coverage")
                else "cold_forecast"), None
    if matches(text, "wildfire|wildfires|fwi|fire weather|fires?|thermal detections"):
        if matches(text, "fwi|fire weather"):
            return ("fwi_history" if history else "fwi_forecast"), None
        if matches(text, "forecast|prediction|predict"):
            return "fwi_forecast", None
        return ("fire_archive" if history else "fire_recent"), None
    if metric in PROFILE_METRICS or matches(text, "statistics|profile|commune statistics"):
        return "profile", metric
    if history and (metric or not map_display):
        return "climate", metric
    if metric or matches(text, "weather|forecast|forecasts|tomorrow|today|tonight|yesterday|next week|last week"):
        if inherited and not metric and not matches(text, "weather|forecast|forecasts"):
            return inherited.intent, inherited.metric
        return "weather", metric
    if inherited and (FOLLOW_UP.search(text) or text in {"there", "same"}):
        return inherited.intent, inherited.metric
    if matches(text, "commune|communes"):
        return "communes", None
    return "unsupported", None

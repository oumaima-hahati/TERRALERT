"""Deterministic, read-only routing and evidence presentation for GeoAI."""
from datetime import date
import re
import unicodedata


def plain(text):
    text = unicodedata.normalize('NFKD', text.casefold())
    return ' '.join(re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in text if not unicodedata.combining(c))).split())


def language(question):
    text = plain(question)
    return 'fr' if re.search(r'\b(?:comment|pourquoi|quel(?:le|les|s)?|qu est ce que|explique[rz]?|calcule t on|detecte t on|vagues? de (?:froid|chaleur)|montre(?:z| moi)?|affiche[rz]?|active[rz]|dans les graphiques|cette comparaison|reseau hydrographique|pluviometrie)\b', text) else 'en'


# Explicit references resolve against the last scientific comparison, never the
# currently selected commune or an unrelated chart visible in the browser.
_COMPARE_VIEW = re.compile(
    r'^(?:please )?(?:show(?: me)?|display|open|plot|visualize|chart|graph|'
    r'montre(?:z| moi)?|affiche[rz]?|visualise[rz]?) '
    r'(?:(?:this|that|the (?:last|previous)|our|cette|la derniere) )?'
    r'(?:comparison|comparaison)(?: (?:as|on|in|into|using|dans|sur|en) '
    r'(?:the |a |un |le )?(?:analytics(?: page)?|chart|graph|plot|graphique|analyses?))?'
    r'(?: please)?$'
)


METRIC_MEASURES = {
    'precipitation': 'rainfall_mm', 'temperature': 'temperature_mean_c',
    'humidity': 'humidity_pct', 'wind': 'wind_speed_kmh',
}


def comparison_view(question, context, locations, today):
    """None = unrelated intent, {} = relevant but incomplete, dict = validated chart."""
    if not _COMPARE_VIEW.fullmatch(plain(question)):
        return None
    if not context or context.pending or context.intent not in {'weather', 'climate'}:
        return {}
    measure = METRIC_MEASURES.get(context.metric)
    codes = list(dict.fromkeys(context.commune_codes))
    first, last = context.start, context.end
    if (not measure or not 2 <= len(codes) <= 5 or any(code not in locations for code in codes)
            or not first or not last or not first <= last < today or (last - first).days > 366 * 30):
        return {}
    annual = first.month == 1 and first.day == 1 and last.month == 12 and last.day == 31
    return dict(product='observations', measure=measure, commune_codes=codes,
                start=first, end=last, period='annual' if annual else 'daily')


def drainage_action(question):
    """Bare drainage as an explicit layer action means MERIT rivers, not density."""
    text = plain(question)
    match = re.fullmatch(
        r'(?:please )?(show(?: me)?|display|activate|enable|turn on|open|hide|disable|remove|turn off|'
        r'affiche[rz]?|active[rz]?|desactive[rz]?|masque[rz]?) '
        r'(?:(?:the|le|la|les) )?(?:merit )?(?:drainage(?: (?:layer|network))?|'
        r'(?:couche de )?drainage|reseau hydrographique|river network|merit rivers|rivers)'
        r'(?: (?:layer|on the map|in explore map|sur la carte))?(?: please)?', text)
    if not match:
        return None
    return 'hide_layer' if match[1] in {'hide', 'disable', 'remove', 'turn off', 'desactive', 'desactiver', 'desactivez', 'masque', 'masquer', 'masquez'} else 'show_layer'


def readable_passage(text):
    """Remove Markdown headings without changing the source's factual content."""
    return '\n'.join(line for line in text.splitlines() if not re.match(r'^\s*#{1,6}\s', line)).strip() or text.strip()


def methodology_answer(question, passage):
    """Localize known scientific passages only when supporting facts are present.

    Unknown or revised passages stay verbatim rather than trusting an unchecked
    translation from a small LLM. English generic passages retain source wording.
    """
    fr = language(question) == 'fr'
    raw = readable_passage(passage['text'])
    evidence = plain(raw)
    topic = plain(question)
    source = passage['source']
    if (source.endswith('WILDFIRE_FWI_FINAL_VALIDATION.md') and re.search(r'\b(?:fwi|fire weather|incendie)\b', topic)
            and all(term in evidence for term in ('temperature humidity and wind', 'nasa power', 'chirps v3', 'moisture code', 'warm up', 'independent validation'))):
        if fr:
            return ('Le FWI (Fire Weather Index) est un indice météorologique de danger d’incendie. '
                    'Pour le calcul historique, TERRALERT utilise la température, l’humidité et le vent horaires de NASA POWER, '
                    'ainsi que les précipitations journalières CHIRPS v3. Les codes d’humidité sont mis à jour de manière continue, '
                    'avec une période initiale de stabilisation. Les résultats sont comparés aux détections de feux et aux références locales et saisonnières. '
                    'Les approximations concernant les précipitations et l’échantillonnage météorologique nécessitent une validation indépendante supplémentaire.')
        return ('The historical Fire Weather Index (FWI) uses hourly temperature, humidity and wind from NASA POWER and daily CHIRPS v3 rainfall. '
                'Its moisture codes are carried forward continuously after an initial warm-up. '
                'The resulting index is compared with fire detections and local and seasonal references. '
                'Rainfall timing and weather sampling are approximations that still require independent validation.')
    if (source.endswith('WEATHER_EXTREMES_QA.md') and all(term in evidence for term in
            ('90th percentile', '10th percentile', '3 consecutive days', 'daily maximum', 'daily minimum'))):
        heat = bool(re.search(r'\b(?:heat ?waves?|canicules?|vagues? de chaleur)\b', topic))
        cold = bool(re.search(r'\b(?:cold ?waves?|vagues? de froid)\b', topic))
        both = heat == cold
        if fr:
            parts = []
            if heat or both:
                parts.append('Une vague de chaleur est détectée lorsque la température maximale journalière dépasse le 90e percentile du mois pendant au moins 3 jours consécutifs.')
            if cold or both:
                parts.append('Une vague de froid est détectée lorsque la température minimale journalière reste sous le 10e percentile du mois pendant au moins 3 jours consécutifs.')
            if 'not official' in evidence:
                parts.append('Ce sont des seuils de recherche, et non des seuils officiels d’alerte au Maroc.')
            return ' '.join(parts)
        parts = []
        if heat or both:
            parts.append('A heatwave is detected when the daily maximum temperature exceeds the monthly 90th percentile for at least 3 consecutive days.')
        if cold or both:
            parts.append('A cold wave is detected when the daily minimum temperature remains below the monthly 10th percentile for at least 3 consecutive days.')
        if 'not official' in evidence:
            parts.append('These are research definitions, not official Moroccan warning thresholds.')
        return ' '.join(parts)
    if fr:
        return 'Voici le passage scientifique pertinent. Je conserve le texte original en anglais lorsqu’une traduction vérifiée n’est pas disponible.\n\n' + raw
    return raw

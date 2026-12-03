"""Conservative visual adapter for verified deterministic tool replies.
No LLM calls; unknown reply shapes deliberately remain plain text.
"""
import re
from decimal import Decimal

NUM = r"[0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?"
RANK = re.compile(r"\*\*(?P<name>[^*\n]+)\*\* has the (?P<rank>highest|lowest) (?P<metric>population|mean slope) among the 11 communes at \*\*(?P<value>" + NUM + r")\s*(?P<unit>people|°)\*\*\.?", re.I)
RAIN = re.compile(r"(?P<name>[^·\n]+) · (?P<period>\d{4}[–-]\d{4}) · (?P<month>[A-Za-z]+) was the highest month for mean rainfall (?P<value>" + NUM + r") mm\.?", re.I)
MONTHS = set('January February March April May June July August September October November December'.lower().split())


def visual_from_result(result, names):
    if result.get('status') != 'ok' or result.get('actions'):
        return None
    answer = result.get('answer', '')
    if not isinstance(answer, str):
        return None
    names = {str(n).strip().casefold(): str(n).strip() for n in names}
    match = RANK.fullmatch(answer.strip())
    if match:
        d = match.groupdict()
        name = names.get(d['name'].casefold())
        metric = d['metric'].lower()
        if not name or (metric == 'population') != (d['unit'] == 'people'):
            return None
        value = Decimal(d['value'].replace(',', ''))
        if metric == 'population' and value != value.to_integral_value():
            return None
        if metric == 'mean slope' and value > 90:
            return None
        return dict(type='kpi', title=f"{d['rank'].capitalize()} {metric}", items=[dict(label=name, value=float(value), unit=d['unit'])], source='TERRALERT database')
    lines = [line.strip() for line in answer.splitlines() if line.strip()]
    if not 2 <= len(lines) <= 5:
        return None
    rows = [RAIN.fullmatch(line) for line in lines]
    if not all(rows):
        return None
    rows = [m.groupdict() for m in rows]
    if len({r['period'] for r in rows}) != 1 or len({r['month'].lower() for r in rows}) != 1 or rows[0]['month'].lower() not in MONTHS:
        return None
    items = []
    for r in rows:
        name = names.get(r['name'].strip().casefold())
        if not name or any(i['label'] == name for i in items):
            return None
        items.append(dict(label=name, value=float(Decimal(r['value'].replace(',', ''))), unit='mm'))
    return dict(type='comparison', title=f"Mean {rows[0]['month']} rainfall", period=rows[0]['period'], items=items, source='TERRALERT historical climatology', note='Wettest climatological month only; not annual rainfall or flood risk.')


def ambiguous_location(question, history, names):
    """Block a bare anaphoric map action after non-geographic discussion."""
    if not re.fullmatch(r"\s*(?:please\s+)?(?:zoom(?:\s+in(?:to)?)?|focus(?:\s+on)?|locate)\s+(?:it|that(?:\s+one)?|there)[.!?\s]*", question, re.I):
        return False
    if not history:
        return True
    last = history[-1]
    q = str(last.get('user', '')).lower()
    a = str(last.get('assistant', ''))
    if re.search(r'\b(?:studies|papers|publications|research|literature)\b', q) or 'doi.org/' in a:
        return True
    found = {n.casefold() for n in names if re.search(r'(?<!\w)' + re.escape(n) + r'(?!\w)', a, re.I)}
    return len(found) != 1


def ordered_places(history, names):
    """Chronological mentions from visible turns, not map selection."""
    found = []
    for turn in history:
        for field in ('user', 'assistant'):
            value = str(turn.get(field, ''))
            matches = []
            for name in names:
                match = re.search(r'(?<!\w)' + re.escape(name) + r'(?!\w)', value, re.I)
                if match:
                    matches.append((match.start(), name))
            for _, name in sorted(matches):
                if name not in found:
                    found.append(name)
    return found

"""Topic-filtered scientific literature retrieval."""

import json
import re
import unicodedata

from html import unescape
from urllib.parse import urlencode, quote
from urllib.request import Request, urlopen
from functools import lru_cache
from concurrent.futures import ThreadPoolExecutor


TOPICS = {
    "flood": (
        "flood", "inondation", "flash flood",
        "pluvial flooding", "fluvial flooding"
    ),
    "rainfall": (
        "rainfall", "precipitation", "pluviometr",
        "heavy rain"
    ),
    "climate": (
        "climate", "climat", "global warming"
    ),
    "wildfire": (
        "wildfire", "forest fire", "fire weather",
        "incendie"
    ),
    "heatwave": (
        "heatwave", "heat wave", "canicule",
        "extreme heat"
    ),
    "coldwave": (
        "coldwave", "cold wave", "cold spell",
        "extreme cold"
    ),
    "hydrology": (
        "hydrology", "hydrolog", "hydraulic",
        "runoff", "river flow", "watershed"
    ),
    "gis": (
        "gis", "geospatial", "remote sensing",
        "spatial analysis", "cartography"
    )
}


def normalize(value):
    value = unicodedata.normalize(
        "NFKD", str(value).lower()
    )
    return "".join(
        c for c in value
        if not unicodedata.combining(c)
    )


def contains(text, terms):
    return any(term in text for term in terms)


def clean(value):
    return " ".join(
        unescape(
            re.sub(r"<[^>]+>", " ", value or "")
        ).split()
    )


def fetch_publications(query):
    params = urlencode({
        "query.bibliographic": query[:500],
        "rows": 40,
        "select": (
            "DOI,title,published,"
            "container-title,abstract"
        )
    })

    request = Request(
        "https://api.crossref.org/works?" + params,
        headers={"User-Agent": "TERRALERT/1.0"}
    )

    try:
        with urlopen(request, timeout=10) as response:
            payload = json.loads(
                response.read(8000000)
            )

        papers = []

        for item in payload["message"]["items"]:
            doi = item.get("DOI")
            title = clean(
                (item.get("title") or [""])[0]
            )

            if not doi or not title:
                continue

            dates = item.get(
                "published", {}
            ).get("date-parts", [[]])

            papers.append({
                "doi": doi,
                "title": title,
                "year": dates[0][0]
                    if dates and dates[0] else None,
                "abstract": clean(
                    item.get("abstract")
                )[:4000],
                "url": (
                    "https://doi.org/"
                    + quote(doi, safe="/")
                )
            })

        return papers

    except (
        OSError, ValueError, KeyError,
        TypeError, IndexError
    ):
        return []


def rank_publications(query, papers):
    query = normalize(query)

    requested_topics = [
        topic
        for topic, terms in TOPICS.items()
        if contains(query, terms)
    ]

    # Require the primary hazard or scientific topic.
    priority = [
        "flood", "wildfire", "heatwave",
        "coldwave", "rainfall", "hydrology",
        "climate", "gis"
    ]

    primary = next(
        (topic for topic in priority
         if topic in requested_topics),
        None
    )

    local_query = contains(
        query, ("tangier", "tanger")
    )

    morocco_query = local_query or contains(
        query, ("morocco", "maroc", "moroccan")
    )

    ranked = []

    for paper in papers:
        title = normalize(paper["title"])
        abstract = normalize(
            paper.get("abstract", "")
        )

        evidence = title + " " + abstract

        # Reject geographically relevant but
        # scientifically unrelated publications.
        if primary and not contains(
            evidence, TOPICS[primary]
        ):
            continue

        # No reliable topic filter available.
        if not primary:
            continue

        topic_score = sum(
            4 if contains(title, TOPICS[topic])
            else 2 if contains(
                abstract, TOPICS[topic]
            ) else 0
            for topic in requested_topics
        )

        if contains(
            evidence, ("tangier", "tanger")
        ):
            geography = "Tangier"
            geo_score = 30 if local_query else 15

        elif contains(evidence, (
            "northern morocco", "north morocco",
            "nord du maroc", "tetouan",
            "martil", "assilah", "asilah"
        )):
            geography = "Northern Morocco"
            geo_score = 20 if morocco_query else 0

        elif contains(evidence, (
            "morocco", "moroccan", "maroc"
        )):
            geography = "Morocco"
            geo_score = 12 if morocco_query else 0

        else:
            geography = "International"
            geo_score = 0

        if morocco_query and geography == "International":
            continue

        ranked.append({
            **paper,
            "geography": geography,
            "score": (
                topic_score + geo_score
                + bool(paper.get("abstract"))
            )
        })

    ranked.sort(
        key=lambda paper: paper["score"],
        reverse=True
    )

    return ranked[:5]


@lru_cache(maxsize=64)
def search_publications(query):
    queries = [query]

    normalized = normalize(query)

    if contains(normalized, ("tangier", "tanger")):
        queries.extend([
            re.sub(
                r"\b(tangier|tanger)\b",
                "northern Morocco",
                query, flags=re.I
            ),
            re.sub(
                r"\b(tangier|tanger)\b",
                "",
                query, flags=re.I
            )
        ])

    elif contains(normalized, ("morocco", "maroc")):
        queries.append(
            query + " northern Morocco"
        )

    unique = {}

    with ThreadPoolExecutor(max_workers=3) as pool:
        for results in pool.map(
            fetch_publications,
            dict.fromkeys(queries)
        ):
            for paper in results:
                unique[paper["doi"].lower()] = paper

    return tuple(
        rank_publications(query, unique.values())
    )


def research_answer(question):
    papers = search_publications(prepare_search_query(question))

    if not papers:
        return (
            "I couldn't find sufficiently relevant "
            "publications for this topic and location. "
            "We could broaden the geographical scope "
            "or use different scientific keywords."
        )

    lines = [
        "I found the following potentially relevant "
        "scientific publications:",
        ""
    ]

    for index, paper in enumerate(papers, 1):
        title = re.sub(
            r"[\[\]\r\n]", " ", paper["title"]
        )

        lines.append(
            f"{index}. [{title}]({paper['url']})"
            f" — {paper['year'] or 'Date unavailable'}"
            f"\n   Geographic scope: "
            f"{paper['geography']}"
        )

    lines.append(
        "\n*Source: Crossref. Publication relevance "
        "is estimated from titles and available "
        "abstracts. Full texts have not been verified.*"
    )

    return "\n".join(lines)


def prepare_search_query(question):
    """Remove conversational filler from search queries."""

    text = normalize(question)

    text = re.sub(
        r"\b(?:find|show|give|tell|please|"
        r"can you|could you|me|some|"
        r"studies|papers|articles|"
        r"publications|research|about)\b",
        " ",
        text
    )

    text = re.sub(
        r"\bflooding\b", "flood", text
    )

    text = " ".join(text.split())

    if "flood" in text and not contains(
        text, ("risk", "hazard", "susceptibility",
               "modelling", "modeling", "hydraulic")
    ):
        text += " risk assessment"

    return text

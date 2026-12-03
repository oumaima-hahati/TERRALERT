#!/usr/bin/env python3
"""TERRALERT local scientific document retrieval."""

import math
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
MODEL_DOC = ROOT / "weather_anomaly/README.md"

TOPIC_PATTERNS = {
    "heatwave": r"heat ?waves?|canicules?|vagues? de chaleur",
    "coldwave": r"cold ?waves?|vagues? de froid",
    "wildfire": r"wildfires?|forest fires?|fire weather(?: index)?|fwi|incendies?|feux? de foret",
    "rainfall": r"rainfall|rain|precipitations?|pluies?|pluviometrie",
    "anomaly": r"isolation forest|weather anomalies|anomal(?:y|ies)(?: meteorologiques?)?",
    "flood": r"flood(?:s|ing)?|inondations?|crues?",
    "firms": r"(?:nasa )?firms|satellite thermal detections?",
}
METHOD_WORDS = {
    "calculate", "define", "detect", "explain", "method", "methodology", "measure",
    "validate", "work", "use", "using", "about", "works", "used", "does", "why",
}
METHOD_SYNONYMS = {
    "calculated": "calculate", "computes": "calculate", "compute": "calculate", "computed": "calculate",
    "calcul": "calculate", "calcule": "calculate", "calculees": "calculate",
    "detected": "detect", "detection": "detect", "detecte": "detect", "detectees": "detect",
    "defined": "define", "definition": "define", "defini": "define", "definies": "define",
    "validated": "validate", "validation": "validate", "valide": "validate",
    "explique": "explain", "expliquez": "explain", "methode": "method", "methodologie": "methodology",
    "seuil": "threshold", "seuils": "threshold", "thresholds": "threshold", "confiance": "confidence",
    "trained": "train", "training": "train", "entraine": "train", "entrainement": "train",
    "totals": "total", "heures": "hours",
}
PREFERRED_DOCS = {
    "heatwave": {"WEATHER_EXTREMES_QA.md", "THERMAL_FORECAST_RESEARCH.md"},
    "coldwave": {"WEATHER_EXTREMES_QA.md", "THERMAL_FORECAST_RESEARCH.md"},
    "wildfire": {"WILDFIRE_FWI_FINAL_VALIDATION.md", "WILDFIRE_DANGER_LEVELS.md", "WILDFIRE_FWI_VALIDATION.md"},
    "rainfall": {"SCIENTIFIC_INTEGRATION.md", "FORECAST_AUTOMATION.md"},
    "anomaly": {"weather_anomaly/README.md", "WEATHER_MODEL_DEPLOYMENT.md"},
}

STOPWORDS = {
    "the", "and", "for", "with", "from", "this", "that",
    "what", "which", "how", "does", "are", "was", "were",
    "dans", "avec", "pour", "les", "des", "une", "est",
    "sur", "qui", "que", "comment", "quel", "quelle",
    "de", "du", "la", "le", "un", "en", "et", "to",
    "of", "in", "a", "is", "do", "we", "our", "sont", "ont",
}

def normalized_text(text):
    text = unicodedata.normalize("NFKD", text.casefold())
    text = "".join(char for char in text if not unicodedata.combining(char))
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def tokenize(text):
    text = normalized_text(text)
    for topic, synonyms in TOPIC_PATTERNS.items():
        text = re.sub(r"\b(?:" + synonyms + r")\b", topic, text)
    return [METHOD_SYNONYMS.get(word, word) for word in text.split()
            if len(word) > 2 and word not in STOPWORDS]


def is_scientific_question(question):
    text = normalized_text(question)
    terms = set(tokenize(question))
    if not terms.intersection(TOPIC_PATTERNS):
        return False
    # Explanatory wording must identify a method or a definition. A question
    # such as "How is the weather tomorrow?" still belongs to the weather tool.
    if re.match(r"^(?:what is|what does|qu est ce que|que signifie)\b", text):
        return bool(re.search(r"\b(?:mean|means|define|stand for)\b", text)) or terms <= (
            TOPIC_PATTERNS.keys() | {"index", "stand", "for", "the", "signifie"}
        )
    opener = re.match(r"^(?:how|why|explain|define|comment|explique[sz]?|quel(?:le)?|definition)\b", text)
    if not opener:
        return False
    if terms & {"train", "calculate", "define", "detect", "validate", "method", "methodology"}:
        return True
    description = {"confidence", "danger", "band", "bands", "index", "threshold", "cutoff", "explain"}
    return terms <= TOPIC_PATTERNS.keys() | description and bool(terms & description)


def load_documents():
    chunks = []

    paths = sorted(DOCS.glob("*.md"))
    if MODEL_DOC.is_file():
        paths.append(MODEL_DOC)

    for path in paths:
        lines = path.read_text(
            encoding="utf-8"
        ).splitlines()

        section = path.stem
        buffer = []
        start_line = 1

        def save_chunk():
            if buffer:
                content = "\n".join(buffer).strip()
                if any(line.strip() and not line.startswith("#") for line in buffer):
                    chunks.append({
                        "source": path.relative_to(ROOT).as_posix(),
                        "section": section,
                        "line": start_line,
                        "text": content,
                    })

        for line_number, line in enumerate(lines, 1):
            if line.startswith("#"):
                save_chunk()
                buffer = []
                section = line.lstrip("# ").strip()
                start_line = line_number
            elif not buffer:
                start_line = line_number

            buffer.append(line)

            if len(buffer) >= 16:
                save_chunk()
                buffer = []
                start_line = line_number + 1

        save_chunk()

    return chunks

def search(question, top_k=3):
    documents = load_documents()
    query_terms = set(tokenize(question))
    topics = query_terms & TOPIC_PATTERNS.keys()
    subject = query_terms - METHOD_WORDS
    if not documents or not subject:
        return []

    vectors = [Counter(tokenize(document["text"])) for document in documents]
    frequencies = Counter(term for vector in vectors for term in vector)
    asks_for_method = is_scientific_question(question) or bool(query_terms & METHOD_WORDS)
    scored = []
    for document, vector in zip(documents, vectors):
        heading = set(tokenize(document["section"]))
        terms = vector.keys() | heading
        if not subject & terms or (topics and not topics & terms):
            continue
        if not topics and len(subject & terms) < max(1, math.ceil(len(subject) * 2 / 3)):
            continue

        score = sum(
            (1 + math.log(vector[term])) * (math.log((len(documents) + 1) / (frequencies[term] + 1)) + 1)
            for term in query_terms & vector.keys()
        )
        score += 1.5 * len(subject & heading)
        if asks_for_method and any(word in heading for word in ("methodology", "method", "train")):
            score += 6
        source = document["source"]
        if any(source in PREFERRED_DOCS.get(topic, ()) or Path(source).name in PREFERRED_DOCS.get(topic, ())
               for topic in topics):
            score += 3
        if topics & {"heatwave", "coldwave"} and asks_for_method and "forecast" not in subject and source.endswith("/WEATHER_EXTREMES_QA.md"):
            score += 3
        if score > 0:
            scored.append((score, document))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [{"score": round(score, 3), **document} for score, document in scored[:top_k]]


if __name__ == "__main__":
    question = " ".join(sys.argv[1:]).strip()

    if not question:
        question = (
            "How does TERRALERT validate wildfire danger?"
        )

    print("=== TERRALERT DOCUMENT RETRIEVAL ===")
    print("Question:", question)
    print("Documents:", len(list(DOCS.glob("*.md"))))

    results = search(question)

    if not results:
        print("\nNo matching scientific passage found.")
    else:
        for i, result in enumerate(results, 1):
            print(f"\n=== SOURCE {i} ===")
            print("File:", result["source"])
            print("Section:", result["section"])
            print("Starting line:", result["line"])
            print("Relevance score:", result["score"])
            print(
                "Passage:",
                result["text"][:700]
            )

#!/usr/bin/env python3
"""Compatibility interface for the original TERRALERT chatbot prototype."""

import json
import re
import sqlite3
import sys
from pathlib import Path

if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ai_assistant.data_queries import query as query_data
from ai_assistant.llm_adapter import generate
from ai_assistant.retrieval import is_scientific_question, search as search_docs


def normalize_question(question):
    return question.strip().lower()


def is_methodology_question(question):
    q = normalize_question(question)

    patterns = [
        r"\bhow (does|do|are|is)\b",
        r"\bmethodolog",
        r"\bexplain\b",
        r"\bdefinition\b",
        r"\bthreshold",
        r"\bvalidate\b",
        r"\bvalidation\b",
        r"\bcomment\b",
        r"\bméthod",
        r"\bmethode\b",
        r"\bexpliqu",
        r"\bdéfini",
        r"\bseuil",
        r"\bcalcul",
    ]

    return any(re.search(p, q) for p in patterns)


def answer(question):
    question = question.strip()

    if not question:
        return {
            "status": "INVALID_QUESTION",
            "answer": "Please enter a question."
        }

    if is_scientific_question(question) or is_methodology_question(question):
        passages = search_docs(question, top_k=3)

        if not passages:
            return {
                "status": "NO_DOCUMENT_MATCH",
                "answer": (
                    "I could not find supporting information "
                    "in the TERRALERT scientific documentation."
                ),
                "sources": [],
            }

        top = passages[0]

        generated = generate(question, top["text"])

        return {
            "status": "SUCCESS",
            "mode": "DOCUMENT_RETRIEVAL",
            "answer": generated["answer"],
            "generation_mode": generated["mode"],
            "llm_used": generated["llm_used"],
            "sources": [
                {
                    "file": p["source"],
                    "section": p["section"],
                    "starting_line": p["line"],
                    "score": p["score"],
                }
                for p in passages
            ],
            "note": ("Generated from retrieved evidence." if generated["llm_used"]
                     else "Passage retrieved from the scientific documentation."),
        }

    try:
        data = query_data(question)
    except (OSError, sqlite3.Error, ValueError, KeyError) as exc:
        return {
            "status": "DATA_ERROR",
            "answer": str(exc),
            "sources": [],
        }

    if data["status"] == "SUCCESS":
        return {
            "status": "SUCCESS",
            "mode": "STRUCTURED_DATA",
            "answer": data["answer"],
            "sources": [{
                "file": data["source_file"],
                "type": "TERRALERT_DATASET",
            }],
            "data": data,
        }

    return {
        "status": data["status"],
        "answer": data["answer"],
        "sources": [],
    }


if __name__ == "__main__":
    question = " ".join(sys.argv[1:])

    if not question:
        raise SystemExit(
            'Usage: python ai_assistant/chatbot.py "question"'
        )

    print(json.dumps(
        answer(question),
        indent=2,
        ensure_ascii=False
    ))

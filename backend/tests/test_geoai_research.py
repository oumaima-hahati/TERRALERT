from app.geoai_research import rank_publications


def paper(title, abstract=""):
    return {
        "title": title,
        "abstract": abstract,
        "year": 2024
    }


def test_reject_unrelated_tangier_paper():
    results = rank_publications(
        "flood susceptibility Tangier Morocco",
        [
            paper("Medical students in Tangier Morocco"),
            paper("Flood susceptibility in Tetouan Morocco")
        ]
    )

    assert len(results) == 1
    assert "Flood" in results[0]["title"]


def test_prioritize_local_research():
    results = rank_publications(
        "flood risk Tangier Morocco",
        [
            paper("Flood risk in Morocco"),
            paper("Flood susceptibility in Tangier Morocco")
        ]
    )

    assert results[0]["geography"] == "Tangier"


def test_reject_unrelated_countries():
    results = rank_publications(
        "flood risk Morocco",
        [
            paper("Flood modelling in India"),
            paper("Flood risk in Morocco")
        ]
    )

    assert len(results) == 1


def test_no_irrelevant_fallback():
    results = rank_publications(
        "flood susceptibility Tangier Morocco",
        [
            paper("Medical research in Tangier"),
            paper("Population of Tangier")
        ]
    )

    assert results == []


def test_abstract_topic_matching():
    results = rank_publications(
        "flood risk Morocco",
        [
            paper(
                "Environmental modelling in Morocco",
                "A study of flood susceptibility."
            )
        ]
    )

    assert len(results) == 1

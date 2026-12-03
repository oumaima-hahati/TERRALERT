from unittest.mock import patch
from fastapi.testclient import TestClient
from app.main import app


def test_historical_rainfall_bypasses_semantic_router():
    config = ("openai", "https://example.invalid", "test-model", "test-key")

    with TestClient(app) as client, \
         patch("app.geoai_routes.configuration", return_value=config), \
         patch("app.geoai_routes.provider_status", return_value={"state": "available"}), \
         patch("app.geoai_routes.semantic_conversation_mode", return_value="science") as semantic, \
         patch("app.geoai_routes.science_response") as science:

        result = client.post("/api/environment/geoai", json={
            "question": "Explain rainfall in Hjar Ennhal in 2025"
        }).json()

        assert result["status"] == "ok"
        assert "885.47 mm" in result["answer"]
        semantic.assert_not_called()
        science.assert_not_called()


def test_general_rainfall_explanation_preserved():
    with TestClient(app) as client, \
         patch("app.geoai_routes.configuration", return_value=None), \
         patch("app.geoai_routes.science_response", return_value="Scientific explanation.") as science:

        result = client.post("/api/environment/geoai", json={
            "question": "Explain how rainfall measurement methods evolved in 2025"
        }).json()

        assert "Scientific explanation." in result["answer"]
        science.assert_called_once()

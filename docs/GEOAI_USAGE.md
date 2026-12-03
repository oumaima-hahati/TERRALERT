# TERRALERT — GeoAI and 3D simulation

## Team setup

Use the existing TERRALERT backend, frontend, PostGIS and scientific-worker setup. This release adds cloud conversational inference; it does not replace the scientific hazard models or their data pipeline.

1. Pull the merged release (or check out the feature branch for review).
2. Create a personal API key at https://aistudio.google.com/apikey. Verify free-tier eligibility in AI Studio; keep paid billing disabled. Available quota can change.
3. Add or update these variables in your private `backend/.env` (do not overwrite your other settings):

```dotenv
TERRALERT_WEB_LLM_PROVIDER=gemini
TERRALERT_GEMINI_MODEL=gemini-3.5-flash-lite
TERRALERT_GEMINI_API_KEY=your_private_key
```

Never commit keys, share them in chat or expose them to the frontend. A ChatGPT subscription is not needed for this Gemini API. No Ollama installation is required when Gemini is configured. Internet access is needed for cloud inference and Crossref research. Free quota exhaustion or provider errors may temporarily disable AI responses; no paid fallback should be enabled. Avoid sensitive information in cloud prompts.

4. Restart the existing FastAPI process using `backend/.env` (do not start a second process on the same port).
5. From the repository root, run `node scripts/build_3d_frontend.mjs` to build and copy the 3D source into the frontend public directory. Install frontend dependencies using `npm ci` in `frontend` if needed, then use the existing `npm run dev` or `npm run build` commands. Use a Node version supported by the module's Vite dependency (Node 22.12+ recommended). Rebuild the simulation after changing its source. Generated bundles are excluded from Git.
6. Open GeoAI using the sparkle icon and start a new conversation. Verify that its model status is active.

## Example commands

| Capability | Example |
| --- | --- |
| Conversation | Salam khoya, labas? |
| Science | Explain Manning's equation and our 3D simulation. |
| Arabic/Darija | شنو هو خطر الفيضانات |
| Population KPI | Which commune has the highest population? |
| Contextual action | Zoom into it. |
| Rainfall comparison | Compare its historical rainfall with Gueznaia. |
| Terrain KPI | Which commune has the highest mean slope? |
| Layer controls | Show watersheds and rivers. |
| Basemap | Switch to street view. |
| Theme | Switch to light mode. |
| Historical range | Show rainfall from January to March 2024. |
| Date reset | Clear date filter. |
| Forecast | Show flood forecast. |
| Combined command | Zoom into Dar Chaoui, show watersheds and set the date to November 15, 2025. |
| Research | Find scientific studies about flooding in northern Morocco. |
| Navigation | Open 3D Simulation. |

## Scientific and interface boundaries

- Static layers and fixed historical products do not acquire a date selector. Historical weather filtering and forecast validity times are separate controls.
- The flood index is experimental, not a calibrated probability or a validated inundation boundary. The 3D hydraulic demonstration is illustrative, based on assumed rectangular-channel geometry and Manning normal depth, and independent of operational forecast scores.
- Visual indicators and supported comparisons derive from existing tool results, not invented model values. The November rainfall comparison is not an annual total or flood-risk ranking.
- Crossref results are candidate publications based on titles and available abstracts; full text and peer-review status are not independently verified.
- Memory is limited to recent conversation/context. It may distinguish the first statistically discussed commune from the first navigation target; permanent memory is not implemented.
- Individual 3D sliders and independent forecast/analytics date selectors are not universally controllable by GeoAI. Advanced research synthesis and arbitrary charts are future work.
- Use official emergency warnings for real-world decisions.

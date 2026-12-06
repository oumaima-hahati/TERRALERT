# TERRALERT V1 — Notification, bilingual interface and GeoAI update

## Delivered functionality
- Automatic authorized Gmail SMTP and Telegram advisories for flood, wildfire, heatwave and cold wave, with priority and hazard subscriptions, fresh-forecast checks and duplicate suppression.
- Telegram username invitations require the recipient to press Start once. Recipient chat IDs are stored privately. Per-recipient EN/FR message preference, bilingual simulation previews and labeled manual simulations.
- EN/FR dashboard preference, translated primary interface and embedded 3D simulation controls; simulation values survive language switching.
- GeoAI live page context, commune/chart context, numerical peak explanations, forecast hour, illustrative hydraulic parameters and aggregate notification status. Explicit compound map commands execute supported actions; an unspecified commune requires clarification. Facility comparisons use spatial assignment of the existing OSM layer, not invented university counts.
- Dedicated non-root Docker notification service, persistent state, administrator-protected management and a separate aggregate status endpoint.

## Acceptance boundaries
Manual Gmail and Telegram receipt was confirmed in the experiment. Automatic delivery on a genuinely qualifying forecast and production transport receipt still require observation. Research advisories are not official emergency warnings; the 3D scene is illustrative. University-specific rankings are unavailable. Translation coverage is not guaranteed for every dynamic string or general model response. Cloud AI availability remains provider-dependent. Facility counts reflect mapped OSM records, not a complete census.

## Deployment
See deploy/compose.yaml and docs/NOTIFICATIONS.md. Preserve the existing PostGIS database, forecast publications, model artifacts, and delivery ledger. Never run two workers using the same bot. Keep secrets and personal recipient state outside Git and build contexts. Use HTTPS and administrator authorization for shared deployments.

## Tests
Run the frontend notification service, advisory, i18n and GeoAI test suites. Validate Docker health, access control, both language choices, all pages and real transports before enabling automatic delivery.

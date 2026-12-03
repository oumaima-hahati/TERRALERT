# TERRALERT project instructions

## Apply relevant skills automatically

- At the start of every task, discover the skills available in the active environment and select those whose stated purpose matches the work. Apply relevant skills without asking the user to activate them.
- Before implementation, read each selected `SKILL.md` and inspect the supporting references and dependencies required for the intended workflow. Report missing files, tools, packages, or companion skills and identify which part of the workflow they affect. Use the documented workflows whose prerequisites are available.
- Briefly report which skills were selected and why. If none apply, say so.

## Frontend work

- Prioritize `web-design-engineer` for visual implementation, `better-layout` for layout, `critique-composition` for rendered composition, and relevant animation skills when the task involves motion.
- Use `better-interface`, `tastemaker`, and `emil-design-eng` when relevant and when their required references and dependencies are available.
- Apply landing-page conversion patterns or cinematic marketing effects to scientific dashboards only when the user explicitly requests them.

## Preserve scientific and operational integrity

- Preserve scientific models, validated datasets, backend contracts, prediction logic, existing functionality, API credentials, and experimental safety constraints. Keep UI changes independent of scientific and backend behavior.
- Keep API credentials private. Do not expose them in source, screenshots, logs, or reports.

## Verify visual changes

- Capture browser screenshots of the affected views and relevant viewport sizes. Check the rendered interface for accessibility, including keyboard operation, visible focus, contrast, and reduced-motion behavior where applicable.
- Run the relevant regression tests and the production build. Report the checks and results, including any verification that could not be completed.

## Git workflow

- Never push directly to `main`. Use a separate branch and a pull request for changes intended for `main`.

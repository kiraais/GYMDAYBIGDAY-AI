# GYMDAYBIGDAY AI development

- Read PROJECT_REQUIREMENTS.md, IMPLEMENTATION_PLAN.md, and DEVELOPMENT_LOG.md before scoped changes.
- Keep Express, Bootstrap, Supabase Auth and PostgreSQL, Chart.js, jsPDF, and the official Google Gen AI SDK.
- Use the signed-in user's Supabase session for private data. Preserve RLS and managed Auth. Add database changes as numbered, non-destructive migrations.
- Keep credentials in ignored environment files or service secrets. Use fictional data and explicit permission for live account changes, deployment, or external account access.
- Run npm test and record actual results and blocked checks in docs/TESTING.md and DEVELOPMENT_LOG.md.

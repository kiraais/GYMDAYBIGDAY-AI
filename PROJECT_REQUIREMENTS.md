# Project requirements

GYMDAYBIGDAY AI must use PostgreSQL on the Supabase Free Plan, Supabase Auth, the Supabase JavaScript SDK, and Node.js with Express. The application uses a project URL and publishable key with a signed-in user's access token. Supabase Auth manages passwords.

- Support fitness onboarding, preferences, and private goal tracking.
- Provide an authenticated, read-only exercise catalog searchable by muscle group.
- Support daily plans and weekly views, and record completed sessions and individual exercise sets separately.
- Preserve successive fitness measurements and distinguish generated recommendations from rule-based recommendations.
- Enforce ownership with RLS, validate data through PostgreSQL constraints, and reject links across accounts.
- Provide a read-only authenticated connectivity endpoint and a documented Supabase verification procedure.

[Database design and acceptance constraints](docs/DATABASE.md)

## Application scope

Rodriguez and Sarol are developing the platform for Applications Development and Emerging Technologies. The dashboard uses HTML, CSS, JavaScript, and Bootstrap. Chart.js renders progress analytics from user-owned records. Express runs ARANGCO AI retrieval and the offline-trained workout ranker locally, with rule-based workout fallback. The academic app defaults to adults and uses fictional profiles for testing and demonstrations.

The application must support account verification and recovery, profile onboarding, exercise browsing, scheduling and logging, fitness goals, on-screen progress analytics, and optional AI guidance. A single public HTTPS address on Render Free is the delivery target.

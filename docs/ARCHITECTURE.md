# Application architecture

The Express integration creates a Supabase JavaScript client for each authenticated request. The client sends the publishable key for project access and the user's bearer token for authorization. Supabase Auth validates the token. The Data API uses the authenticated database role, and PostgreSQL applies the table's RLS policies and constraints.

```mermaid
flowchart LR
    App[Application client] -->|Sign-in| Auth[Supabase Auth]
    Auth -->|User access token| App
    App -->|Bearer token| Express[Express API]
    Express -->|Verify session| Auth
    Express -->|Publishable key and user token| API[Supabase Data API]
    API --> DB[PostgreSQL with RLS]
```

The configured endpoint checks session validity and reads a seeded catalog slug. It returns only connectivity status. Product modules can use the same user-scoped client for onboarding, goal tracking, catalog browsing, planning, workout logging, measurement history, and saving recommendations. Recommendation generation belongs in application code. The database stores the resulting payload and its source.

[Table relationships and setup](DATABASE.md) · [Supabase server-side client setup](https://supabase.com/docs/reference/javascript/auth)

## Application modules

Express serves the same-origin browser app and JSON API. The browser uses Supabase Auth for session storage, email verification, and password recovery. API routes verify bearer tokens before using a request-scoped Supabase client. The authenticated UUID comes from the verified session. The API uses PostgreSQL's ownership policies and an invoker function for atomic workout saves.

The browser builds progress charts from the authenticated fitness response. ARANGCO AI classifies and retrieves on the Express server. Only member requests for personal information trigger the relevant user-scoped database reads. The rule-based workout generator continues independently when the local model cannot load. The service uses a restrictive Content Security Policy, bounded JSON bodies, rate limits, and generic upstream errors. [Local AI architecture](AI_ARCHITECTURE.md)

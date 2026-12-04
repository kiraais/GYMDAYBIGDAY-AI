<<<<<<< HEAD
# GYMDAYBIGDAY AI

An academic fitness and workout management platform by Rodriguez & Sarol for Applications Development and Emerging Technologies. The Express service serves the Bootstrap dashboard, authenticated fitness API, and Gemini integration from one origin.

## Local setup

1. Use Node.js 22 or later. Run `npm ci`.
2. Apply the initial schema in Supabase if needed, then apply the workout operations migration. Follow [Database setup](docs/DATABASE.md).
3. Create `.env` from [.env.example](.env.example). Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Enable email and password authentication in Supabase and authorize the local redirects listed in the deployment guide.
4. Optionally provide a free-tier `GEMINI_API_KEY` and `GEMINI_MODEL`. The rule-based workout generator and other fitness features are available without Gemini.
5. Run `npm start` and open [localhost on port 3000](http://localhost:3000). Run `npm test` for local tests. In Windows PowerShell, use `npm.cmd` if script execution is disabled.

`GET /health` checks the process. `GET /health/database` verifies a valid Supabase bearer token and reads a seeded catalog row. The web application uses Supabase for account creation, email confirmation, login, and password recovery.

- [Deployment to Render](docs/DEPLOYMENT.md)
- [Algorithm and Gemini](docs/AI_INTEGRATION.md)
- [Test results and live acceptance steps](docs/TESTING.md)
=======
# GYMDAYBIGDAY-AI
gym ai project 
>>>>>>> b6651207228d2e9feea39b9d3563d41f2da9d8c1

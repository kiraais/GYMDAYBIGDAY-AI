# GYMDAYBIGDAY AI

An academic fitness and workout management platform by Rodriguez & Sarol for Applications Development and Emerging Technologies. Express serves the Bootstrap dashboard, authenticated fitness API, and local ARANGCO AI inference from one origin.

## Local setup

1. Use Node.js 22 or later. Run `npm ci`.
2. Apply the Supabase setup and missing migrations through 10. Follow [Database setup](docs/DATABASE.md).
3. Create `.env` from [.env.example](.env.example). Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Enable email and password authentication in Supabase and authorize the local redirects listed in the deployment guide.
4. Run `npm start` and open [localhost on port 3000](http://localhost:3000), or use `npm run dev` for port 3001. Run `npm test` for local tests. In Windows PowerShell, use `npm.cmd` if script execution is disabled.

`GET /health` checks the process. `GET /health/database` verifies a valid Supabase bearer token and reads a seeded catalog row. The web application uses Supabase for account creation, email confirmation, login, and password recovery.

- [Deployment to Render](docs/DEPLOYMENT.md)
- [Local AI architecture](docs/AI_ARCHITECTURE.md)
- [Model training and evaluation](docs/MODEL_TRAINING.md)
- [Test results and live acceptance steps](docs/TESTING.md)

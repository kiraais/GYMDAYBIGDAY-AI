# Deploy on Render

## Database and authentication

1. Complete the Supabase installation in [DATABASE](DATABASE.md), including migration 05. Run the metadata validation and check the application with fictional test accounts.
2. In Supabase, enable the email provider and choose the email confirmation settings for your test project. Use authorized team test addresses when relying on Supabase's built-in email service. Confirm the service limits and configure a suitable SMTP provider if required for broader email delivery. [Supabase Auth SMTP](https://supabase.com/docs/guides/auth/auth-smtp)

## Render Web Service

1. Create an authorized GitHub repository and push the project files. Include `package-lock.json`. Keep `.env` and `node_modules` untracked.
2. In Render, create a **Web Service** linked to the repository. Select **Node** as the runtime and **Free** as the instance type. Use the repository root, `npm ci` for the build command, `npm start` for the start command, and `/health` for the health check. The included [Render blueprint](../render.yaml) declares these settings for the Blueprint workflow. [Render Web Services](https://render.com/docs/web-services)
3. Set `NODE_ENV=production`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY` in Render. Set `GEMINI_API_KEY` as a secret and `GEMINI_MODEL=gemini-3.1-flash-lite` if using Gemini. Render supplies `PORT`.
4. Deploy, then copy the HTTPS service URL from Render. In Supabase Auth URL Configuration, set **Site URL** to that HTTPS origin. Add that origin with trailing `/` and with `/?reset=1` to the allowed redirects. For local testing, also allow `http://localhost:3000/` and `http://localhost:3000/?reset=1`. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
5. Visit the public URL, check `/health`, register a fictional test account, and verify email confirmation and password recovery redirect to the correct host. Complete the full acceptance path in [TESTING](TESTING.md) and record the verified public URL.

Render's Free service may sleep and take time to respond on the first request. Usage limits apply to hosting and Gemini, and Supabase projects are subject to their plan limits. This deployment guide uses the provider-provided HTTPS address. [Render Free plan](https://render.com/docs/free)

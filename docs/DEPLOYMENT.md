# Deploy on Render

## Database and authentication

1. Complete the Supabase installation through migration 10. V4 adds no schema migration. Run the metadata validation and check the application with fictional test accounts. [Database setup](DATABASE.md)
2. In Supabase, enable the email provider and choose the email confirmation settings for your test project. Use authorized team test addresses when relying on Supabase's built-in email service. Confirm the service limits and configure a suitable SMTP provider if required for broader email delivery. [Supabase Auth SMTP](https://supabase.com/docs/guides/auth/auth-smtp)

## Render Web Service

1. Create an authorized GitHub repository and push the project files. Include `package-lock.json`. Keep `.env` and `node_modules` untracked.
2. In Render, create a **Web Service** linked to the repository. Select **Node** as the runtime and **Free** as the instance type. Use the repository root, `npm ci` for the build command, `npm start` for the start command, and `/health` for the health check. The included [Render blueprint](../render.yaml) declares these settings for the Blueprint workflow. [Render Web Services](https://render.com/docs/web-services)
3. Set `NODE_ENV=production`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY` in Render. Render supplies `PORT`. Local AI loads from the deployed `ai/` artifacts using Node. Include those files in the deployment. You can remove legacy provider variables from the service settings after deploying this revision.
4. Deploy, then copy the HTTPS service URL from Render. In Supabase Auth URL Configuration, set **Site URL** to that HTTPS origin. Add that origin with trailing `/` and with `/?reset=1` to the allowed redirects. For local testing, also allow `http://localhost:3000/` and `http://localhost:3000/?reset=1`. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
5. Visit the public URL, check `/health`, register a fictional test account, and verify email confirmation and password recovery redirect to the correct host. Complete the full acceptance path in [TESTING](TESTING.md) and record the verified public URL.

Render's Free service may sleep and take time to respond on the first request. Supabase projects are subject to their plan limits. [Render Free plan](https://render.com/docs/free)

## Password recovery on Render

For this deployment set the Supabase Auth Site URL to `https://gymdaybigday-ai.onrender.com` and allow `https://gymdaybigday-ai.onrender.com/?reset=1` and `https://gymdaybigday-ai.onrender.com/`. Use the standard recovery email template with `{{ .ConfirmationURL }}`. Remove any hardcoded local email links. Request a fresh link after saving the settings.

Registration, password changes and recovery requests have no application cooldown. Supabase Auth enforces its own limits. Review Authentication → Rate Limits for project quotas. For immediate sign-in in a test project, open Authentication → Providers → Email, disable Confirm email and save. This allows registration without proving ownership of the email address. Re-enable confirmation before accepting real users. Recovery emails remain subject to provider quotas.

Allow the exact public /?reset=1 URL in Supabase Auth redirect settings. The server uses RENDER_EXTERNAL_URL by default. Set APP_URL to the public HTTPS origin for a custom domain or to override the local localhost default. Email delivery is managed by Supabase Auth. Check Render logs for [recovery] and Supabase Auth logs for SMTP details if the provider returns a generic error.

For an isolated demo project only, provision a confirmed, disposable gymday-reset@example.com Auth user with no admin rights or private data. Set RESET_DEMO=true and SUPABASE_SECRET_KEY to that project's server-only secret in Render or an ignored local .env. Anyone who can reach this deployment can sign into and change the password of this demo account. Never enable this on a shared production project. Disable RESET_DEMO and remove the secret after testing.

Request a link for that exact address and click Set new password. The demo skips email and verifies a single-use Supabase recovery token. Other addresses always require inbox access. No SQL migration is needed.

## ARANGCO knowledge index

Use migration 12 and follow the admin indexing workflow in [RAG setup](RAG_IMPLEMENTATION.md). Configure optional Gemini generation and embedding settings as Render service environment variables. Embeddings persist in Supabase. The Render startup command remains npm start.

## Self-service email verification and recovery

Apply [migration 14](../database/14_confirmed_member_profiles.sql) after migration 13 in the project SQL Editor. New confirmed users receive a starter profile. Fitness Profile onboarding collects the user's own details. The trigger preserves existing profiles and grants no admin membership.

In Authentication ? Sign In / Providers, enable the Email provider and new sign-ups and keep Confirm email enabled. In Authentication ? URL Configuration, use https://gymdaybigday-ai.onrender.com as the Site URL. Allow its root and /?reset=1 URLs. For the local preview add http://localhost:3001/ and http://localhost:3001/?reset=1.

In Authentication ? Email ? Templates, use the Supabase ConfirmationURL placeholder in the Confirm signup and Reset password email links. In SMTP Settings, use credentials issued by your sending provider. For the existing Gmail setup, use smtp.gmail.com, port 465, the same full Gmail address for sender and username, and an App Password generated for that account. Enter it directly in the dashboard. In Authentication ? Rate Limits, review the email allowance and cooldown. Check Auth Logs for the latest /signup, /resend, or /recover error. Provider failures for public recovery requests are logged with account data redacted.

A project account with permission to manage Auth settings and run migrations in SQL Editor is needed for these dashboard steps. Verify delivery with a new test inbox you control, then confirm the email, complete onboarding, and test password recovery.

### Account confirmation screen

In Authentication ? URL Configuration, add https://gymdaybigday-ai.onrender.com/?verify=1 and http://localhost:3001/?verify=1 to the redirect allowlist. Keep the existing root and password-reset callback URLs. Confirm Signup and Reset Password templates should link through the Supabase ConfirmationURL placeholder. Apply database/15_profile_gender_preference.sql after migration 14 to enable Prefer not to disclose. Use a project role with Auth configuration and SQL Editor permissions.

### Support-assisted confirmation

The sign-in screen directs users with missing or expired verification emails to check spam or contact app support. A trusted operator can check the pending Auth record and SMTP logs. For an eligible pending account, use the documented Supabase Auth signup resend operation from a controlled support environment with the original address and the approved /?verify=1 redirect. Let Supabase send the new confirmation link to that inbox and apply its rate limits. Ask the user to open the email themselves. Keep email ownership verification enabled and keep passwords and tokens out of support messages.

[Supabase signup resend reference](https://supabase.com/docs/reference/javascript/auth-resend)

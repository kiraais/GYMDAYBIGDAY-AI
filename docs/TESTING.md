# Database testing

Workspace checks cover JavaScript syntax and static SQL review. Live PostgreSQL execution requires a Supabase project. Use disposable test accounts and fixture records in a test project.

## Supabase checks

Run [04_validation.sql](../database/04_validation.sql) after applying the migration. Test the following cases using Supabase JavaScript SDK clients through the Data API. Use the project's publishable key and retain separate signed-in sessions for accounts A and B. Use a third client without a session for anonymous tests.

| Scenario | Expected result |
| --- | --- |
| A inserts a profile with A's UUID, then tries again | First insert succeeds. The second violates the primary key. |
| A creates a goal, schedule with an item, completed session with a set, progress record, and recommendation | Valid rows are stored and visible to A. |
| B queries each private table with A's record key | No rows returned. Use A's `user_id` as the profile key. |
| B filters an UPDATE and DELETE by each of A's record keys and requests the affected rows | No rows returned. Confirm through A that the rows still exist and are unchanged. |
| B inserts a private row under A's UUID, or A changes a row's owner to B | RLS rejects the write. |
| B creates a set for A's session, adds an item to A's plan, or links B's completed session to A's plan, using B's own owner ID | Composite foreign key rejects each write. |
| A tries a nonexistent exercise, negative load, zero repetitions, negative duration, impossible measurements, an empty measurement, or a reversed session interval | Foreign key or check constraint rejects each invalid write. Test one invalid field at a time. |
| A inserts two distinct measurements on one date and reads both | Both records remain in history. |
| A deletes a disposable schedule linked to a completed session | Plan items disappear. The completed session and sets remain, with the session's schedule reference cleared. |
| A reads catalog rows and attempts to insert, update, or delete them | Reads succeed. Writes are denied. |
| Anonymous client reads catalog or private tables | Database access is denied. |
| Express database check receives a valid token, an invalid token, then no token | A valid session with working catalog access returns 200. Invalid and missing credentials return 401. Configuration or upstream availability failures return 503. |

Use fixture-only records for deletion tests. Store exact results and the testing date in the development log after running the checks.

## Application acceptance

Run `npm test` with Node.js 22 or later. Tests use fictional data and a local HTTP server. The Supabase SDK request test uses stubbed upstream responses. The PostgreSQL checks in the local suite review the migration text.

On live Supabase after migrating, register a fictional adult, verify email if configured, sign in, and reload to restore the session. Confirm that a signed-out user cannot access the protected API. Request a reset email, set a different password through the link, and verify the old password no longer works. Then:

1. Complete the profile and verify required field and adult age validation. Save a preferred session of 1 hour and 30 minutes, then reopen the profile and confirm that both fields are restored. Confirm that totals below 5 minutes or above 2 hours are rejected.
2. Browse the exercise library and apply name, muscle, and equipment filters.
3. Generate a workout, review its guidance label, and schedule it. Change its date and confirm it appears on the new day.
4. Complete a schedule through the session form. Submit the same create UUID twice and confirm only one parent and its expected sets exist. Try a second completion with a new UUID and confirm it fails.
5. Edit set notes and targets. Submit an invalid catalog ID with a valid row and make sure the whole write rolls back. Check schedule cancellation and workout deletion on disposable records.
6. Add a goal and multiple measurements. Check period filters and chart details. The view should omit measurements outside the selected dates.
7. With the checked-in ARANGCO AI release, use a fictional profile to request recommendations, an app-help answer, and a personal workout count. Confirm answers show applicable sources and the conversation can be cleared. In an isolated test, run with the activation file absent and confirm that recommendations use rule ordering and chat reports unavailability.
8. Sign out and confirm the UI clears private data. Repeat the ownership tests with two users and repeat the complete journey on the deployed HTTPS service using desktop and mobile widths.

## Application-phase results

| Check | Result |
| --- | --- |
| JavaScript syntax, dependency install, lockfile consistency, production entry point, and health probe | Passed locally. |
| Automated core and HTTP tests | Eight passed. Covered profile and workout validation, recommendation scoring and AI fallback, reporting data, PDF generation, migration structure, security headers, configuration errors, and mocked Supabase token handling. |
| Edge browser fixture journey | Passed registration confirmation screen, sign-in, onboarding, recommendation, schedule, log, measurement, charts, PDF download, chat, and sign-out against stubbed services. Progress layout passed a 375 px width check. |
| Production dependency audit | Passed. npm reported zero known vulnerabilities at the time of the check. |
| Live migration, RLS isolation, email delivery and recovery, Gemini response, and public Render journey | Blocked by missing project configuration and external account access. |

## Preferred session and progress export, 2026-12-07

- Preferred session duration uses hours and minutes in the profile and stores the total minutes in the existing format. Removed the PDF download from the Progress page.
- All eight local tests and syntax checks for the edited browser scripts passed. Signed-in browser verification and Render deployment of this change remain pending.

## Workout recommendation options

- Each generation returns up to 12 distinct options that can be scheduled or logged separately. Gemini enhances the set in one request. Rule-based options remain available if Gemini fails.
- All eight local tests passed, including 12 distinct options with a larger catalog, duration limits, a one-exercise catalog, and rejection of incomplete Gemini batches. Live Gemini and Render verification are pending.

## Local live preview

Run `npm.cmd run dev` in PowerShell and open http://localhost:3001. The app reloads after saving frontend changes and Node restarts after backend changes. The preview uses the workspace .env. If you are testing confirmation or password reset, allow http://localhost:3001/ and http://localhost:3001/?reset=1 in Supabase Auth. Restart the dev command when changing .env.

All eight local tests passed. A smoke check confirmed that the preview serves the reload script and changes its revision when a file in public changes. Live Supabase workflows were outside this check.

## Master revision V1

- Implemented the athletic palette, equipment presets and catalog migration, and a three-card rotation from a pool of up to 36 eligible workouts.
- All 10 local tests passed. A static catalog check found 63 unique additions covering all 58 selectable equipment IDs. A full-gym fixture produced at least 30 options, and the rotation test showed ten batches before reuse. The migration, signed-in browser flow, and live Gemini remain pending verification.
- The attachment ended mid-sentence at Revision 04. Its remaining progress requirements are pending.

## Targeted revision V2, 2026-12-08

- All 10 local tests passed, including API rejection of a cross-account photo reference. Local dev served the app, logo and profile image module.
- Edge with fictional Auth, fitness data, chat and Storage fixtures passed chat retry and session navigation, 375 px layout, overview totals, lazy Progress charts and sidebar resize, duration save, photo preview/upload/replacement/removal, sidebar identity, favicon and logout.
- Live Storage migration, two-account Storage isolation, Auth and Gemini requests, and Render deployment were outside the fixture run and remain unverified.

## Targeted revision V3

- Removed the developer credit from the application shell. Recommendation generation, reroll, and chat now request AI guidance on submission.
- Local tests verified automatic provider calls without flags, quota fallback, a generic chat error and a successful retry with stubbed services. Live AI and deployment were outside this run.

## Workout exercise types, 2026-12-10

- A local picker fixture verified that all 69 seeded exercises appeared exactly once across 10 body-area types. It also verified saved selection restoration, filtering, clearing the choice when the type changes, and access to exercises without primary muscle metadata.
- All 11 tests passed with `npm test` after installing locked dependencies and running outside the sandbox to allow Node test workers to start. JavaScript syntax checks passed for both edited files. Signed-in browser and deployed verification were outside this run.

## Profile-based workouts and live logging, 2026-12-10

- `npm test` passed all 13 tests. Coverage includes duration scaling, hard exclusions, primary-muscle swaps, the assistant system context, and the authenticated week-fill RPC request with a Gemini fallback.
- A seed check found 77 unique exercises and coverage for every selectable equipment type. With the seeded catalog and a 120-minute beginner General Fitness profile, 36 bodyweight options estimated 101–115 minutes and 36 full-gym options estimated 119–120 minutes.
- Headless Chrome with fictional data passed recommendation swaps, default live timestamps, week fill, scheduled start, the disabled dropdown color, the library notice, sidebar sign-out visibility, and saving exclusions. The fixture captured no application JavaScript exceptions or console errors.
- Migration 08 execution, transaction and two-account RLS checks against Supabase, live Gemini replies, and Render deployment require an authorized environment and remain unverified.

## Profile picture removal, 2026-12-10

- Removed profile photo editing and Storage calls from the app. Kept sidebar initials and display names. Migration 07 is no longer required by the app.
- All 11 local tests passed, including a profile save using a stubbed Supabase service. Live sign-in, database writes, two-account isolation, and AI verification remain pending.

## Workout tracking gaps, 2026-12-10

- Removed the assumed workout duration. The log requires start and finish times. Rest carries from recommendations into schedule and workout entries, and the workout editor has a rest timer. Automatic goals track workouts, training minutes, or measurement entries since goal creation.
- Local automated tests passed. Migration 08 and signed-in live acceptance, two-account RLS, and live AI checks remain pending.

## Sign-in layout, 2026-12-10

- Centered the authentication form beneath the enlarged Silverback logo and wordmark. Hid the dashboard rail on authentication screens.
- All 12 local tests passed. Browser layout and Render verification were outside this run.

- Preferred session duration copy updated. All 12 local tests passed. Browser verification was outside this run.

## Quick fitness workflow review, 2026-12-10

- All 12 local tests passed. The local homepage, health, configuration, and workout and chart assets responded. Signed-out fitness, profile, and database health requests returned HTTP 401.
- Reviewed the personal fitness workflow from profile through recommendations, scheduling, logging, and progress. Live signed-in saves, migration 08, two-account isolation, AI, and the current Render version were not verified in this quick review.

## Workspace cleanup, 2026-12-10

- Removed the unrelated Supercool Ice Depot POS defense guide from the fitness project. All 12 local tests passed after cleanup.

## Startup repair, 2026-12-10

- Resolved committed merge markers in browser modules and styles while retaining exercise swaps, live workout timing, and rest intervals. The HTTP test suite now imports both affected browser modules so syntax or import failures stop the tests.
- All 14 automated tests passed. Edge opened the localhost preview and rendered the sign-in form. Authenticated workflows and Render deployment were outside this check.

## Dashboard and Supabase schema compatibility

- Read-only checks confirmed the configured Supabase database was missing the exercise type and training constraints columns. The dashboard catalog now reads successfully with or without the optional exercise type, and ordinary profile saves omit blank training constraints on the older schema.
- All 14 tests passed, including an authenticated dashboard fixture with the older catalog. Live signed-in acceptance remains pending. Apply 08_training_preferences_and_week_fill.sql for the new profile field, explicit exercise types, and weekly auto-fill.
## Admin activity and catalog, 2026-12-12

- `npm test` passed all 16 tests. Admin HTTP fixtures covered 401 and 403 responses, membership revocation, period and catalog validation, and forwarding the signed-in token to the protected database functions. The exercise fixture confirmed archived movements remain in training history and are skipped by new recommendations and swaps.
- Applied the baseline, migrations 05 and 06, both 08 scripts, and migration 09 to an isolated PostgreSQL 17 instance using PGlite. [The SQL fixture](../test/admin.database.sql) passed with fictional accounts. It verified blocked self-promotion and member writes, distinct active-member counts, 7/30/90-day boundaries, multi-primary-muscle counting and drill-down, private profile and workout RLS, catalog edits and muscle validation, archived history, restoration, and revocation. The fixture rolls back its changes and expects an empty workout history.
- Headless Chrome passed the admin sidebar check, both activity charts, period switching, muscle drill-down, editing, archive and restore, and the hidden Admin link for a member. These browser checks used a localhost API fixture with fictional data.
- Hosted Supabase migration, real signed-in role checks, and Render deployment were outside this run. The project requires explicit permission to change live services or use live accounts.

- The email-based admin grant passed a local PostgreSQL fixture for missing, unconfirmed, confirmed, repeated, and ambiguous email matches. All 16 npm tests passed. The grant was not executed on hosted Supabase.

## Admin role separation and member totals, 2026-12-12

- `npm test` passed all 16 tests. HTTP fixtures covered signed-out 401, cross-role 403, revoked admin access, a 503 when the membership lookup is unavailable, and a 503 when the old reporting function lacks the account total.
- Applied migrations through 10 in the isolated PostgreSQL fixture. Three Auth accounts with one admin yielded two member accounts and zero members who trained. After the first member workout, the trained count became one and the account count stayed at two across the reporting periods. Existing isolation, ranking, and archived-history assertions passed.
- Headless Chrome with a fictional API fixture verified the role-check Retry screen, the profile-free admin landing page, an admin-only sidebar, both tabs, and a member opening the regular workout log.
- The public Render health endpoint and admin JavaScript returned HTTP 200. The deployed admin JavaScript did not contain the new `memberAccounts` field. Matching Render to the Supabase project with the three accounts, applying migration 10 there, and validating signed-in results remain pending authorized hosted access.

## Revision V4, 2026-12-13

- All 17 `npm.cmd test` tests passed after removal of the hosted AI SDK. Fixtures exercised local recommendation generation and reroll, week fill, history queries with the signed-in token, scope and uncertainty, ranker fallback, protected model status, and admin chat without member records.
- Python trained and exported both models. The checked-in evaluation records the independent English intent and retrieval holdouts and grouped synthetic workout holdouts. The actual Node recommendation comparison passed duration and equipment checks on all 45 test profiles. See [model evaluation](MODEL_EVALUATION.md).
- Chrome with fictional local data passed desktop and 375 px chat, Enter and Shift+Enter behavior, inline sources, navigation persistence, clear, close, and logout. No application console errors were captured.
- `npm.cmd run dev` started the preview on port 3001 with fictional Supabase configuration. The shell, health, config, and live-reload script returned HTTP 200. Signed-out member and admin model routes returned HTTP 401. The local Node model import measured 49 MiB RSS, an increase of 6 MiB in that process.
- Hosted Auth, live Supabase reads and two-account isolation, production memory, and Render rollout were outside this run. Live accounts, records, and deployment were not changed.

## Revision V5, 2026-12-14

- Passed all 17 Node tests. Verified local-first chat, mocked Gemini routing, missing-provider fallback, caller-scoped records, contextual follow-up, and existing ranking.
- Python v2 held-out results were 30/35 correct (85.7%), macro F1 of 87.3%, and 9/9 retrieval checks. The v1 forest was verified structurally identical and the runtime ranking fixture passed equipment and duration constraints across 45 synthetic profiles.
- Applied migration 11 in disposable PostgreSQL with simulated Supabase roles. Workout lifecycle and existing admin SQL fixtures passed, including atomic rollback, duplicate completion prevention, history protection, and cross-account reads.
- Started the dev server and exercised the browser UI separately using a fictional Edge fixture. Verified navigation and chat toggles, retained conversation, status-based actions, Progress close, and 375 px layout. Live Supabase, Gemini and Render were not used.

## Minimal dashboard theme, 2026-12-14

- Updated shared styling to charcoal surfaces, tighter spacing, clearer borders, and muted green accents. All 17 automated tests passed.
- Edge verified the desktop dashboard and the 375 px layout, including independent sidebar and chat controls, workout actions, and the Progress editor. The browser check used fictional fixtures.

## Iron Forge theme and workout cleanup

- Applied charcoal and burnt orange to shared UI styles and added an accessible sidebar icon. Removed workout timer and manual incomplete saving. Existing unfinished workouts can still be opened, completed, or deleted.
- All 17 Node tests passed, including incomplete submission rejection and timed-set validation. Local dev health returned 200. The Edge fixture checked the theme, sidebar, chat, completion controls, required set inputs, history permissions, and mobile width. Live verification and deployment were outside this run.

## 2026-12-14 password recovery

Added rate-limited reset requests, redacted Supabase error logs, demo-only recovery tokens and lime accents scoped to recovery. npm test passed 18/18 outside the sandbox after worker spawn EPERM. In-process tests also passed 18/18, including simulated SMTP failure and demo isolation. Frontend syntax and diff checks passed. Live Render diagnostics, email delivery and browser password changes remain unverified pending authorized access.

## 2026-12-14 Render recovery and physical limitations

Reset redirects use the configured origin or Render production fallback. Added recovery token-hash handling and an opt-in shorter Express testing window. Fitness Profile stores tags and a private note in workout_preferences JSONB. Shared catalog filtering covers workout generation, swaps and ARANGCO. Only tags drive injury filtering.

npm test and the in-process run passed 21/21. Frontend syntax and git diff checks passed. Tests used fictional data and mocked Supabase responses for token verification, password update and sign-out. Live email redirects, account updates, browser interaction, profile persistence and deployment remain unverified pending authorization.

<<<<<<< Updated upstream
## 2026-12-14 auth request limits

Removed the Express recovery limiter and preserved Supabase rate-limit messages for signup, recovery, token verification and password changes. Signup and password changes already use Supabase directly. npm test and the in-process run passed 22/22, including repeated reset submissions, immediate signup sessions and exact provider messages with fictional fixtures. Frontend syntax and diff checks passed.

Read-only hosted settings showed signup enabled and email auto-confirmation disabled. Dashboard configuration and quota inspection were unavailable without management access. No deployment, live registration or reset email was attempted.
=======
2026-12-14 recovery callback check. Local preview on port 3000 served /health and /?reset=1 with HTTP 200. npm.cmd test passed 21/21, including mocked reset redirect and password update checks. Live email delivery and the browser password change remain unverified.

Recovery startup follow-up. npm.cmd test passed 21/21 and frontend syntax passed. Local port 3000 returned HTTP 200 for the callback shell, auth config, and updated script. Browser verification with a fresh email and a real password update remains pending.

Recovery reload follow-up. npm.cmd test passed 21/21 and frontend syntax passed. Local port 3000 served the updated script. Browser checks still require a fresh recovery email. Verify that reopening or refreshing the reset page in the same tab preserves the form until the password changes or the user signs out.

Registration messages. npm.cmd test passed 21/21 and frontend syntax passed. Hosted signup, confirmation delivery, and actual project SMTP settings remain unverified.

Password reset limit. Local HTTP check forwarded the first five requests to validation and rejected the sixth with HTTP 429 and Retry-After. No emails were sent. npm.cmd test passed 21/21. Hosted email quotas remain unverified.

Admin AI Models tab. Frontend syntax and npm.cmd test passed (21/21). Confirmed local release includes held-out sample sizes. Signed-in browser rendering and Render deployment remain unverified.
>>>>>>> Stashed changes

## ARANGCO retrieval

The local preview on port 3001 served the app, health endpoint, and updated JavaScript with HTTP 200. Offline checks covered approved-content import, duplicate suppression, fusion, citation validation, provider failure fallback, and the Gemini SDK request format with mocked HTTP responses. npm.cmd test passed 26/26. The runtime recommendation check ran on 45 synthetic profiles. Python launchers did not start, and live migration, RLS, Gemini, indexing, signed-in browser interaction, and Render capacity remain unverified.

Startup regression check. npm.cmd test passed 26/26. Local preview served the app shell, Auth configuration, Supabase SDK, and app module with HTTP 200. The served module passed Node syntax validation. Browser sign-in and Render remain unverified.

System enhancement. Baseline npm.cmd test passed 26/26 and updated suite passed 27/27. The bundled 77-exercise audit found zero missing or duplicate IDs and names. Offline recommendation evaluation used 45 synthetic profiles and reported 100% equipment and duration compliance and 86.7% precision@3. Lexical retrieval found 8/8 targets versus 7/8 for the original topic-routed search. Profile chat and unrelated queries bypass Gemini in tests. Live gender persistence, knowledge indexing, browser sign-in, and provider token and cost measurements remain unverified.

ARANGCO question audit. Sent 20 sample prompts to the local answer pipeline with fictional readers and added 11 regression prompts covering routing, relevance, and privacy. npm.cmd test passed 28/28. Local unauthenticated POST /api/chat returned HTTP 401. Live signed-in and Gemini requests remain unverified.

Profile follow-up regression. npm.cmd test passed 29/29. Fixture conversations verified weight, gender, and session length after a profile summary without reading workout history.

ARANGCO audit. Initial run passed 46/50 realistic prompts and 50/50 error cases. After routing fixes, node --test test/arangco-audit.test.js passed 100/100 and npm.cmd test passed 129/129. Cases use fictional records and simulated provider failures. Signed-in live browser and Gemini checks remain unverified.

Auth enhancement. Verified live public Auth settings report email sign-up enabled and auto-confirm disabled. npm.cmd test passed 130/130, including simulated unconfirmed sign-in, resend callback, invalid recovery, successful reset, and application throttling. The profile trigger has not been applied or executed. External email delivery, browser confirmation, and live reset remain pending.

## System refinement verification matrix

Run npm.cmd test and node --test test/arangco-audit.test.js from the repository root. The test file holds each numbered validation fixture and each named question with its expected response. Browser fixture checks used real frontend files with a synthetic session and API responses.

| ID | Module | Scenario and prerequisite | Expected result | Actual result and status |
| --- | --- | --- | --- | --- |
| CHAT-01 | ARANGCO | Original 50 realistic prompts and 50 error cases with fictional data | Source-matching replies or controlled errors | 100 passed |
| CHAT-02 | ARANGCO | 22 schedule, timezone, missing plan, and follow-up cases with seeded plans | Caller-owned dated plans, ordered exercises, and explicit empty result | 22 passed. Schedule and catalog sources matched the fixtures. Zero embedding or generation calls recorded in 21 prompt cases. |
| CHAT-03 | ARANGCO | 38 additional profile, goals, history, progress, equipment, recommendation, exercise, navigation and privacy cases | Correct response across fixture records and bundled sources | 38 passed. Live provider usage and answer latency remain unmeasured. |
| UI-01 | Auth | Edge with a synthetic successful signup callback | Confirmation heading before onboarding | PASS. Account Successfully Created rendered. |
| UI-02 | Auth | Edge and local preview without a session | Sign-in page loads | PASS. Sign-in page and accessible launcher markup served. |
| UI-03 | Member | Edge mobile-width fixture with an incomplete profile | Fitness Profile is shown, search finds Bodyweight, and page fits viewport | PASS. All three conditions observed. |
| UI-04 | Chat | Edge mobile-width fixture with three default suggestions | One request per suggestion and close control works | PASS. Three clicks produced three requests despite duplicate click attempts. |
| API-01 | API and persistence | Mocked Supabase HTTP fixtures | Caller-scoped requests, protected admin routes, valid profile writes and recommendation flow | PASS in the regression suite. |
| LIVE-01 | Supabase | Public Auth settings endpoint | Email provider and sign-up enabled with confirmation required | PASS. Email enabled, disable_signup false, auto-confirm false. |
| LIVE-02 | Auth and SQL | Project dashboard access and controlled inbox | Live confirmation, reset, RLS, profile migration and storage work | BLOCKED. Dashboard, inbox, and migration execution access were unavailable. |
| LIVE-03 | UI roles and CRUD | Signed-in member and admin browser accounts with disposable records | Full route, viewport, CRUD, keyboard, indexing and persistence checks | BLOCKED. Only fixture browser checks and automated API coverage were executed. |
| LIVE-04 | AI and deployment | Configured Gemini, indexed Supabase, and new Render release | Measure semantic retrieval, tokens, end-to-end latency, and production behavior | BLOCKED. No live generation, deployment, or indexing ran. |

Offline lexical benchmark retained 8/8 recall@5 and 0.90625 MRR@5. This records retrieval relevance over eight labeled probes. Live token usage, cache hit rates, and latency were not measured.

## Equipment, schedule, exercise requests, and recommendation diversity

| Area | Result | Evidence |
| --- | --- | --- |
| Equipment search | PASS | All 59 IDs and labels tested. Isolated Edge passed 531 exact, partial, and uppercase checks at 320, 768, and 1080 px, plus empty results, selection removal and preset selection. Earlier repro overflowed on Barbell at 320 px. |
| Schedule cancellation | PASS | Mocked HTTP fixture verified the caller and active-record filter, successful cancellation, and conflict on a second cancellation. |
| Same-date replacement and persistence | BLOCKED | The rollback-only test/workout.lifecycle.sql fixture now checks replacement after cancellation. Database execution requires a disposable Supabase fixture. |
| Exercise request HTTP flow | PASS | Mocked HTTP fixture covered required fields, duplicate submission, requester name, admin-only review, approval payload, and member-visible feedback. Local catalog fixture verified approved exercise lookup in ARANGCO and recommendation eligibility. |
| Exercise request SQL | BLOCKED | Run test/exercise-requests.database.sql after migration 16 and seed data on a disposable Supabase fixture. It checks RLS, rejection, atomic approval, and status. The migration was not applied to the hosted project. |
| Notifications | NOT APPLICABLE | The app displays review status and remarks in Your requests. It has no exercise-request notification service. |
| Regression suite | PASS | npm.cmd test passed 193/193. |

Run node ai/training/evaluate-runtime.js to reproduce the current deterministic benchmark. Comparison uses Random Forest ranking on the same 45 synthetic profile fixtures. Baseline used the first item in the old picker window.

| Per-batch metric | Before | After |
| --- | ---: | ---: |
| Exact composition duplicates | 0 | 0 |
| Duplicate titles across all 45 batches | 55 | 0 |
| Mean unique exercises | 10.47 | 14.11 |
| Mean exercise repetition rate | 61.5% | 46.2% |
| Mean pairwise Jaccard composition similarity | 76.9% | 51.5% |
| Synthetic suitability precision@3 | 86.7% | 86.7% |
| Equipment and duration compliance | 100% | 100% |
| LLM calls and tokens | 0 | 0 |

Live review, cancellation, and replacement tests require a dedicated test member and administrator. Browser checks used local assets and fictional state.

## Authentication refinement

| Scenario | Result | Evidence |
| --- | --- | --- |
| Resend verification option removed | PASS | Source inspection and isolated Edge sign-in renders at requested 390 � 844 and 1280 � 900 window sizes. |
| Existing sign-in, create-account, and forgot-password controls | PASS | Present on both local Edge renders. |
| Signup waits for confirmation and uses the verification redirect | PASS | Mocked Supabase SDK test verified the callback and the unconfirmed login error. |
| Successful and invalid confirmation links | PASS | Isolated Edge rendered the verified-account page and invalid-link feedback from synthetic Auth callbacks. |
| Forgot Password and password reset | PASS | Mocked tests verified redirect selection, token verification, update, sign-out, and throttling. |
| Live external email delivery, confirmation, verified-account login and reset | BLOCKED | Requires a controlled inbox, valid links, and a live test account. |
| Full browser console audit and production deploy | BLOCKED | Smoke renders and syntax validation ran. A full navigation and console audit on Render remains pending. |

npm.cmd test passed 193/193.

## Reroll, chatbot rendering, and manual schedule refinements

| Area | Status | Evidence |
| --- | --- | --- |
| Reroll | PASS | Twenty attempts after the initial request for each of three controlled profiles. Exercise IDs never repeated. The bodyweight, intermediate dumbbell, and beginner cardio profiles returned 2, 3, and 3 total batches respectively before reporting exhaustion. All returned plans passed equipment and duration assertions. |
| Chat rendering | PASS | Headless Edge reproduced the original extra zero with an empty sources array. Fixed rendering preserved replies ending in 10 and 100, plus a multiline sourced reply ending in 20. Tested suggestion click, manual messages, and the retained conversation after close and reopen. API responses are non-streaming. |
| Manual calendar | PASS | Headless Edge kept past dates navigable, blocked creating a plan on a historical date, and rendered a minimum date when opening today's editor. Auto Fill absent from the UI and its API returned 404. Mocked API rejected past creation and rescheduling and accepted today and tomorrow. Timezone checks covered midnight and month and year boundaries. |
| Hosted enforcement and live data | BLOCKED | The rollback-only manual-schedule database fixture requires a disposable Supabase project with migration 17. Live authenticated data isolation, email-independent browser login, and representative live Gemini response remain unverified. |

The 77-entry catalog provided 15 beginner bodyweight exercises. A comparison over three profiles with 21 attempts each measured 1,510 exercise appearances before the change, with 53 total unique IDs summed per profile and 1,457 repetitions (96.5%). Adjacent batches shared 1,383 appearances. The revised selection returned the same 53 unique IDs with zero repetitions or adjacent overlap. Exhaustion responses count as zero returned exercises. The comparison therefore measures variety and limited supply, rather than an equal number of successful batches. No dataset entries were added and ranking used zero LLM calls.

npm.cmd test passed 197/197. The eight-query lexical benchmark retained 8/8 recall@5.

Recommendation cycle follow-up. npm.cmd test passed 198/198. Twenty rollover fixtures kept returning recommendations and alternated distinct workouts when available. A single-workout fixture reused its only compatible plan. The HTTP fixture verified a successful saved rollover. Hosted verification remains pending.

Advanced catalog and request review. Isolated Edge reproduced literal [object HTMLElement] with the original script. The updated script passed request-card rendering, separate approval and rejection, immediate list refresh, and Advanced filter and search using fictional records. The source-backed migration fixture test verified five unique catalog entries, logged-history gating, and catalog citation retrieval. npm.cmd test passed 199/199. Live catalog persistence, reviewer audit fields, approval concurrency, and RLS are BLOCKED until migration 18 is applied and the SQL fixture runs.

### Overview and personalized recommendations

- PASS — npm.cmd test passed 201/201. Controlled fixtures covered profile inputs, stale batch replay, and Arangco guidance after a profile edit.
- PASS — Headless Edge at 390 × 844 and 1280 × 900 verified Overview button removal, no horizontal overflow, and sidebar access to Workout Log and Recommendations with fictional data.
- PASS — On 45 synthetic profiles, ranked precision@3 stayed at 86.67%, duration and equipment compliance stayed at 100%, and duplicate workouts stayed at zero. Exercise repetition moved from 46.22% to 46.15%. The benchmark used local inference.
- BLOCKED — Hosted authenticated workflows were outside local verification.

Progress empty-state guidance. npm.cmd test passed 201/201. Browser and hosted rendering were not checked.

Workout Log completion choices. npm.cmd test passed 201/201. The HTTP fixture saved a draft with a blank set metric, reloaded it, completed it, and verified its removal from drafts. Live browser and Supabase persistence were not checked.

Progress and Recommendations copy update. npm.cmd test passed 201/201. Browser and hosted rendering were not checked.

Admin Knowledge tab removal. npm.cmd test passed 201/201. Browser and hosted rendering were not checked.

Workout Log required fields. npm.cmd test passed 201/201. HTTP fixtures rejected missing title, start time, sets, required metrics, and finish time on completion. Valid draft-to-complete passed. Browser and hosted UI checks remain pending.

Schedule date handling. npm.cmd test passed 201/201, including existing API past-date rejection and today/future acceptance checks. Browser and hosted checks remain pending.

Profile units and defaults. npm.cmd test passed 201/201. A conversion check preserved every stored height from 30.00 to 300.00 cm at 0.01 cm increments. Browser and hosted profile saves were not checked.

GymDayBigDay branding update. npm.cmd test passed 201/201, including the app shell page-title assertion. Browser and hosted rendering were not checked.

Public landing page. npm.cmd test passed 201/201. Headless navigation check was blocked by Edge GPU process startup. Live auth and callback flows were not retested.

ARANGCO personal schedule routing. Reproduced the exact question returning schedule setup instructions. npm.cmd test passed 210/210. Schedule fixtures verified today, tomorrow, week, follow-ups, cancellation, empty schedules, and how-to requests. Personal schedule fixtures made no provider calls. Live Render was not tested.

Expanded ARANGCO schedule audit to 41 realistic questions. All 41 recorded actual personal-record replies and zero provider calls. npm.cmd test passed 221/221. Render was not tested. See SCHEDULE_CHATBOT_TEST_RESULTS.md.

Future schedule intent. npm.cmd test passed 233/233, including all 12 new future-calendar cases with zero AI provider calls. Long-range records, next-week ranges, follow-ups, and empty calendars passed. Render was not tested.

Recommendations copy and ARANGCO beginner/profile routing. npm.cmd test passed 248/248, including 15 new question cases. Covered gym frequency, beginner routines, warm-up, recovery, profile reads and edits, and denial of access to another user's profile. New question tests made zero AI provider calls. Browser and hosted checks remain pending.

Chat reply readability. npm.cmd test passed 248/248. Profile output assertions verified separate personal details, training preferences, and equipment sections. Browser rendering and live Gemini output were not checked.

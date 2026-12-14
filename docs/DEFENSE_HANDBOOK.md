# GymDayBigDay AI Defense Handbook

Francis and Frank · December 15, 2026

## Frank · Member demo

**Frank presents the complete member walkthrough.** Open with the problem, show the member's journey, then hand over to Francis. Leave the Admin interface and technical explanation for Francis.

> GymDayBigDay AI helps a person choose workouts that fit their goals and equipment, schedule them, and track what they actually complete. I’ll show that workflow with a fictional member account.

1. **Sign in and open Fitness Profile.** Show the goal, experience level, equipment, physical limitations, weekly frequency, and preferred duration. Explain that one hour and 13 minutes is saved as 73 minutes. Use a prepared profile to keep the demo moving.
2. **Open Exercise Library.** Search for a movement and filter by difficulty or equipment. Open a sourced Advanced movement if migration 18 is applied. Show **Request exercise** and **Your requests**. Use a prepared pending request for Francis to review.
3. **Open Recommendations.** Generate a batch and expand **Exercises**. Point to the actual movement names, equipment, sets, reps or duration, rest, and workout explanation. Reroll to show another suitable option. Once the unseen pool is exhausted, the app starts a new cycle and avoids the previous workout when possible.
4. **Open Schedule.** Use **Schedule workout** from a recommendation, or **New plan** from the calendar. Save it for today or a future date. Show the planned card and its targets. Previous dates are available for viewing. For a cancellation demo, use a separate disposable plan so the main demo can continue.
5. **Open Workout Log.** Start the scheduled plan or show a prepared draft. Enter the sets actually completed, including reps or duration and load where applicable, then choose **Complete Workout**. Show the completed entry.
6. **Open Overview and Progress.** Point out the activity summary, training history, charts, and a goal or measurement. An automatic goal counts eligible activity from its creation date, so create the demo goal before completing the demo session.
7. **Open the orange robot launcher.** Ask “What’s my workout plan today?” while a plan still exists for today, or “What workouts did I complete this week?” after completion. Then ask “Show me my fitness profile.” Compare the reply with the visible record.

> Schedule records what I plan to do. Workout Log records what I actually did. If the plan called for three sets of ten and I completed two sets of eight, I log two sets of eight. That is what Progress and ARANGCO use.

**Handoff**

> You’ve seen the member’s workflow from Fitness Profile through recommendations, scheduling, and logging. Francis will show how the backend protects those records, how administrators review exercises, and how ARANGCO answers from the app’s data.

## Francis · Backend and SQL

> The browser sends a request to our Express API. Express verifies the Supabase Auth session and uses the signed-in account’s session for database queries. PostgreSQL applies Row-Level Security to decide which records the caller can access.

**Explain the data model using one example**

- **Identity.** Supabase Auth manages sign-in and verification. The Auth user ID identifies the member’s profile. The starter profile trigger provisions a row after email confirmation. The member completes their fitness details during onboarding.
- **Catalog.** Exercises and muscle groups are connected through a junction table. A movement can have primary and secondary muscles. The same exercise ID links it to plans and logged sets.
- **Plan and completion.** A schedule contains exercise targets. A completed session contains actual set entries and can link to the schedule. A unique index protects against duplicate completion of the same plan. The workout save function writes the parent and child rows together.
- **History and progress.** Incomplete sessions stay outside completed-workout totals. Cancellation records a timestamp and moves the plan to history. Calendar date validation uses the browser timezone at the API and a database guard after migration 17.
- **Privacy.** Explain the policy condition “auth.uid() equals user_id.” Owner checks apply to the existing and proposed row on updates. Admin membership has a separate permission check in Express and the relevant database operations.

**Files to open during the defense**

- database/01_schema.sql and database/02_security_policies.sql for tables, foreign keys, and RLS.
- database/11_workout_lifecycle.sql for saving workouts, drafts, and cancellation.
- database/12_arangco_rag.sql for approved knowledge chunks and vector search.
- database/14_confirmed_member_profiles.sql for starter profiles.
- database/16_exercise_requests.sql and database/18_advanced_exercises_and_request_review.sql for review and publication.
- database/17_manual_schedule_dates.sql for the schedule date guard.

Show SQL in the IDE. Prepare the demo database beforehand using docs/DATABASE.md. For an existing project, apply only its missing migrations in order. Keep credentials and live personal records off the presentation screen.

## Francis · Admin and AI

**Admin demonstration**

1. Switch to a prepared admin account. Show **Activity** and explain that it summarizes member training and catalog usage.
2. Open **Exercise Requests**. Identify the pending member request. Select **Accept**, show the validated exercise fields, and approve only a reviewed fictional example. Show the status, remarks, and reviewed date. Approval publishes to the shared Exercise Library. A rejected request records the rejection reason and stays outside the active catalog.
3. Show **Exercise Catalog** and find the published movement. Explain that archiving preserves existing references in workout history. Open **AI Models** to show the active release and offline evaluation. In **Knowledge**, explain staging, approval, and indexing. Use prepared indexed data if semantic retrieval is part of the presentation.

**Recommendation pipeline**

> Rules filter the catalog using experience, available equipment, exclusions, and session length. The local Random Forest ranks compatible workout plans when its release is available. Exercise IDs drive diversity and reroll cycling. Advanced workout recommendations require an adult Advanced profile, compatible equipment and limitations, and a recent completed log for that movement.

**ARANGCO pipeline**

> ARANGCO separates questions about personal records from shared fitness questions. Personal questions use caller-scoped queries and direct responses. For shared knowledge, the app can use approved local content, TF-IDF retrieval, and optional Gemini embeddings with Supabase pgvector. Gemini can synthesize a response from retrieved evidence and cite the selected sources. Approved excerpts are the fallback if synthesis fails.

A member asking about today’s workout can receive their saved plan through a database lookup. The assistant can also explain a named exercise using catalog instructions and source links. Catalog publication supports direct lookup immediately. General knowledge embeddings follow the separate Admin → Knowledge indexing workflow.

## Rehearsal, evidence, and panel questions

**Prepare together**

- Use one fictional member and one authorized demo admin. Prepare a pending exercise request, at least one completed workout, a goal, and a schedule. Keep passwords and keys off screen.
- Start the preview with npm.cmd run dev and open http://localhost:3001. If presenting from Render, verify that https://gymdaybigday-ai.onrender.com serves the version you rehearsed. Confirm the relevant Supabase migrations beforehand.
- Rehearse the switch from member to admin. Keep backup screenshots of the Workout Log, Exercise Requests, and AI Models screens. Use them to explain any live step that is blocked.

**Recorded evidence**

The latest recorded suite passed 199 automated tests. Headless Edge verified the exercise-request UI and Advanced filtering with fictional data. The 45-profile synthetic recommendation benchmark for the diversity revision measured repetition falling from 61.5% to 46.2%, with 100% equipment and duration compliance in that fixture. Real account isolation, email delivery, production Gemini, and hosted migration behavior require their own checks. Cite the benchmark as an engineering result from synthetic profiles and report the actual demo outcome separately.

**Frank answers member questions**

- **Why have Schedule and Workout Log?** Schedule holds intentions and targets. Workout Log holds actual completed work, including when the member performs fewer reps or sets than planned.
- **Why does a reroll sometimes return fewer options?** The number of eligible exercises depends on the member’s profile and session length. A small pool yields fewer distinct options and may eventually reuse an eligible workout in a fresh cycle.
- **What if a movement is missing?** Submit it from Exercise Library and track the decision under Your requests.

**Francis answers technical questions**

- **Who can see a member’s workout records?** The authenticated owner is checked by the API and RLS. Admin activity reports display aggregates.
- **What if the model or Gemini is unavailable?** Workout recommendation rules can still construct eligible plans. Direct record answers and approved local knowledge are available through their own paths.
- **How does a request become a shared exercise?** An admin reviews the submission. The database publishes the validated catalog entry and updates the request in the same transaction. Migration 18 records who reviewed it and when.
- **What is the strongest project contribution?** Explain how compatible recommendations, account-specific chat, and reviewed catalog growth work together. The competitor assessment documents comparable products and the limits of the comparison.

**Closing**

> GymDayBigDay AI connects recommendations with the work a member actually completes. The resulting records drive progress and help ARANGCO answer questions about the member’s own training. Administrator review keeps the shared exercise catalog accountable.

**Reference files**

docs/DATABASE.md · docs/RAG_ARCHITECTURE.md · docs/SYSTEM_ASSESSMENT.md · docs/TESTING.md

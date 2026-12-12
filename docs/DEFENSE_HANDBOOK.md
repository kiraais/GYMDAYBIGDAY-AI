# GYMDAYBIGDAY AI Defense Handbook

**Presenters:** Francis and Frank  
**Revision:** December 10, 2026

**Format:** Suggested speaker split, live demonstration, and SQL question guide

## 1. Opening and speaker split

**Frank opens**

> GYMDAYBIGDAY AI is a personal gym training system. It helps users plan workouts around their goals, available equipment, and time, then log what they actually completed and track their progress.

| Presenter | Suggested part | What to show |
|---|---|---|
| Frank | Purpose, interface, recommendations, and workout workflow | Fitness Profile, Exercise Library, Recommendations, Schedule, Workout Log, and Progress |
| Francis | PostgreSQL, Supabase Auth, table relationships, access control, and database tests | The schema files, an example policy, the workout save function, and migration order |
| Both | Questions and closing | Frank handles user workflow and design questions. Francis handles SQL, ownership, validation, and persistence. |

**Handoff from Frank to Francis**

> We have seen how a user turns a recommendation into a scheduled workout and records a session. Francis will explain how the system stores those records and keeps each account's data private.

## 2. Frank's demo guide

| Step | Action | Point to explain |
|---|---|---|
| 1 | Sign in with a prepared fictional test account. Open **Profile**. | The app uses the account's experience, objective, equipment, weekly frequency, and preferred duration. One hour and 13 minutes is stored as 73 minutes. If the training-preferences migration is applied, show how a named exercise or muscle group can be excluded. |
| 2 | Open **Exercise Library** and filter by equipment or muscle group. | The catalog is shared across accounts and provides the exercise references used in workout plans. |
| 3 | Generate recommendations, expand a card, and optionally reroll. | The rule-based engine filters exercises and chooses up to three distinct options per batch. AI can refine the explanation and recovery guidance. If the AI service is unavailable, built-in rules still provide workout options. Show **Swap** if a compatible exercise is available. |
| 4 | Schedule one option. Open it in **Schedule**. | A scheduled workout is a plan. Its exercise targets and rest intervals carry into the logging workflow. With the training-preferences migration applied, **Auto-Fill Week with AI** fills open days through Sunday toward the profile target and preserves existing plans. |
| 5 | Start a workout from the plan or enter actual start and finish times for a completed workout. Show the set fields and rest timer. | A completed session stores actual sets, reps, load or duration. Start and finish times drive the training-time charts. |
| 6 | Open **Overview** and **Progress**. | Completed sessions feed the charts. Multiple sessions on the same day count as one active training day. Automatic goals can track workouts, training minutes, or measurement entries. An automatic goal counts eligible activity from the time the goal was created. |
| 7 | Open the assistant panel and ask a short fitness question. | This is optional if the connection is slow. The assistant and recommendations are separate workflows. |

**Prepare before presenting**

- Start the local preview with `npm.cmd run dev` and open [localhost](http://localhost:3001). The [public Render app](https://gymdaybigday-ai.onrender.com/) may serve a different deployed revision.
- Confirm the target Supabase project has both migration 08 scripts listed below. Localhost and Render were confirmed to use the same Supabase project. Their deployed code can differ. Prepare a fictional profile, an existing completed workout, and an automatic goal. To demonstrate progress increasing on screen, create the goal before logging the workout you will use.
- Sign in, try the full sequence once, and prepare screenshots as a fallback. Keep credentials off the shared screen. If a feature fails, describe the specific step that failed rather than claiming it passed.

## 3. Francis's SQL part

### Short speaking script

> Supabase hosts our PostgreSQL database and manages authentication. When a user makes a request, Express uses that user's session token to access Supabase. PostgreSQL then applies Row-Level Security policies to decide which rows the user may access.
>
> We store planned workouts separately from completed workouts. A schedule has planned exercise rows with targets. A completed session has actual exercise sets, and it can reference the schedule it came from. This keeps the user's original plan separate from their training history.
>
> The fill_workout_week function reads the signed-in user's weekly target, counts existing plans, and places new sessions on open days. It calls save_workout for each new plan.
>
> We save a workout and its child rows in one SQL operation through the save_workout function. If a child row is invalid, the transaction rolls back. Foreign keys enforce valid relationships, and the user ID is part of key relationships so a private row cannot be linked to another account's workout. A unique index also prevents a scheduled workout from being logged twice.

### Which tables to explain

| Area | Tables | Defense point |
|---|---|---|
| Identity | Supabase `auth.users`, application `profiles` | The profile uses the Auth user ID as its primary key and foreign key, so each account can have one profile. |
| Shared catalog | `exercises`, `muscle_groups`, `exercise_muscle_groups` | The link table allows one exercise to target multiple muscle groups. |
| Planned workouts | `workout_schedules`, `workout_schedule_items` | One schedule can contain multiple exercise targets. |
| Actual training | `workout_sessions`, `workout_entries` | One session can contain multiple actual set entries. A session may point to the schedule it completes. |
| Progress | `progress_records`, `fitness_goals` | Measurements are saved as separate dated records. The app calculates automatic goal progress from the user's eligible records. Manual goals retain an entered percentage. |
| Recommendations | `ai_recommendations` | The app stores recommendation batches and rotation state per account. A reroll can avoid repeating recently shown options. |

### Explain a Row-Level Security policy

The ownership condition used by private tables is equivalent to:

```sql
(select auth.uid()) = user_id
```

> Supabase gets the current identity from the authenticated session. A row can only pass this rule if its owner matches that identity. For updates, the policy checks both the existing row and the replacement row, which also prevents changing ownership to a different account. SQL Editor queries run with an administrative connection, so our two-user isolation test uses actual authenticated app sessions.

### Explain SQL file order

| File | What it does |
|---|---|
| `COMPLETE_DATABASE_SETUP.sql` | Runs the initial schema, security policies, and seed data together. Use it for a fresh Supabase project. |
| `05_workout_operations.sql` | Adds workout notes, atomic workout saves, and duplicate completion prevention. |
| `06_equipment_catalog_and_rotation.sql` | Extends the equipment catalog and guards recommendation batch transitions. |
| `07_profile_pictures.sql` | Legacy optional migration. The app currently uses sidebar initials. |
| `08_workout_rest_and_goal_targets.sql` | Stores rest intervals and automatic goal targets. Updates the existing workout save function. |
| `08_training_preferences_and_week_fill.sql` | Adds training exclusions, exercise types, additional catalog entries, and the weekly scheduling function. |
| `04_validation.sql` | Separately checks deployed table security metadata and seed counts. |

For a fresh project, run the complete setup, 05, 06, both migration 08 files, and then 04 for validation. For an existing project, apply only the missing files. The two migration 08 files handle separate features. See the [database guide](DATABASE.md).

### Show the database without exposing account data

Open the SQL files in the IDE. Point to a foreign key in the initial schema, the row ownership condition in `02_security_policies.sql`, and the function definition in one of the migration files. Explain what the SQL does without executing a migration during the presentation. If you want to show live records, use a prepared fictional account.

## 4. Likely defense questions

**Why did the dashboard fail even though sign-in worked?** Auth succeeded, but a catalog query requested a database column the project did not yet have. The catalog now loads on the older schema. The newer training exclusions and weekly auto-fill still require the training-preferences migration.

**Why are there two migration 08 files?** One handles rest intervals and automatic goals. The other handles training exclusions, exercise types, and weekly auto-fill. They are separate SQL scripts with different purposes.

**What happens if the local model cannot load?** The recommendation engine still builds workouts using exercise data and established rules. ARANGCO AI reports that its model is unavailable.

**Why use a separate table for sets?** A session can contain many sets, and the sets may differ in reps, weight, or duration. Keeping each set in a row lets the app store the actual result.

**What happens if one set fails validation?** The workout-save SQL operation rolls back, so the session and its entries stay consistent.

**Does logging a workout automatically complete every goal?** Only an automatic goal changes based on the tracked metric and target. A workout can contribute to workout-count and training-time goals. A measurement entry contributes to a measurement-count goal.

**How do you know the application works?** The latest recorded run passed all 14 automated tests, including a simulated signed-in dashboard against the older catalog. Edge also rendered the sign-in form on localhost. Full signed-in testing with real Supabase records, account isolation, live AI, and the latest Render deployment still need confirmation. Use [the test record](TESTING.md) to report additional checks before the defense.

**Is this for gym staff?** The project is designed around a person's training workflow. Gym operations such as billing, membership management, and class booking are outside its scope.

# Database design and setup

GYMDAYBIGDAY AI uses PostgreSQL on Supabase with Supabase Auth. The migration targets PostgreSQL 15 or later. SQL scripts are in [database](../database).

| Table | Module and data | Keys and constraints |
| --- | --- | --- |
| `auth.users` | Account registration, sign-in, and password management | Supabase manages the primary key and authentication identities. The app uses the account UUID as its identity. |
| `profiles` | Fitness onboarding and preferences | The account UUID is both the primary key and a foreign key, allowing at most one profile per account. The app creates it during onboarding. Age, height, weight, and experience have bounded values. Preferences must be a JSON object. |
| `fitness_goals` | Goal tracking | Each row belongs to one account. Progress ranges from 0 to 100 percent, and completed goals require 100 percent. |
| `muscle_groups` | Muscle classification | Unique names and slugs identify catalog entries. |
| `exercises` | Exercise library | Unique names and slugs identify exercises. The catalog includes instructions, equipment, and a checked difficulty level. |
| `exercise_muscle_groups` | Exercise filtering and recommendation inputs | One row per exercise and muscle group pair. The primary key prevents duplicate mappings, and the primary-muscle flag describes each association. |
| `workout_schedules` | Daily planner and weekly calendar | One dated plan belongs to one account. Read a range of dates for a weekly view. Multiple plans can share a date. |
| `workout_schedule_items` | Planned exercises per session | Each plan has uniquely ordered exercise items. Targets require a positive set count and at least one positive repetition or duration target. |
| `workout_sessions` | History of completed training | Start and completion timestamps are ordered. An optional plan reference associates a completed session with a schedule owned by the same account. |
| `workout_entries` | Performance logging | Each row records one set at a unique position in the completed session. It references a catalog exercise and requires positive repetitions or duration. Load in kilograms may be zero. |
| `progress_records` | Historical measurements and charts | Each row requires at least one bounded metric. Insert a new row for each measurement event, including multiple measurements on the same day. |
| `ai_recommendations` | Recommendation history | Each record has a generation timestamp, a nonempty JSON object, a generator version, and an `ai` or `rule_based` source. The source is an application label and can be edited by the owner. |

A junction table supports compound exercises with multiple muscle groups. Schedule items keep targets in structured rows with exercise foreign keys and a repeatable order. Each private table references the Supabase account directly, so creating a profile is independent of storing other fitness data. The database adds timestamps and preserves the original creation time on updates. Indexes support owner filtering, calendar and history queries, and catalog references.

Composite foreign keys match both the parent record ID and the account ID for schedule items, workout entries, and the optional link from a session to a plan. Deleting a plan removes its planned items and clears the optional reference from completed sessions. Deleting a completed session removes its sets. Deleting an account cascades to its private data. Progress is retained across new measurements and workout changes. Owners can explicitly correct or delete measurements.

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : completes
    AUTH_USERS ||--o{ FITNESS_GOALS : sets
    AUTH_USERS ||--o{ WORKOUT_SCHEDULES : plans
    AUTH_USERS ||--o{ WORKOUT_SCHEDULE_ITEMS : owns
    AUTH_USERS ||--o{ WORKOUT_SESSIONS : completes
    AUTH_USERS ||--o{ WORKOUT_ENTRIES : owns
    AUTH_USERS ||--o{ PROGRESS_RECORDS : measures
    AUTH_USERS ||--o{ AI_RECOMMENDATIONS : receives
    EXERCISES ||--o{ EXERCISE_MUSCLE_GROUPS : targets
    MUSCLE_GROUPS ||--o{ EXERCISE_MUSCLE_GROUPS : classifies
    WORKOUT_SCHEDULES ||--o{ WORKOUT_SCHEDULE_ITEMS : contains
    WORKOUT_SCHEDULES o|--o{ WORKOUT_SESSIONS : informs
    WORKOUT_SESSIONS ||--o{ WORKOUT_ENTRIES : contains
    EXERCISES ||--o{ WORKOUT_ENTRIES : performed
    EXERCISES ||--o{ WORKOUT_SCHEDULE_ITEMS : planned
```

## Access control

RLS applies to all eleven application tables. The authenticated role has SELECT, INSERT, UPDATE, and DELETE on private tables with owner checks based on `auth.uid()`. UPDATE checks both the current row and the proposed row, blocking ownership transfers. Authenticated users can read the three catalog tables. Anonymous users have no application table privileges. Supabase Auth manages passwords and authenticates each API request with the signed-in user's access token.

## Apply in the Supabase SQL Editor

1. Sign in to Supabase and open the intended Free Plan project. Use a fresh project or confirm that it has no conflicting application tables. Confirm PostgreSQL 15 or later, since clearing only the optional schedule key relies on that version.
2. In the dashboard, open **SQL Editor** and create a new query. Paste the entire contents of [COMPLETE_DATABASE_SETUP.sql](../database/COMPLETE_DATABASE_SETUP.sql) and click **Run**. It applies schema, policies, and catalog data in one transaction. Run it once for initial setup. If a statement fails, inspect the reported error and allow the transaction to roll back before retrying.
3. Open a new query. Paste [04_validation.sql](../database/04_validation.sql), click **Run**, and confirm that it returns `Database metadata and catalog counts passed`. This checks the installed RLS flags, policy commands, grants, and catalog counts.
4. In the project settings, confirm the Data API is enabled and `public` is exposed. Copy the project URL and publishable key into the local `.env` as shown in [README](../README.md).
5. Create or sign in as test users through Supabase Auth. Use their access tokens to run the API and ownership checks in [TESTING](TESTING.md).

The three numbered setup files are the source for the combined migration. The validation file runs separately. The SQL Editor uses an administrative connection, so test user access through the Data API with actual sessions. [Supabase Data API security](https://supabase.com/docs/guides/database/secure-data)

## Application migration

After the initial setup, run [05_workout_operations.sql](../database/05_workout_operations.sql) in a separate SQL Editor query. It adds session and set notes, a unique index for linked schedule completions, and the `save_workout` function. If an older environment contains duplicate completions for one schedule, the index aborts the transaction. Review those duplicates with the data owner before applying the migration.

Express calls the function using the signed-in user's token. The function runs with caller permissions and performs related writes in a PostgreSQL transaction. A client-generated UUID identifies a create request, and a transaction lock serializes saves for the same user and UUID. Retrying the same create returns the existing record. Editing replaces the exercise rows atomically. The unique index protects schedules from duplicate completions. The existing foreign keys preserve completed history when a schedule is cancelled.

## Expanded catalog and recommendation rotation

After migration 05, apply [06_equipment_catalog_and_rotation.sql](../database/06_equipment_catalog_and_rotation.sql). It adds catalog entries without overwriting existing exercises and adds a unique index for recommendation batch transitions. For a new project, run the complete setup, migration 05, and migration 06 in order. Apply this migration to an existing project without rerunning the initial setup.

Exercise equipment uses canonical IDs. A plus sign separates requirements that must all be available. Existing dumbbell aliases remain supported. Recommendation rotation is stored in the existing user-owned JSONB record and protected by its RLS policies.

## Legacy profile picture migration

The current application uses sidebar initials and does not require [07_profile_pictures.sql](../database/07_profile_pictures.sql). Projects that already applied it can retain the private bucket, profile column and existing objects.

## Workout rest and automatic goals

Apply [08_workout_rest_and_goal_targets.sql](../database/08_workout_rest_and_goal_targets.sql) after migration 06. It adds optional rest intervals to planned and completed exercise rows and fields for automatic goal targets. The workout save function retains its existing signature and ownership checks. Existing goals remain manual. Migration 07 remains optional.

## Training exclusions, exercise types, and weekly scheduling

Apply [08_training_preferences_and_week_fill.sql](../database/08_training_preferences_and_week_fill.sql) after migration 06 as well. The two migration 08 files add different features. Apply each missing script once. Migration 07 remains optional. Weekly fill adds plans through Sunday while preserving existing plans.

## Admin activity and exercise catalog

Apply [09_admin_activity_and_catalog.sql](../database/09_admin_activity_and_catalog.sql) after both migration 08 scripts. It adds admin membership, exercise archival, a reporting index, and restricted database functions for activity and catalog updates. The app uses the existing Supabase publishable key and signed-in session.

Migration 09 grants admin access to `pranciscxz@gmail.com` when exactly one existing Supabase Auth account matches the email and has confirmed it. If you already applied migration 09, or the account was confirmed afterward, run this grant alone in the Supabase SQL Editor.

```sql
with matching_account as (
  select id, email_confirmed_at, count(*) over () as matches
  from auth.users
  where lower(email) = 'pranciscxz@gmail.com'
)
insert into public.admin_memberships (user_id)
select id from matching_account
where matches = 1 and email_confirmed_at is not null
on conflict (user_id) do nothing;
```

An authorized maintainer can copy the target account's UUID from **Authentication → Users** in the Supabase dashboard and run one of these statements in the SQL Editor. Replace the example UUID with the intended account.

```sql
-- Grant
insert into public.admin_memberships (user_id)
values ('11111111-1111-4111-8111-111111111111')
on conflict (user_id) do nothing;

-- Revoke
delete from public.admin_memberships
where user_id = '11111111-1111-4111-8111-111111111111';
```

Sign out and back in to refresh the navigation. After sign-in, the app checks membership before opening either dashboard. Admins go directly to Admin and use its Activity and Exercise Catalog tabs. Express checks membership again on protected requests and rejects access to the other role's endpoints. Privileged database functions check admin membership independently. The authenticated role can read only its own membership and has no permission to write membership rows. Existing owner RLS policies remain in place.

Apply [10_admin_member_account_count.sql](../database/10_admin_member_account_count.sql) after migration 09 and before deploying the updated app. Migration 10 adds **Member accounts**, the total number of Supabase Auth accounts without admin membership, including unconfirmed accounts and accounts without a fitness profile. **Members who trained** uses the existing distinct-member workout count.

Workout activity uses 7, 30, or 90 Asia/Manila calendar days, including the current day up to the report time. The account total does not depend on the date filter. Each logged set counts once per primary muscle in the exercise's current catalog mapping. Reports include archived exercises and return counts and catalog labels without account identifiers or workout details.

Archiving retains the exercise ID and its relationships. The member library, recommendations, swaps, and new selections omit archived exercises. Existing session and schedule rows can still display and retain their assigned exercise. An exercise can be restored from **Admin → Exercise Catalog**.

## Migration 11 and workout history

Apply [11_workout_lifecycle.sql](../database/11_workout_lifecycle.sql) after both migration 08 files and migrations 09 and 10. Existing completed records remain completed. Incomplete sessions keep rough sets in draft_items and have no completion timestamp, so they stay outside completed-workout analytics. Cancelling a plan records a timestamp instead of deleting the row. Completion protects the linked plan and all set rows inside the same transaction. Run test/workout.lifecycle.sql only in an isolated fixture database.

Apply database/16_exercise_requests.sql after migration 15 in the project's SQL Editor using a role with migration permissions. It adds an RLS-protected request queue and authenticated submit and review functions. Review uses existing admin membership and catalog validation. Approved requests publish to the shared catalog in the review transaction. Run test/exercise-requests.database.sql only on a disposable fixture.

Apply [migration 17](../database/17_manual_schedule_dates.sql) after migration 16. It guards new or changed schedule dates and revokes member execution of the retired weekly fill function. The API supplies the validated browser timezone and the database defaults to Asia/Manila. Run test/manual-schedule.database.sql only on a disposable seeded fixture.

Apply [migration 18](../database/18_advanced_exercises_and_request_review.sql) after migration 17 in the existing project's SQL Editor with migration permissions. It seeds five Advanced exercises and adds reviewer metadata and source links. Run test/exercise-requests.database.sql only on a disposable seeded fixture after migration 18.

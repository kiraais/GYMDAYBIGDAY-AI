# GYMDAYBIGDAY AI | Testing and Documentation

GYMDAYBIGDAY AI is a personal gym training system. It helps users choose workouts for their goals and available equipment, organize sessions, record their training, and review their progress.

## 1. User guide and instructions

Open the [public application](https://gymdaybigday-ai.onrender.com/) or, after starting the development server, open [localhost on port 3001](http://localhost:3001). Use an authorized test account for a demonstration. If your Supabase project requires email confirmation, confirm the account before signing in. Use **Forgot password** to request a reset link.

| Page | How to use it |
| --- | --- |
| **Profile** | Complete your fitness profile and select your objective, experience, equipment, and preferred session length. Enter hours and minutes separately. The total must be 5 to 120 minutes. |
| **Overview** | Review completed workouts, recorded training time, active days, and your next planned workout. |
| **Exercise library** | Search for an exercise or filter by muscle group, equipment, and difficulty. Open the catalog before selecting movements for your own workout. |
| **Recommendations** | Select **Generate recommendations** and expand a card to see exercises, sets, rest, and recovery guidance. Use **Reroll recommendations** for different options, or schedule or log one of the displayed workouts. The app shows up to three eligible options at a time. |
| **Schedule** | Create a workout plan, switch between day and week views, or open a plan to reschedule it, cancel it, or log its completion. |
| **Workout log** | Enter the actual start and finish times. Add each completed exercise set with repetitions, weight or duration as appropriate. Review the suggested rest, use the timer if needed, and save the session. |
| **Progress** | Record body measurements and add goals. Choose manual progress or let the system count completed workouts, training minutes, or measurement entries recorded since the goal was created. Use date filters to review charts. |
| **Fitness assistant** | Open the panel from a signed-in screen and send a fitness question. Avoid putting account details or other personal information in the chat. |

## 2. Setup requirements

| Requirement | Configuration |
| --- | --- |
| Runtime and packages | Node.js 22 or later and npm. Run `npm ci` from the project folder. Use `npm.cmd` in Windows PowerShell if needed. |
| Database and authentication | Supabase PostgreSQL with the Data API and Supabase Auth email/password enabled. Apply the SQL scripts in the order below. |
| Login accounts | For a demo, create or use an authorized fictional test account, confirm email if required, and complete onboarding. Use two separate test accounts for isolation testing. |
| AI provider | A Gemini API key enables AI guidance and chat. Choose a supported Gemini model through configuration. Rule-based workout generation works when AI is unavailable. |
| Ports | `npm run dev` serves the local preview on port 3001 by default. `npm start` uses `PORT` with a default of 3000. Render provides its own port. |
| Supabase redirects | For local email flows, allow `http://localhost:3001/` and `http://localhost:3001/?reset=1`. For production, use the matching routes on the Render HTTPS origin. |
| Hardware | A desktop or mobile device with a web browser and network access. The app does not require sensors, wearables, or gym hardware integrations. |

### Database order

For a **new** Supabase project, run the following files separately in SQL Editor:

1. `database/COMPLETE_DATABASE_SETUP.sql`
2. `database/05_workout_operations.sql`
3. `database/06_equipment_catalog_and_rotation.sql`
4. `database/08_workout_rest_and_goal_targets.sql`
5. `database/04_validation.sql` for a read-only metadata check.

For an **existing** project, apply only missing migrations in sequence. Migration 07 is a legacy profile-picture migration and is optional. The current app uses initials in the sidebar. See [Database setup](DATABASE.md) and [Render deployment](DEPLOYMENT.md).

### Environment placeholders for submission

Copy `.env.example` to a private local `.env` for your own test run. In the submitted source package, include only placeholders, never your populated `.env` or any test passwords or tokens.

```dotenv
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_replace_me
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.1-flash-lite
PORT=3000
```

The example model can be changed by the project operator. Render reads its values from its own environment settings. Review the files in the final ZIP or repository before submitting, since Git ignore rules do not remove files from an archive created manually.

## 3. Libraries, frameworks, and AI models

| Technology | Purpose |
| --- | --- |
| HTML, CSS, JavaScript, Bootstrap 5 | Responsive interface, forms, and navigation |
| Chart.js 4 | Overview and progress charts |
| Node.js and Express 5 | Application server, authenticated endpoints, and static files |
| Supabase JavaScript SDK 2 | Auth, session handling, and PostgreSQL access under row-level security |
| PostgreSQL on Supabase | Stores profiles, catalog data, schedules, completed sessions, goals, and recommendation history |
| Google Gen AI SDK | Server-side requests for recommendation explanations and the fitness assistant |
| Gemini | `gemini-3.1-flash-lite` is the application default. `GEMINI_MODEL` selects the configured model. |
| JavaScript rule-based engine | Filters and builds workout plans using catalog constraints, profile preferences, and training history |
| dotenv, Helmet, express-rate-limit | Local environment loading, HTTP security headers, and request rate limits |
| jsPDF | Installed dependency used to prepare the separate defense handbook PDF. The current fitness interface has no PDF export. |
| Node.js test runner | Runs the local automated test suite |

## 4. Screenshots of core functions

The screenshots were captured from the application UI using fictional records and simulated services. They illustrate the interface and do not demonstrate a live Supabase or Gemini connection.

### Overview and activity charts

![Overview with completed workout, training time, and active day charts](screenshots/01-overview.png)

### Workout recommendations

![Three recommendation cards with the first workout expanded to show exercises and rest](screenshots/02-recommendations.png)

### Workout log

![Completed workout records and exercise set details](screenshots/03-workout-log.png)

## 5. Testing and verification

Run `npm.cmd test` on Windows or `npm test` from the project folder. The latest recorded local review passed all 12 tests. It also confirmed that the preview responded and signed-out requests to protected routes returned HTTP 401.

For live acceptance, use fictional test accounts to confirm sign-in, scheduling and completion, rest interval persistence, automatic goals, private-data isolation, and AI availability and fallback. Record actual results before claiming that the current Render deployment passed. See [Testing procedures and results](TESTING.md).

# Quiz @ Case

Quiz @ Case is a Next.js and Supabase examination app. Faculty publish assessments through course workspaces, students join subjects by invitation, and invigilators can monitor progress with a quiz-specific passcode.

## Run locally

Use Node.js 22.18 or later. Install dependencies with `npm ci`, configure `.env.local`, and start the app with `npm run dev`.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public key used by the browser for Supabase Auth |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key used by authorized server actions |
| `ADMIN_CREATOR_PASSCODE` | Super-admin sign-in secret |

Run `npm test`, `npm run lint`, and `npm run build` before deploying.

## Deploy the exam integrity update

The [exam integrity migration](supabase/migrations/202612130001_exam_integrity.sql) extends an existing Quiz @ Case database. It expects the deployed schema for profiles, subjects, enrollments, quizzes, and attempts. The repository does not contain the original schema or Supabase Auth configuration.

1. Apply the migration to staging and test sign-up with email confirmation. Check that the existing Auth profile trigger can still create a student profile after direct browser table access is revoked.
2. Run a timed assessment with a student and its owning instructor. Check close-time and timeout handling, refresh during an attempt, editing the question bank while the attempt is open, and exporting the resulting gradebook. Verify that the invigilator passcode opens a read-only monitor.
3. Roll out the migration and application together between assessments. Super admins will need to sign in again. For assessments still using the old default monitor passcode, open the quiz editor and save with the field blank to generate a replacement. Share the replacement with authorized invigilators.

The exam clock starts on the server and stops at the earlier of the duration limit and the closing time in effect when the attempt starts. At the deadline, the server grades answers it received before the cutoff. Answers queued in the browser need time to sync. New attempts retain the questions and shuffled options the candidate saw. Attempts created before this update have no question snapshot and still fall back to the quiz bank where needed.

Browser integrity flags provide context for invigilators. Use access controls, assessment rules, and human review for high-stakes exams. University email or roster verification requires an institutional identity policy in Supabase.

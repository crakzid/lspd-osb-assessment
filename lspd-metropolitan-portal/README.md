# LSPD Office of Special Operations Bureau Assessment

## Included
- Candidate portal for B-Platoon, D-Platoon, Air Support Division (ASD), and Detective Bureau
- Admin login using Supabase Auth
- Question editor with no fixed question-count minimum
- Every question has a unique question code (for example `MET-B-001`, `ASD-001`, `DB-001`)
- Each question can target ALL divisions or one specific division/unit
- Exam settings and publish switch
- Server-side scoring; answer keys are not sent to candidates
- Candidate results dashboard
- Netlify Function backend

## Update an existing Supabase project
1. Open Supabase -> SQL Editor -> New query.
2. Open `supabase-migration-osb.sql` from this package, copy all its contents, paste into SQL Editor, and click Run.
3. This migration preserves existing questions and maps their old B/D targeting. Existing questions receive `LEGACY-0001` style codes; you can rename them in the editor.

## Netlify environment variables
In Netlify Site configuration -> Environment variables, set:
- `SUPABASE_URL` = your Supabase Project URL
- `SUPABASE_PUBLISHABLE_KEY` = your Supabase publishable key
- `SUPABASE_SECRET_KEY` = your Supabase secret key (server-side only; never put this in public files)

Redeploy the site after updating the files and environment variables. Keep the Supabase secret key private.

## GitHub update
Upload/commit the contents of the `lspd-metropolitan-portal` folder to the repository connected to Netlify. Include the new `supabase-migration-osb.sql` file in the repository root or keep it beside the README. Netlify should redeploy from the connected branch.

## Admin setup
Sign in with the Supabase Auth account that has the `admin` role in `public.user_roles`. In Settings, set the assessment access code, duration, pass mark, and publish switch. Add questions in Question Editor. Every new question requires a unique question code.

## Question code suggestions
- `MET-B-001` = B-Platoon
- `MET-D-001` = D-Platoon
- `ASD-001` = Air Support Division
- `DB-001` = Detective Bureau
- `OSB-001` = shared question for all units

The question code is an admin reference label, not the candidate's access code.

## Browser integrity limitation
The browser can report tab visibility and fullscreen changes, but cannot reliably detect all app switching or operating-system shortcuts. Reported visibility/fullscreen exits are treated as automatic failed submissions. This is deterrence, not tamper-proof proctoring.

# BuildLab

Workshop project management in one app: Overview, Design (3D designs, cut list, cut optimizer, print parts), Components (hardware and the electronics inventory), Wiring (GPIO manager), Build (instructions, import, Workshop Mode), Code, Testing (experiments, completion criteria, test bench and history) and Files. Lengths keep millimetres and inches as separate values. Next.js (App Router), Supabase and Vercel.

- Live: https://buildlab-phi.vercel.app (Vercel project `buildlab`, deploys from `main`).
- Architecture, environment variables, pending database cleanup and the Build Assistant: [`docs/buildlab.md`](docs/buildlab.md).
- Deleting projects and permanent cleanup: [`docs/DELETION.md`](docs/DELETION.md).
- The old app (with the Classic screens) is kept in Git as the tag and branch `classic-archive`.

## Quick start

1. Create a Supabase project and run `supabase/migrations/0001` to `0013` in order (SQL editor or `supabase db push`).
2. `cp .env.local.example .env.local` and fill in the Supabase URL and publishable key.
3. `npm install && npm run dev`, open http://localhost:3000 and create an account.
4. Deploy: import the repository in Vercel and set the same variables.

## Checks

`npm test`, `npm run lint`, `npx tsc --noEmit`. Database behaviour tests run against a throwaway local Postgres: `bash supabase/tests/run.sh` (see `docs/buildlab.md`).

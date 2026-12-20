# JobPilot

A personal tool that finds jobs, ranks them, tailors my resume, applies where it can, and keeps a full history.

## Getting started

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:3000. The database is created on first run.

| Command | What it does |
|---|---|
| `npm run dev` | Updates the database, then starts the app |
| `npm test` | Runs the tests |
| `npm run typecheck` / `npm run lint` | Checks types / code style |
| `npm run db:generate` | Creates a migration after editing `core/src/db/schema.ts` |
| `npm run db:migrate` | Applies new migrations |
| `npm run db:reset` | Development only. Starts an empty database and keeps the old one as a `.bak` file. Stop the app first. |

## Layout

- `app/`: the Next.js UI
- `core/`: everything the UI, worker and MCP server share (database, settings)
- `data/`: my profile and answers. Only the `*.example.json` versions are committed.
- `storage/`: the database, PDFs and screenshots. Not committed. Set `JOBPILOT_DATA_DIR` in `.env.local` to move it.

Timestamps are stored in UTC and shown in Toronto time.

## Features

### Settings

The Settings page controls filters, scoring, freshness tiers, application limits, auto-submit and emails. Everything is stored in the database and validated before saving. Auto-submit is off by default for every site.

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
| `npm run db:migrate` | Applies new migrations, and fills an empty watchlist |
| `npm run db:reset` | Development only. Starts an empty database and keeps the old one as a `.bak` file. Stop the app first. |

## Layout

- `app/`: the Next.js UI
- `core/`: everything the UI, worker and MCP server share (database, settings, knowledge base, job sources)
- `data/`: my profile and answers. Only the `*.example.json` versions and `companies.json` are committed.
- `storage/`: the database, PDFs and screenshots. Not committed. Set `JOBPILOT_DATA_DIR` in `.env.local` to move it.

Timestamps are stored in UTC and shown in Toronto time.

## Features

### Settings

The Settings page controls filters, scoring, freshness tiers, application limits, auto-submit and emails. Everything is stored in the database and validated before saving. Auto-submit is off by default for every site.

### Knowledge base

Everything JobPilot knows about me lives in `data/`. The real files are private, so on a new machine copy each `*.example.json` to the same name without `.example`, then replace its content.

| File | Content |
|---|---|
| `profile.json` | Experience, projects, skills, education. The example holds fake data. |
| `answers.json` | Answers to common form questions in English and French, used exactly as written |
| `stories.json` | STAR stories for "tell us about a time…" questions |
| `resume-rules.md` | How resumes are written and formatted |

- `"exclude": true` hides any item or bullet from everything an employer could receive.
- `TODO` marks a field to fill in later. It shows up as a gap and is left out until then.
- `"end": null` means Present, and `"repo": null` means there is no public repo.
- Keys starting with `_`, and `note` on a job, are private notes.

The Profile page shows all of it, with a list of gaps. In code, anything written for an employer must read the profile through `getUsableProfile()` from `@jobpilot/core/knowledge`.

### Jobs and watchlist

"Fetch now" on the Jobs page reads the public job boards of every company on the watchlist that uses Greenhouse, Lever, Ashby or Workday, searches Adzuna, and saves the jobs that match the filters in Settings.

- **Watchlist:** `data/companies.json` fills the database the first time. After that the database is what counts, so editing the file has no effect. The job site is detected from the careers URL. Companies on another site show as "adapter pending".
- **Workday:** only jobs in your locations are listed, and descriptions are only loaded for jobs that match.
- **CAPTCHA:** a company whose site asks for one is marked "blocked" and left alone for a day. JobPilot never tries to get past it.
- **Adzuna:** searches all of Canada's job ads for your titles and locations, with as few calls as possible: all titles in one search, and one search for the whole Toronto area. Settings has the maximum per fetch (5 by default) and an off switch, and the Jobs page shows how many calls were used in total. It needs two free keys in `.env.local`, see `.env.example`, and is skipped without them. Adzuna jobs don't close by themselves.
- **Updates:** a job seen before is updated and keeps its first-seen date. A job that leaves its board is marked closed, never deleted.
- **Duplicates:** the same job found through two sources is listed once. The company's own board comes first, because it has the real apply link.
- **Filters:** they apply when a job is first saved. After changing them, "Re-apply filters" shows what would change, then marks the other jobs as "skipped (filter)". Nothing is deleted: loosen the filters and click it again to get jobs back. Jobs with an application, jobs you shortlisted or skipped, and jobs you added yourself are never touched. The experience limit, if turned on, only applies here.
- **Errors:** one company failing doesn't stop the others. Its error is shown on the watchlist.
- **Add a job by link:** links to Greenhouse, Lever, Ashby and Workday are read automatically. Any other site is saved as a link without being opened, and you fill in the details.
- **Mark as applied:** on a job's page, for applications made outside JobPilot. It blocks a second application to the same job, including through a copy from another source. "Undo applied" fixes a misclick. The change log keeps what was removed.

### Scoring and the Today page

"Score jobs" gives each open, unscored job a fit score from 0 to 100, with reasons and gaps.

- **Provider:** OpenRouter by default, with `anthropic/claude-haiku-5.5`. Settings can change the model, or switch to Anthropic directly. Each needs its own key in `.env.local` (see `.env.example`). Without it, the Score button says which key to add.

- **Cost:** the estimate is shown before each run, using the model's current prices from OpenRouter's public list. The real cost is saved with the run: OpenRouter reports it with each answer, and for Anthropic it's worked out from the prices in `core/src/scoring/cost.ts`. Scoring stops at the monthly budget in Settings ($5 by default).
- **Failures:** an unusable answer is asked for again once. After that the job is marked "Score failed" and left alone, so it can't cost money on every run. Its page has a "Try again" button. A wrong key, no credit left, or the provider being down stops the run.
- **Caching:** with Claude models, the instructions and profile are cached, so each job only pays full price for its own posting.
- **What is sent:** the usable profile without name, email, phone or links, and the posting without its benefits and legal text. The posting is treated as data, never as instructions.
- **Free check first:** a posting that mentions none of my skills gets a 10 without using the AI. Short excerpts and entry-level postings always go to the AI.
- **Scored once:** again only if the description changes. Changing the profile doesn't re-score anything.
- **Internships:** at most 25, unless recent graduates can apply. The Jobs page can show or hide them.
- **Priority:** fit × freshness weight × watchlist boost, worked out each time it's shown. A job's age counts from its posted date, or from when it was first seen if that's unknown.

The Today page shows the ten unreviewed jobs with the highest priority.

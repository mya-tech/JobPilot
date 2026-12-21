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

## Design

A quiet, neutral look: light and dark follow the system. The tokens (colours, type sizes, radius, field shadow) are in `app/src/app/globals.css`, as CSS variables for light and dark, read by the Tailwind theme.

- **Type:** the system font (Inter if installed), 15px body, 24px regular page titles with a muted subtitle.
- **Colour:** near-black on off-white, hairline dividers, one accent blue for links, focus and switches. Only the Match dot and the "Fresh" tag have their own colours.
- **Building blocks** (`app/src/components`): `Page` (title, subtitle, a 768px column or 1100px for tables), `Rows`/`Row` (label and description on the left, value or control on the right, as in Settings, Profile and job details), `Chips` (the selected filter is a black pill), `Card`, `UsageBar`, `Select` (a native select drawn as a pill), and the pill `Button` (grey by default, black for the main action) and `Input`.
- **Sidebar:** 260px, can be closed (remembered in the browser), and a drawer behind a menu button on phones. "New chat" is a placeholder for later.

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

"Fetch now" on the Jobs page reads the public job boards of every company on the watchlist that uses Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, BambooHR, Teamtailor or Workday, searches Adzuna, and saves the jobs that match the filters in Settings.

- **Watchlist:** `data/companies.json` fills the database the first time. After that the database is what counts, so editing the file has no effect. The job site is detected from the careers URL. Companies on another site show as "adapter pending".
- **Workday, SmartRecruiters, BambooHR:** their lists have no descriptions, so a description is only loaded (one request each) for a new or renamed job that matches the filters. Workday only lists jobs in your locations. At most 40 descriptions per company per fetch; the rest come next time.
- **Requests:** every request says it comes from `JobPilot` (its user agent).
- **CAPTCHA:** a company whose site asks for one is marked "blocked" and left alone for a day. JobPilot never tries to get past it.
- **Adzuna:** searches all of Canada's job ads for your titles and locations, with as few calls as possible: all titles in one search, and one search for the whole Toronto area. Settings has the maximum per fetch (5 by default) and an off switch, and the Jobs page shows how many calls were used in total. It needs two free keys in `.env.local`, see `.env.example`, and is skipped without them. Adzuna jobs don't close by themselves.
- **Updates:** a job seen before is updated and keeps its first-seen date. A job that leaves its board is marked closed, never deleted.
- **Duplicates:** the same job found through two sources is listed once. The company's own board comes first, because it has the real apply link.
- **Filters:** they apply when a job is first saved. After changing them, "Re-apply filters" shows what would change, then marks the other jobs as "skipped (filter)". Nothing is deleted: loosen the filters and click it again to get jobs back. Jobs with an application, jobs you shortlisted or skipped, and jobs you added yourself are never touched. The experience limit, if turned on, only applies here.
- **Maximum age:** jobs older than the limit in Settings (30 days by default) are marked "skipped (too old)". The age counts from the posted date, or the first-seen date if that's unknown. Fetch does this for new jobs, and "Re-apply filters" shows the count and does it for all of them. Raise the limit and re-apply to get them back. The same jobs as above are never touched.
- **Sources:** the Jobs page filters by source (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, BambooHR, Teamtailor, Workday, Adzuna, Manual). Each fetch says how many new jobs came from each.
- **Full descriptions for Adzuna jobs:** Adzuna only shares an excerpt, and JobPilot never opens its redirect links. Instead, at the end of each fetch, it looks for the company's own public board: it tries likely names (e.g. `vivtechnologies`, `viv-technologies`, `viv`, or the initials of a long name) on Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, BambooHR, Teamtailor, all eight at once for each name. A board only counts if it has the same job (similar title, same city; North York and East York count as Toronto), so another company with the same name is ignored. On boards whose list has no descriptions, only the matching jobs and the ones that pass the filters are loaded. When found, the board's job, with its full description and real apply link, becomes the main one, and the company joins the watchlist as "discovered" (boost ×1). Remove it there if it's wrong; it won't come back. A company without a board is searched again after 30 days. Settings has the maximum number of companies searched per fetch (20 by default, 0 turns it off), best matches first; the rest wait for the next fetch. Workday isn't searched, because its site names can't be guessed; a long name whose initials match a watchlist company (CIBC) is linked to it directly.
- **Careers pages:** for Adzuna jobs of a watchlist company with no supported job board, each fetch reads the company's careers page (at most 5 pages per fetch, each at most weekly unless a new job came) for schema.org `JobPosting` data, and the job's own page if the careers page links to it. Only employer pages: Adzuna, LinkedIn, Indeed and other job sites are never opened. robots.txt is checked first, and each page is one request. Pages that add this data with JavaScript can't be read, since JobPilot doesn't run scripts.
- **Partial descriptions:** a job still on an excerpt (Adzuna, or under 800 characters) is scored with "low confidence": the AI is told it's an excerpt, so it doesn't count requirements it can't see. The job page says so. It's scored again by itself when the full description arrives, and the note goes away.
- **Paste link:** on a partial job, paste the address of the employer's posting (the page you land on after Apply). A link to a supported job board is read through its API: that job becomes the main one, and the company joins the watchlist as "discovered". Any other page is read through its `JobPosting` data, with the same rules as careers pages, and the job shows "From {site}". Either way the job is scored again right away. "Paste full description" (the text itself) is the last resort. Later fetches keep a description from either.
- **Copy:** the description has a Copy button, for plain text.
- **Errors:** one company failing doesn't stop the others. Its error is shown on the watchlist.
- **Add a job by link:** links to Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, BambooHR, Teamtailor and Workday are read automatically. Any other site is saved as a link without being opened, and you fill in the details.
- **Mark as applied:** on a job's page, for applications made outside JobPilot. It blocks a second application to the same job, including through a copy from another source. "Undo applied" fixes a misclick. The change log keeps what was removed.

### Scoring and the Today page

"Score jobs" gives each open, unscored job a match score from 0 to 100, with reasons, gaps and notes. It's shown as "72 · Good": 85+ Strong, 70–84 Good, 55–69 Stretch, below 55 Weak.

- **After each fetch:** the new jobs that pass the filters are scored automatically, within the budget. The Fetch button shows the progress, and its message says how many were scored and for how much. Settings has an off switch.
- **One job:** "Score this job" on any job's page, including jobs you applied to, always asks the AI (about a tenth of a cent). "Score jobs" still skips applied jobs.
- **Speed:** 5 requests at the same time by default (Settings, 1 to 10). A rate limit is retried up to 3 times, waiting as long as the provider asks.

- **Provider:** OpenRouter by default, with `anthropic/claude-haiku-5.5`. Settings can change the model, or switch to Anthropic directly. Each needs its own key in `.env.local` (see `.env.example`). Without it, the Score button says which key to add.

- **Cost:** the estimate is shown before each run, using the model's current prices from OpenRouter's public list. The real cost is saved with the run: OpenRouter reports it with each answer, and for Anthropic it's worked out from the prices in `core/src/scoring/cost.ts`. Scoring stops at the monthly budget in Settings ($5 by default).
- **Failures:** an unusable answer is asked for again once. After that the job is marked "Score failed" and left alone, so it can't cost money on every run. Its page has a "Try again" button. A wrong key, no credit left, or the provider being down stops the run.
- **Caching:** with Claude models, the instructions and profile are cached, so each job only pays full price for its own posting.
- **What is sent:** the usable profile without name, email, phone or links, and the posting without its benefits and legal text. The posting is treated as data, never as instructions.
- **Free check first:** a posting that mentions none of my skills gets a 10 without using the AI. Short excerpts and entry-level postings always go to the AI.
- **Scored once:** again only if the description changes. Changing the profile doesn't re-score anything.
- **Internships:** at most 25, unless recent graduates can apply. The Jobs page can show or hide them.
- **Priority:** match × freshness weight × watchlist boost × 1.3 if you shortlisted the job, worked out each time it's shown. Lists show it as High, Medium or Low, with the number in a tooltip and on the job's page. High needs a priority of 40 and a match of 70 (Good) or more; Medium needs 20 and a match of 55 (Stretch). A Weak match is always Low, however fresh. All four numbers are in Settings. A job's age counts from its posted date, or from when it was first seen if that's unknown.
- **Jobs table:** Job · Location · Posted · Match · Priority · Status. Sort by "Apply first" (priority, the default), "Best match" or "Newest"; unscored jobs come last. A "Fresh" tag marks jobs from the last 24 hours. On a phone, location and posted date move under the title.

The Today page shows the jobs you shortlisted and haven't applied to yet, then the ten unreviewed jobs with the highest priority.

# Hostel Loop

I run this project for the Shree Swaminarayan Gurukul hostel in Bangalore. It does two jobs: students get back every piece of clothing they hand in, and no parcel goes missing between the gate and the student.

If you are an AI agent or a developer who has just opened this repository, read this page before you touch anything. It is written in my voice because the decisions in it are mine. An AI agent (Claude Code) typed most of the code; I said what to build, tried it, sent back what was wrong, and chose what stayed. When the code and this page disagree, tell me. Don't guess.

**Contents:** [Start it](#start-it) · [How I want you to work](#how-i-want-you-to-work) · [Why it exists](#why-it-exists) · [A day at the hostel](#a-day-at-the-hostel) · [How it is built](#how-it-is-built) · [Where everything is](#where-everything-is) · [Screens](#every-screen) · [Look and movement](#look-and-movement) · [How it got here](#how-it-got-here) · [Tested and not tested](#tested-and-not-tested) · [What to do next](#what-to-do-next) · [Recipes](#recipes) · [Sources](#sources) · [Words](#words)

## Start it

**On a hostel computer.** Double-click `Start Hostel Loop.cmd`. The first start takes a few minutes. Then the browser opens and shows one card with one button: **Start**. Each card after that asks for one thing. You need the hostel's Google account.

**As a developer.** Node 22 or newer.

```bash
npm ci
npm run dev          # http://localhost:3000, starts empty at the set-up
npm run app          # the finished app on port 3300, what the .cmd file runs
npm run dev:fresh    # an empty install in a throwaway folder, port 3200
npm run typecheck && npm run lint && npm test && npm run build
```

Use `localhost`, not `127.0.0.1`; Next.js blocks the second one in development. The phone version is at `/m`.

To put it online, follow [docs/DEPLOY-CLOUD-RUN.md](docs/DEPLOY-CLOUD-RUN.md).

## How I want you to work

1. **Google Sheets is the database. Google Drive keeps the photos.** I will not accept another database. No PostgreSQL, Supabase or Firebase.
2. **Keep it free.** Every service has to have a free tier we can live on.
3. **The people using this may not read well.** Few words, big targets, one question at a time. A nine-year-old should manage it. If a screen needs explaining, it is wrong.
4. **Never make up data or rules.** The app ships empty. If the hostel's rule is unknown, block the action or leave it pending, write the question in [docs/DECISIONS.md](docs/DECISIONS.md), and ask me.
5. **Look at your own work.** Open the page at phone, tablet and desktop size. A passing test does not tell you that a button fell off the screen.
6. **Say what you did not test.** I would rather read "not tried on a real phone" than find out at the gate.
7. **Delete what is no longer used,** and leave no developer notes on the screens.
8. **Ask before anything that can't be undone:** going live, changing real spreadsheets, or sending a message to anyone outside the app.
9. **This repository is public.** No student names, PINs, keys, email addresses or photos, in code, tests, commits or docs.

Rules for changing the code itself are in [AGENTS.md](AGENTS.md).

## Why it exists

Many students' clothes are washed together, and a parcel passes through several hands before it reaches a student. Without a count at each step, nobody can say where something was lost.

So the app keeps two promises:

- **Count in, count out.** The number of clothes returned is compared with the number taken in. The person counting is not shown the first number, because then they would just repeat it.
- **One holder at a time.** A parcel is always with exactly one person or place, and every change of hands is counted by the person receiving.

Everything else in the code supports those two.

## A day at the hostel

**Laundry.** A supervisor or manager opens a round. The laundry worker counts aloud; the **warden** types the student's Member ID and the number. When clothes come back it goes the same way. If the number differs, a pop-up asks to check again. After a second different count it can be saved as missing, and it then shows on the dashboard for 30 days. A round closes only when every student matches or has a report.

**Parcels.**

```mermaid
flowchart LR
  G[Guard registers parcel<br/>and takes a photo] --> B[Guard makes a sealed batch<br/>and names the warden]
  B --> W[Warden counts<br/>at the gate]
  W --> P[Parcel room counts again]
  P --> L[List printed for the wall]
  P --> S[Student collects<br/>6 to 8 PM]
```

A batch is sealed once it is made. Parcels that arrive after the warden has left go into the next batch of the day, so nobody can quietly add to one that has been counted. Parcels in the room by 5:30 PM can be collected the same evening. Each branch can change these times.

**Who does what.**

| Person | Can | Cannot |
| --- | --- | --- |
| Laundry worker | See progress | Record anything |
| Warden | Record clothes in and out, carry and receive parcels | Register parcels, manage people |
| Guard | Register parcels, make batches | See laundry |
| Parcel room worker | Receive batches, hand parcels to students | See laundry |
| Laundry supervisor | Open and close rounds, fix mistakes with a reason | Do the counting |
| Hostel supervisor, branch admin | See both sides, fix mistakes with a reason | Do the hands-on work |
| Main admin | Everything about branches, people and settings | Do the hands-on work |
| Auditor | Read | Change anything |

Managers can't record work on purpose. If they could, "who counted this?" would stop having a clear answer. The full list is `DEFAULT_ROLE_PERMISSIONS` in [lib/shared/permissions.ts](lib/shared/permissions.ts).

## How it is built

One Node server (Next.js 16, React 19, TypeScript, Tailwind 4). No queue, no second service.

```mermaid
flowchart LR
  Screen -->|POST /api/ops| Dispatch[dispatch.ts<br/>who, may they, valid?]
  Screen -->|GET /api/data/view| Memory[(copy in memory)]
  Dispatch --> Rule[domain/*.ts<br/>the hostel's rule]
  Rule --> Writer[writer.ts<br/>one at a time]
  Writer -->|one request<br/>per 250 ms| Sheets[(Google Sheets)]
  Writer --> Memory
  Sheets -->|re-read every 5 min| Memory
  Screen -->|photos| Drive[(Google Drive)]
```

What a newcomer needs to know, in plain words first and the technical term after:

- **There is one door for changes.** Every change goes to `POST /api/ops` with a type, a payload and an ID (*command pattern*). If you find yourself writing to a sheet anywhere else, stop.
- **Only one server may write.** Google Sheets has no locks, so the server holds a kind of ticket in the main spreadsheet and renews it (*fenced lease*). A second server can read but not save. After a crash, saving pauses for up to a minute until the old ticket runs out.
- **Changes travel in groups.** Google allows 60 writes a minute per account. All changes in the same quarter of a second go out as one request (*group commit*).
- **Pressing twice does not save twice.** Each change has its own ID and leaves a receipt in the same write (*idempotency*). A repeat gets the first answer back.
- **History is never rewritten.** Fixing a number adds a correction that keeps the old one (*append-only log*).
- **It works without internet for three things:** clothes in, clothes out, and registering a parcel. They wait on the device, encrypted, and are sent later (*outbox*). Handing over a parcel always needs a connection.
- **The branch comes from who you are,** never from what the browser asks for.

A request followed step by step is in [docs/MENTAL-MODEL.md](docs/MENTAL-MODEL.md), section 3. The deeper design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**What is stored where**

| Place | What |
| --- | --- |
| Main spreadsheet | Branches, staff, permissions, settings, change log |
| Sign-in keys spreadsheet | Scrambled PINs only. Never shared |
| One spreadsheet per branch | Floors, students, laundry, parcels, corrections, history |
| Drive folder | Parcel photos, yearly archives |
| `install.json` and `secret.key` on the server | Google access, encrypted. No records. Never in Git |
| The tablet | Unsent work and a short-lived copy, encrypted |

Every tab and column is listed in [lib/server/sheets/schema.ts](lib/server/sheets/schema.ts).

## Where everything is

```
app/                    addresses only; each page.tsx loads a component from below
  (app)/                tablet and desktop pages, behind sign-in
  m/                    phone pages
  api/                  ops (changes), data (reading), auth, photos, setup, health
components/
  features/             the screens: laundry, parcels, home, admin, records, sign-in, setup, account
  shell/                sidebar, header, phone frame, lock screen, opening logo
  brand/                logo, ocean, curtain, calendar
  ui/                   buttons, dialogs, cards that open in layers
  reactbits/, swishy/   other people's components; change them through props, do not rewrite
mobile/                 phone-only screens and frame
lib/shared/             used by browser and server: permissions, words in 3 languages, checks, times
lib/client/             browser: sending, offline storage, camera reading, the water
lib/server/
  ops/                  the one door for changes
  domain/               the hostel's rules
  db/                   writer, lease, copy in memory
  sheets/               Google Sheets, a stand-in for tests, the columns
  auth/                 PINs, sessions, trusted devices
  setup.ts, install.ts  the first-time set-up
tests/                  unit, integration, e2e (browser), load
docs/                   the longer explanations
scripts/run.mjs         ways to start the app
_legacy/                the project before the rewrite, as one archive. Nothing uses it
```

| To change… | Go to |
| --- | --- |
| A rule: who, when, how many | `lib/server/domain/` |
| Words on a screen | `lib/shared/i18n.ts` (English, Kannada and Hindi together) |
| What a page is given to show | `lib/server/queries.ts` |
| Who may do what | `lib/shared/permissions.ts` |
| Colours | `app/globals.css`; personal themes in `lib/shared/look.ts` |
| Set-up cards | `components/features/setup/Setup.tsx` |
| Default times, days to keep things | the settings list in `lib/shared/validation.ts`, and Settings in the app |

## Every screen

| Address | What it is for | Code |
| --- | --- | --- |
| `/setup` | First-time set-up, one card at a time | `components/features/setup/` |
| `/sign-in` | Staff ID, then a 6-digit PIN | `components/features/sign-in/` |
| `/dashboard` | Today at a glance; laundry and parcels separately, both for managers | `components/features/home/` |
| `/laundry` | Room by room: Member ID, number, confirm | `components/features/laundry/RoomStep.tsx` |
| `/laundry/cycles`, `/laundry/lost` | Rounds; missing clothes | `components/features/laundry/` |
| `/parcels`, `/parcels/[id]` | Register, find and hand over parcels; one parcel's journey | `components/features/parcels/` |
| `/transfers` | Batches from gate to parcel room | `components/features/parcels/Transfers.tsx` |
| `/parcels/notice` | The printed list for the wall | `components/features/parcels/ParcelNotice.tsx` |
| `/pending`, `/my-work`, `/activity`, `/search` | What waits, what I did, what happened, find anything | `components/features/records/` |
| `/account` | Name, picture, colours, PIN, trusted devices | `components/features/account/` |
| `/admin/students`, `/admin/staff`, `/admin/settings`, `/admin/reports`, `/admin/audit` | Managing | `components/features/admin/` |
| `/m/home`, `/m/laundry`, `/m/parcels`, `/m/register`, `/m/collect`, `/m/profile` | The phone version | `mobile/screens/`, otherwise shared |

## Look and movement

I sent this back many times, so please don't start again from your own taste.

- Warm grey page `#e5e4e0`, card `#faf9f6`, near-black ink `#1d1d1d`, and one blue `#0400ff`. Text on the blue is white.
- **Oswald** in capitals for titles, **Geist** for everything else.
- No gradients, glows, outline-only buttons, slogans or demo notices.
- One huge button per screen (`ContinueButton`, 92 px tall, 72 on short screens). Everything else stays modest.
- Phone text is small and a phone page fits without scrolling. More content opens as a card on top, with a back arrow (`LayerSheet`).
- 12-hour times. "Missing clothes", not "discrepancy".

**The ocean.** On tablet and desktop, blue water fills the bottom of the sign-in page. It is calculated, not a looping picture: each 14 px column pulls on its neighbours, random gusts push it, and a slow tide lifts it (`lib/client/water.ts`). Crests stay within 135 px above the calm line and 50 px below, so words on the water are always readable. During set-up it rises as you get closer to the end. On a phone the blue is one smooth wave at the top and nothing more.

**The opening.** The shirt and box draw themselves in black, blue pours over them, HOSTEL LOOP assembles, the blue lifts, and the sign-in card arrives. The logo is drawn once; I don't want a looping loader. People who ask their device for less movement get the finished page at once.

Animate `transform` and `opacity` only, with `cubic-bezier(0.32, 0.72, 0, 1)`. Anything else stutters on cheap tablets.

## How it got here

My chat with the agent is not in this repository, because it contains a PIN and personal details. This is what was decided in it, in order.

| When (2026) | What I asked for or decided | Why |
| --- | --- | --- |
| 26 Dec | Replace the old project (QR labels, queues, four services) with one simple server | It described a different way of working. [docs/AUDIT.md](docs/AUDIT.md) |
| 26 Dec | Sheets and Drive only | My requirement from the start, and it stays free |
| 28 Dec | Staff ID and 6-digit PIN for everyone; five wrong PINs lock the account | Quick to type on a shared tablet |
| 28 Dec | Lost clothes: just inform, no approval steps | "Just inform, don't complicate" |
| 28 Dec | Set-up with "Sign in with Google" instead of copied keys | The hostel's admin is not a programmer |
| 28 Dec | Oswald, one blue, no gradients | The first designs looked cheap to me |
| 28 Dec | Cards in layers, Member IDs like AG0137, camera that reads the label | Less typing, and no long pages |
| 30 Dec | A phone version of its own | Everything on a phone should fit one screen |
| 30 Dec | Settings as single questions | Too complicated for the people who use it |
| 30 Dec | The warden records laundry, the worker only counts | That is how the hostel really works |
| 30 Dec | Sealed batches, counted three times; later parcels go in the next batch | The guard must not add to parcels already given away |
| 30 Dec | Separate dashboards; managers only watch | Each person sees their own work |
| 30 Dec | Water that behaves like water; a plain wave on phones | It should rise and fall, not just flow past |
| 30 Dec | No made-up data anywhere in the app | It is about to hold real records |
| 30 Dec | Set-up as cards with one button, started by pressing Start | The old page told people to go and find a link |

Alternatives that were considered, and technical reasons, are in [docs/DECISIONS.md](docs/DECISIONS.md).

## Tested and not tested

As of 30 December 2026:

| Check | Result |
| --- | --- |
| `npm test` | 107 of 107 pass |
| First day in a real browser: set-up through the cards, first students and staff, first laundry, all 24 pages | Passes. Google's own pages were played by a stand-in |
| A full day in a browser: gate to student, clothes out and back, managers can only watch | Passes |
| 120 people at once for one minute, with Google's speed and limits imitated | 0 lost, 0 doubled ([report](docs/LOAD-TEST-REPORT.md)) |
| Types, lint, production build, known package problems | Clean |

**Not tested yet:** a real Google account, real phones and cameras, a real printer, Safari and Firefox, and the Kannada and Hindi wording with people who speak them.

Google may also rename a button on its pages. If a set-up card no longer matches what Google shows, fix the card.

## What to do next

Tick these off in [docs/HANDOVER.md](docs/HANDOVER.md), which has the details.

**Mine**

- [ ] Do the set-up with the hostel's Google account
- [ ] Get the official student list
- [ ] Decide: may parcel room staff also receive batches? Who hands parcels to students? May the wall list show names? Who opens laundry rounds?
- [ ] Answer the questions about independent branches ([report](docs/BRANCH-INDEPENDENCE-REPORT.md)). Don't build that part before I have

**Yours**

1. [ ] Backups, with a restore that has been tried. There are none, and this is the biggest gap
2. [ ] Repeat the day and the load test on a *test* Google account
3. [ ] Try camera, offline and printing on real devices
4. [ ] Get Kannada and Hindi checked; translate recent activity and role names
5. [ ] Order the to-do list by urgency (`TODO(human)` in `lib/server/queries.ts`; ask me, I may want to write it myself)
6. [ ] Put it online with a budget alert, then the Play Store app ([steps](docs/PLAY-STORE.md))
7. [ ] n8n automation last, with me. It may call the app or read; it never writes to the sheets

## Recipes

**Add an action.** Name and check it in `lib/shared/validation.ts`, write the rule in `lib/server/domain/`, register it in `lib/server/ops/registry.ts`, call it with `runOp`, test it in `tests/integration/`.

**Add a column.** Only at the end of a tab. Edit `schema.ts`, raise `SCHEMA_VERSION`, add a migration. Real sheets already hold records.

**Add words.** All three languages in `lib/shared/i18n.ts`. If you can't write Kannada or Hindi well, say so in the pull request.

**Run the browser tests.** They need made-up people, which only ever go in a throwaway folder:

```bash
HL_TEST_DATA_DIR=.data-test npm run test:data
HL_STORAGE=local HL_LOCAL_DATA_DIR=.data-test HL_ALLOW_LOCAL_IN_PRODUCTION=1 npx next start -p 3100
E2E_BASE_URL=http://localhost:3100 npx playwright test day smoke --project=desktop
```

For the first-day test, start the server on an empty folder and set `E2E_EMPTY=1`.

**Something is broken**

| You see | Why |
| --- | --- |
| Saving refused for a minute after a restart | The old lease is running out. Wait |
| Every page gives error 500 in development | `.next` was deleted while the server ran. Stop, delete, start |
| No Start button in set-up | You are on another device. Use the computer that runs the app |
| Google stops working after 7 days | The app in Google is still in "Testing". Press **Publish app** |
| `install.json could not be decrypted` | `secret.key` or `SESSION_SECRET` changed. Put the old one back |

More traps: [docs/MENTAL-MODEL.md](docs/MENTAL-MODEL.md), section 10.

## Sources

What the design relies on, last read on 30 December 2026:

- Google sign-in and the 7-day limit: [OAuth 2.0](https://developers.google.com/identity/protocols/oauth2), [app audience](https://support.google.com/cloud/answer/15549945)
- The key and its address rules: [OAuth clients](https://support.google.com/cloud/answer/15549257), [web server apps](https://developers.google.com/identity/protocols/oauth2/web-server), [create credentials](https://developers.google.com/workspace/guides/create-credentials)
- Seeing only our own files (`drive.file`): [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- Limits: [Sheets](https://developers.google.com/workspace/sheets/api/limits), [Cloud Run](https://cloud.google.com/run/pricing)
- Branches, n8n, hosting and Play Store: about 30 more links in [the branch report](docs/BRANCH-INDEPENDENCE-REPORT.md)
- Components and their licences: [docs/THIRD_PARTY_COMPONENTS.md](docs/THIRD_PARTY_COMPONENTS.md)
- How this page is written: [agents.md](https://agents.md) and the [humanizer](https://github.com/blader/humanizer) checklist

| Document | Read it for |
| --- | --- |
| [HANDOVER](docs/HANDOVER.md) | Current state, going live, tasks |
| [MENTAL-MODEL](docs/MENTAL-MODEL.md) | How to think about the code, and its traps |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | Writing, reading, states, offline |
| [DECISIONS](docs/DECISIONS.md) | Every decision and open question |
| [STAFF-GUIDE](docs/STAFF-GUIDE.md) | How staff use it |
| [DEPLOY-CLOUD-RUN](docs/DEPLOY-CLOUD-RUN.md), [DEPLOYMENT](docs/DEPLOYMENT.md) | Putting it online |
| [Phone app](mobile/README.md), [phone design audit](mobile/DESIGN-AUDIT.md) | The phone version |

## Words

| Word | Meaning |
| --- | --- |
| Member ID | A student's number, like AG0137 |
| Round (`cycle` in code) | One collection of laundry, from first bag in to last bag out |
| Batch | Parcels sealed and carried together, numbered from 1 each day |
| Custody | Who is holding a parcel now |
| Lease | The ticket that lets one server save |
| Unidentified | A parcel whose student is not known yet |
| Practice and live | Before and after **Go live**, which gives every branch new, empty sheets |

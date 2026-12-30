# Independent branches: investigation report (Stage A)

30 December 2026. Research and code audit only: none of the new architecture is built. Limit set by the owner: **free tier**.

How to read this: **Verified** means read in the code or on an official page on this date. **Estimate** means my own arithmetic, with the inputs shown. **Not verified** means nobody should rely on it yet.

## 1. The short answer

**Recommended: separate houses, one front door.**

- **One Hostel Loop address and one Play Store app** for every branch.
- **Each branch owns its own Google account**, and in it its own spreadsheets, photos, staff, PINs, settings and history. No shared staff list and no all-branch administrator.
- **n8n is an optional extra for each branch**, on a hostel computer. It asks Hostel Loop for work, so nothing on the hostel network is opened to the internet.
- **Laundry, parcels, in-app alerts and clean-up never depend on n8n.** If the hostel computer is off, only messages and reports wait.

Three facts drive this:

1. A Play Store app can only show a website full-screen if that website's address was **built into the app**. A new branch with its own server address would need a new app release.
2. Giving each branch its own server means each In-charge must create a cloud account, enter a card and run set-up commands. That fails the "no developer needed" goal.
3. n8n 3 officially asks for **4 GB of memory**. No free cloud server found gives that to each branch reliably.

**What "free" really means:** Google Cloud's free tier has no end date, but it **needs a billing account**, and starting the free trial needs a card. Use above the free amount is charged. The Play Store costs **US$25 once**.

**The honest trade-off:** whoever looks after the shared server could technically reach every branch's Google connection. That must be a named, trusted technical caretaker with no hostel role in the app. If this is unacceptable, each branch must run its own server, with the costs in section 4.

## 2. What the code does today (Verified)

### Must be preserved

Exact-match laundry returns, blind recount, lost-clothes reports, parcel custody with photos, counted transfers, unidentified parcels, corrections with reasons, change log, encrypted offline queue, conflict review, PIN rules and lockout, quick lock, trusted devices, three languages, profiles and themes, phone/tablet/desktop screens, one-writer saving with no duplicates. 86 automated tests pass, and the same checks pass on GitHub.

### Where branches are **not** independent

| Shared today | Where | Effect |
| --- | --- | --- |
| Staff, PIN hashes, trusted devices | `Staff`, `StaffCredentials`, `TrustedDevices` | One list for all branches; a Staff ID can be used only once in all of Gurukul |
| Branch settings and role permissions | `BranchSettings`, `RolePermissions` | Changing a role changes it for **every** branch |
| Staff and sign-in history | `CentralAudit` | One log for all |
| All-powerful role | `central_super_admin`, `branch.all` | Sees and changes every branch, and cannot be limited |
| Google account | one login in `install.json` | All branches' files belong to one account |
| Photos | one Drive folder | Branch is only a sub-folder |
| One writer lease | `runtime.ts` | One fault stops saving for all branches |
| Go live | `setup.ts` | Restarts records for **all** branches together |

Day-to-day branch checks are sound: the branch comes from the sign-in, and cross-branch requests are refused by tested code.

### Problems found

1. **Clean-up may never run on Cloud Run.** Photo deletion and report expiry use an hourly timer inside the server. With the free (request-based) setting, Google gives the server no processor time between requests. It needs an outside trigger. **Improved 30 December:** clean-up now also runs when staff use the app.
2. **A photo can be left behind forever.** If Drive refuses a deletion, the code still marks the photo deleted and forgets its address (`scheduler.ts` ignores the result of `photos.remove`). **Fixed 30 December.**
3. **Photos of parcels nobody collects are never deleted**, because the 90 days start at collection.
4. **There is no backup.** The archive makes checked copies of old history, but nothing makes or restores a full copy. The documents rely on someone downloading files monthly.
5. **Archiving does not free space**: the original rows stay.
6. **Warden verification did not exist. Built 30 December:** the warden now records laundry, and counts parcels at the gate and in the parcel room.
7. **There is no Swamiji or Hostel In-charge role.** The nearest is Branch Admin.
8. **The outside-hours alert never worked**: the screen told people to type a format the code could not read. **Fixed today** with the new settings page.
9. **Out-of-date statements in the documents**: DECISIONS said photos are never deleted (the code and tests delete after 90 days) and described passwords instead of PINs. Corrected today.
10. **The cell limit shown is old.** Google now allows 20 million cells or 100 MB per spreadsheet, not 10 million.

## 3. Google Sheets: is it good enough?

**Yes, for a hostel.** Reads come from server memory, so screens use no Google quota.

| Limit | Value | Source |
| --- | --- | --- |
| Requests | 300 reads and 300 writes a minute per project; 60 and 60 per Google account | [Sheets limits](https://developers.google.com/workspace/sheets/api/limits) |
| Price | No charge; going over the limit gives an error, not a bill | same |
| Size | 20 million cells or 100 MB | [Drive help](https://support.google.com/drive/answer/37603) |
| Free account storage | 15 GB, shared with Gmail and Photos | [Storage](https://support.google.com/drive/answer/9312312) |

- With one Google account per branch, each branch gets its own 60 writes a minute. The project total of 300 allows about **five branches saving at full speed at the same moment**; normal use is far lower.
- The practical limit is server memory and start-up time, because whole spreadsheets are loaded. **Estimate:** 500 students, two collections a week = about 1.3 million cells a year for intake and returns, plus history. Yearly archiving with safe row removal is needed.
- **Not verified:** the load test used simulated Google limits. A real test is still required.

There is no evidence yet that justifies PostgreSQL, Redis or another database.

## 4. Where to run it

| | A. All on a hostel PC | B. App online, n8n on a hostel PC | C. Own cloud server per branch | **D. One app, separate branch data** |
| --- | --- | --- | --- | --- |
| Monthly cost | Electricity (below) | ₹0 within free tier + electricity | ₹0 if free limits hold; card for every branch | **₹0 within free tier; one card** |
| One-off cost | PC if none; battery backup | same | – | – |
| Works when the PC is off | **Nothing works** | App works; messages wait | App works | App works |
| Works when hostel internet is off | Only on hostel Wi-Fi, and Google saving waits | Phones queue permitted work | same | same |
| Staff phones outside hostel | Needs a tunnel | Yes | Yes | Yes |
| In-charge sets it up alone | No | App yes; n8n needs a helper | No | **Yes** |
| One Play Store app | Only with a router or an app update | Yes | Only with a router or an app update | **Yes** |
| Upkeep | Every PC, everywhere | One app + optional PCs | Every server | **One app** |
| One fault affects | One branch | App: all. n8n: one | One branch | **All branches** |

**Recommended: D, plus B's hostel PC only where a branch wants n8n.** The same program can still run alone for one branch, so moving a branch to its own server later stays possible.

### Free cloud options checked

| Option | Finding | Verdict |
| --- | --- | --- |
| [Google Cloud Run](https://cloud.google.com/run/pricing) | Free each month **per billing account**: 2 million requests, 180,000 processor-seconds, 360,000 GiB-seconds. [No processor time between requests](https://docs.cloud.google.com/run/docs/configuring/billing-settings). | **Good for the app** |
| [Cloud Scheduler](https://cloud.google.com/scheduler/pricing) | 3 free jobs per billing account | **Good for clean-up and backup** |
| [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | Now 2 processors and 12 GB (reported halved in mid-2026). May take back servers that look idle for 7 days; "out of capacity" errors happen. | Possible for n8n, **not dependable** |
| [Google e2-micro](https://docs.cloud.google.com/free/docs/free-cloud-features) | Free in the USA only. Too small for n8n 3. | No |
| [Render free](https://render.com/docs/free) | Sleeps after 15 minutes, about a minute to wake, files are lost | No |

**The free limit that will be reached first (Estimate).** An open home screen asks for news every 30 seconds and for alerts every 45 seconds: about 200 requests an hour. Twenty devices open 8 hours a day make about **960,000 requests a month**, almost half the free allowance for **one** branch. Before adding branches, screens must ask less often. This is a small change, and the most important one for staying free.

Also: Google's free file storage covers only US regions, so the small settings file kept in Mumbai is chargeable (a tiny amount), and app images above 0.5 GB are charged.

### A hostel computer

- **Memory:** n8n 3's Docker guide says [at least 4 GB and 2 processors](https://docs.n8n.io/deploy/host-n8n/install-options/install-using-docker-compose.md). Use 8 GB. One [independent test](https://www.hostinger.com/tutorials/n8n-vps-requirements) measured about 860 MB with nothing running.
- **Price:** refurbished 8 GB mini PCs were listed at roughly **₹7,000 to ₹27,000**. Seller pages, not checked. Battery backup prices were not researched.
- **Electricity (Estimate):** 15–40 watts day and night is 11–29 units a month. At about ₹6.7 a unit (home rate from a third-party calculator, unverified; an institution's rate may differ) that is **about ₹75–₹195 a month**.
- **System:** n8n recommends 64-bit Linux for production. Windows works through WSL and Docker. [Docker Desktop](https://docs.docker.com/subscription/desktop-license/) is free only for small organisations (under 250 staff **and** under $10 million), education and personal use; Docker Engine on Linux avoids the question.
- **Must have:** starts by itself after a power cut, never sleeps, small battery backup, disk-space alert, weekly copy of the n8n folder **and its encryption key**.

**If n8n runs only on a computer that is off, its work does not run.** Nothing changes that. The design below makes work *wait* instead of being lost.

## 5. n8n

### Verified facts

| Topic | Finding |
| --- | --- |
| Your guide site | [n8n-local-setup.vercel.app](https://n8n-local-setup.vercel.app) is a set of instructions, not a running n8n. It is clear and has nothing unsafe, but `npm install -g n8n` now gives the **old version 2**. It also leaves out that a Google app in "Testing" loses access after 7 days. |
| Current version | 3.7.7. [Version 3 is Docker only](https://docs.n8n.io/hosting/installation/npm/). |
| Database | SQLite is the default. n8n [recommends PostgreSQL for production](https://docs.n8n.io/deploy/host-n8n/install-options/production-requirements.md) and advises against SQLite for multi-user use. One small branch with one n8n user can start on SQLite, as an accepted risk. |
| Automatic deletion | [On by default](https://docs.n8n.io/hosting/scaling/execution-data/): 14 days or 10,000 runs. Both can be changed. Deleted space in SQLite is reused; shrinking the file needs a "vacuum". |
| Reading results | The [API is in every self-hosted edition](https://docs.n8n.io/api/), and keys can be limited to reading runs. |
| Free edition | [No separate projects or sharing controls](https://docs.n8n.io/hosting/community-edition-features/). So **one n8n shared by branches would not separate them**: it must be one per branch. |

### Licence

From [n8n's licence questions page](https://docs.n8n.io/n8n-community-license/community-license/license-faq.md); this is a reading, not legal advice.

| Use | Result |
| --- | --- |
| A branch runs n8n for its own work | Allowed |
| n8n as a hidden engine behind Hostel Loop | Allowed |
| Giving branches ready workflows free of charge | Appears allowed |
| Branches connect their own accounts to fixed workflows | Allowed, if they cannot change the logic |
| **Letting other organisations edit workflows through our screens, or hosting n8n for them** | **Not allowed** without a commercial licence |
| Showing run details inside Hostel Loop | **Not stated.** Ask license@n8n.io in writing |

Whether the branches are one organisation or separate trusts matters here.

### Design

```
Hostel Loop (always online)                    Hostel PC (when on)
 writes a task in the branch's own sheet
   AutomationOutbox: waiting        ◄── "any work?" every minute ── n8n
                                    ──► task + facts ──────────────►  sends message
   sent / failed, by task ID        ◄── result + run summary ──────  
```

- n8n **calls out**; nothing calls in. No tunnel, no public n8n page.
- Each task has an ID and a *send-once key*. A task taken but not reported within 10 minutes becomes available again. After 5 tries it is marked failed and shown to the In-charge.
- **Honest limit:** if a message is sent and the PC dies before reporting it, one repeat is possible. Email services give no perfect protection against that.
- Collection days and times travel **with each task**, so changing a setting in Hostel Loop changes the next run. No workflow is edited.
- n8n holds one key that can only take and report tasks for its own branch. It cannot change laundry or parcel records.
- **Automation Centre:** a small workflow reads n8n's own run list on the PC and sends a summary (workflow, time, result, failed step, short error) to Hostel Loop. Real data, no names of students in it. If nothing arrives for 10 minutes the page says **"Automation computer is off"**.

### Which jobs deserve n8n?

| Job | Where | Why |
| --- | --- | --- |
| Alerts to staff in the app | Hostel Loop | Must work when the PC is off |
| Phone notifications | Hostel Loop (Web Push) | Free and direct. iPhones need the app [on the Home Screen](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) |
| Photo deletion, backup, expiry | Hostel Loop + Cloud Scheduler | Safety jobs must not depend on a PC |
| Is n8n alive? | Hostel Loop | n8n cannot report its own death |
| Daily and weekly report by email | **n8n** | Good fit |
| Email to In-charge or Swamiji: missing clothes, wrong parcel count, lockouts | **n8n** | Good fit |
| Uncollected parcel and pending verification reminders | **n8n**, plus in-app | Good fit |
| Announcements | Later | Not needed at launch |

**Start with three workflows**, not ten: daily report, serious problem email, uncollected parcels.

## 6. Google connection for each branch

- One shared, published Google app. The In-charge presses **Sign in with Google**; no Google Cloud work for the branch.
- The app asks only for `drive.file`: files Hostel Loop itself creates. Google lists it as [non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), so [full verification is not mandatory](https://support.google.com/cloud/answer/13463073). Showing a name and logo needs the lighter brand check.
- It must be **published**. In "Testing", [access ends after 7 days](https://developers.google.com/identity/protocols/oauth2). Access also ends if unused for 6 months, if removed by the owner, or by a Workspace administrator's rule.
- Files belong to the branch's account. If Hostel Loop disappears, the branch still has its records.
- **Sending email with Google needs a "sensitive" permission** and a longer review. So email goes through the branch's own n8n, or the In-charge shares the invitation from their own phone.
- Robot (service) accounts [cannot own files](https://developers.google.com/workspace/drive/api/guides/about-shareddrives), so they suit only Shared Drives.
- **Google for Nonprofits (free Workspace):** India needs a society, trust or Section 8 company **with FCRA registration**, and [schools are excluded](https://support.google.com/nonprofits/answer/3215869). Schools may qualify for [Education Fundamentals](https://edu.google.com/workspace-for-education/editions/education-fundamentals/). Gurukul must check which applies.

## 7. App and invitations

| Question | Finding |
| --- | --- |
| Can one app serve many addresses? | [Yes, but every address must be listed inside the app](https://developer.chrome.com/docs/android/trusted-web-activity/multi-origin). An unlisted one opens with a browser bar. |
| So one app + QR code? | Works well with **one** address. The QR carries only a branch code, for example `/join/BLR`. |
| Is a branch directory needed? | Yes, tiny: code, name, and an encrypted pointer to that branch's connection. No staff or students. |
| Play rules | [New apps must target Android 16 (API 36)](https://support.google.com/googleplay/android-developer/answer/11926878). Reviewers need a working practice sign-in. |
| Testers | New **personal** accounts need [12 testers for 14 days](https://support.google.com/googleplay/android-developer/answer/14151465). The page names only personal accounts, so register as an **organisation**. |
| iPhone | Safari → Add to Home Screen. Storage is [separate from Safari](https://webkit.org/tracking-prevention/), so the branch must be chosen or scanned **inside** the installed app. |

**Joining:** scan the QR or type the branch code, then Staff ID, then a one-time PIN. The QR is **not** proof of identity.

**Invitation:** the In-charge creates the account, then prints a slip or shares a message with the app link, branch QR and Staff ID. The temporary PIN is given **in person**, works once, and I suggest it expires after 7 days. Email never carries a PIN.

**Honest states:** account made → invitation sent → first sign-in → active. "Opened" and "installed" cannot be measured reliably, so they are not shown.

**Who may open a branch?** Proposed: the caretaker gives a one-time branch code after confirming with the branch by a known phone number. It works once and creates only that branch.

## 8. How long to keep things (proposal, needs approval)

| Item | Proposed | Today |
| --- | --- | --- |
| Successful n8n runs | 7 days | n8n default 14 |
| Failed n8n runs | 30 days (summary kept in Hostel Loop, because n8n has one age limit for both) | – |
| Finished automation tasks | 30 days | – |
| Server logs | 30 days (Cloud Run's log store) | default |
| Parcel photos | 90 days after collection | Built and tested |
| Photos of uncollected parcels | Ask the In-charge after 90 days; never automatic | Kept forever |
| Photos taken but never registered | 7 days | Kept forever |
| Phone copies of pages | Wiped at sign-out | Built |
| Sent offline work on the phone | 7 days | Check in Stage C |
| **Unsent** offline work | **Never deleted automatically** | Built |
| "Already done" receipts | 1 year, then archived | Kept forever |
| Backups | 7 daily, 4 weekly, 12 monthly; the last good one is never deleted | None |
| Laundry, parcel and audit history | 3 years, then a checked archive file. Never simply deleted | Kept |

Nothing with a dispute hold, open problem or unsent work is ever deleted. Every deletion writes a line in the change log.

**Storage warning:** a daily check shows Drive use, spreadsheet size and (from n8n) disk space. Yellow at 70%, red at 85%. **Estimate:** 50 parcels a day × 0.4 MB × about 100 days ≈ 2 GB of photos.

**Privacy law:** student records are children's data under India's DPDP Act and 2025 Rules. The school exemptions [appear narrow](https://www.storyboard18.com/digital/dpdp-rules-carve-out-key-exemptions-for-healthcare-providers-schools-and-childcare-services-processing-childrens-data-84208.htm). Gurukul should ask its legal adviser before go-live.

## 9. What happens when something fails

| Failure | What happens | What the In-charge does |
| --- | --- | --- |
| Hostel PC or power off | App works. Messages wait | Switch it on; work continues |
| Internet off | Laundry counts, returns and gate parcels are saved on the device as "not sent yet". Handing parcels over waits | Keep devices signed in until sent |
| Google connection ends | Reading may continue; saving stops with a clear message; offline work stays | Press **Connect Google again** |
| Google limit reached | Saves slow down and wait | Nothing |
| n8n stops mid-message | Task returns after 10 minutes | Check Automation page if it stays red |
| Backup fails | Alert the same day; older copies kept | Press **Back up now** |
| Staff member leaves | Account switched off at once, signed out everywhere, history kept | Switch off the account |
| Record changed or removed by mistake | Change log shows it; restore into a **new** file first, compare, then switch | Restore with the caretaker |
| Hostel PC replaced | Install, copy n8n folder and key, connect | Follow a one-page guide |
| Shared server lost | Data is safe in each branch's Google account; the app is put online again | Wait for the caretaker |

## 10. Roles (proposal)

| Role | Can | Cannot |
| --- | --- | --- |
| Swamiji / Branch Head | See everything in the branch, decide serious cases, appoint the In-charge, approve policy | Not asked for routine work |
| Hostel In-charge | Accounts, students, settings, reports, automation status | Remove the Branch Head; see other branches |
| Warden | Verify laundry and allowed parcel steps, confirm handovers | Create accounts |
| Workers | Only their own job | Settings, reports |
| Technical caretaker | Server health, updates | **No sign-in to any branch's records** in the app |

A branch always keeps at least one active Head or In-charge, so nobody is locked out.

## 11. Decision register

| Proposal | Source | Verified? | Limitation | Decision |
| --- | --- | --- | --- | --- |
| No all-branch administrator | Brief | Code: exists today | Needs new roles and data move | **Accept** |
| Own Google account, Sheets and Drive per branch | Brief | Yes | 15 GB on a free account | **Accept** |
| Own server per branch | Brief | Yes | Card and set-up for each; breaks one-app plan | **Not by default**; keep possible |
| One shared app, separate branch data | Brief, option D | Yes | One outage affects all; trusted caretaker needed | **Recommend** |
| Branch directory | Brief | Yes | Must stay tiny | **Accept** |
| Everything on a hostel PC | Brief, option A | Yes | PC off means laundry and parcels stop | **Reject** |
| n8n on a hostel PC | Brief | Yes | Waits while off; 4 GB memory | **Accept as optional** |
| One n8n for all branches | Discussion | Yes | Free edition cannot separate them; licence risk | **Reject** |
| n8n on Oracle free server | Research | Partly | Can be taken back; capacity | **Backup choice only** |
| n8n edits laundry or parcel records | – | – | Breaks the safety rules | **Reject** |
| Webhooks into the hostel | Brief | Yes | Opens the network | **Replace** with n8n asking for work |
| Workflows follow branch settings | Brief | Design | – | **Accept** |
| Task list in Google Sheets | Brief | Design | Uses some write quota | **Accept**; write only when there is work |
| Automation Centre with real runs | Brief | Yes (API) | Licence wording unclear | **Accept as summaries**; ask n8n |
| n8n editor inside Hostel Loop | Brief | Yes | Licence and safety | **Reject** |
| Ten workflows | Brief | – | More to break | **Start with three** |
| SQLite for n8n | Brief | Yes | Not recommended for multi-user production | **Accept** for one small branch |
| PostgreSQL, Redis, another main database | Brief | Yes | Cost and upkeep | **Reject for now** |
| One Play Store app | Brief | Yes | Needs one address | **Accept** |
| Separate app per branch | Brief | Yes | $25 account plus work and updates each | **Reject** |
| QR to join | Brief | Yes | Not proof of identity | **Accept** |
| Accounts made in advance, no sign-up | Brief | Built | – | **Accept** |
| Email invitations | Brief | Yes | Sensitive Google permission | **Accept** through n8n or phone sharing |
| Temporary PIN | Brief | Built | Has no expiry today | **Accept**, add expiry |
| PIN by email | Brief forbids | – | Unsafe | **Reject** |
| Automatic deletion of n8n runs | Brief | Yes | One age limit for all runs | **Accept** |
| Photos deleted after 90 days | Earlier decision | Built and tested | Problems 1–3 above | **Accept**, fix first |
| Offline work | Earlier decision | Built and tested | Handovers need internet | **Keep** |
| Warden verification | Brief | Missing | Adds a step for every room | **Accept**; details in the survey |
| Backups with tested restore | Brief | Missing | Uses Drive space | **Accept**, high priority |
| "Hundreds of users" claim | Earlier test | Simulated only | – | **Do not claim** until tested for real |

## 12. Questions for the owner

1. Is a shared app with separate branch data acceptable, or must each branch have its own server?
2. Who is the technical caretaker, and can Gurukul provide a card for the Google billing account?
3. Is there a computer that can stay on?
4. What kind of Google account does the branch have?
5. How should serious alerts reach people?
6. Do workers have email?
7. Where must the warden verify laundry, and how?
8. Must the warden verify parcels?
9. What must reach Swamiji?
10. How long should history be kept?
11. How much automation detail should the In-charge see?
12. Who confirms that a new branch is real?
13. How many branches in the first year?

**Work stops here until these are answered.**

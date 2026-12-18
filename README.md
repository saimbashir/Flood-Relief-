# FloodRelief360 — Riverline edition

A local Flask + SQL Server database project with a scroll-driven 3D website, and dedicated Admin, Family, Donor, NGOStaff and Volunteer portals. All 18 entities from the supplied ERD remain, with documented role extensions.

## Open the project

Double-click **START_WINDOWS.bat**. Open **http://127.0.0.1:5058**.
The launcher runs four steps: it builds the Python environment for this PC, finds SQL Server, creates the `FloodRelief360_Classroom` database with any missing tables, views, triggers and procedures and fills it with demo data (existing records are never deleted), then starts the app. Keep the black window open while you use the site.

### If SQL Server does not connect

The app finds SQL Server by itself. It tries `SQL_SERVER` from `.env`, every SQL Server instance installed on the PC, `localhost\SQLEXPRESS`, `localhost`, `(localdb)\MSSQLLocalDB` and `tcp:127.0.0.1,1433`, and it saves the one that works into `.env`. To see exactly what is wrong, run:

```
.venv\Scripts\python.exe check_connection.py
```

| Message | Fix |
|---|---|
| No SQL Server ODBC driver | Install **ODBC Driver 18 for SQL Server (x64)** from Microsoft. |
| Service ... = STOPPED | Win+R → `services.msc` → right-click **SQL Server (SQLEXPRESS)** → Start. |
| No SQL Server service found | Install SQL Server Express. |
| Login failed | Use the Windows account that installed SQL Server, or set `SQL_TRUSTED_CONNECTION=no` with `SQL_USERNAME` and `SQL_PASSWORD`. |
| Other server name | Put the **Server name** shown in SSMS into `.env` as `SQL_SERVER=`. |

In SSMS, the data is in **FloodRelief360_Classroom → Tables**. Right-click a table → *Select Top 1000 Rows* to see records saved from the website.

| Portal | Username | Password |
|---|---|---|
| Administrator | admin | Flood@360Demo |
| Family | family | Flood@360Demo |
| Second family, privacy demonstration | family2 | Flood@360Demo |
| Donor | donor | Flood@360Demo |
| NGO / relief staff | staff | Flood@360Demo |
| Field volunteer | volunteer | Flood@360Demo |

After sign-in, the account's server-side role determines its workspace. Families and donors can create their own accounts. The public website also lists active relief camps. Staff and volunteer accounts are managed by the administrator.

## Included portal functions

- **Admin:** network dashboard, household verification, aid request decisions, donation inspection, stock workflows, volunteer assignments, reports, user/NGO administration and all 18 directories.
- **Families:** private household dashboard, multi-item requests, approval/allocation/delivery timeline, pending request withdrawal, camp contacts and own contact updates.
- **Donors:** supply offers, own acceptance history and traceable donation-to-camp delivery impact.
- **NGOStaff:** review center, accepted quantities, inventory intake, allocation, handovers and field assignment.
- **Volunteers:** only their assigned tasks, household/camp contact information for those tasks, partial/complete handover recording and own delivery history.
- **Everyone:** profile, password changes requiring the current password, camps and project guide.

NGO staff and administrators can register a family in person from **Review center → Register family** when the family has no device. Staff enter the household details and the new record appears as Pending in household verification. The staff member is recorded as its registrar. The family does not need an online account; an administrator can link one later after an identity check.

## Design: the Riverline theme, sunshine and greenery edition

The whole front end was redesigned around the subject of the project: a monsoon flood that drains as relief arrives, set in a sunny, green valley. The 18 entities, every API, every role permission and every SQL file are unchanged.

| Colour | Hex | Used for |
|---|---|---|
| Forest ink | `#0A2719` | Backgrounds and glass panels |
| Leaf green | `#3DB876` | Progress and completed states |
| Sunshine yellow | `#FFC93C` | Actions and reserved stock (river staff gauges, hi-vis vests) |
| River teal | `#7FD6CF` | Water only: the river gauge and the flooded headline |
| Flood red | `#E5533D` | Urgent and rejected states only |
| Mist | `#E6F0EB` | Text |

### Valley tour (latest update)

The flood section is now a scroll-driven tour of the whole valley (1150vh). Scrolling flies the 3D camera to **eleven stops**, in this order: the flooded village, the rescue boat, the river gauge, relief camp A, the mosque shelter, a ferry, relief camp B, the fallen power lines, relief camp C, the supply boat and the collapsed bridge. Then it rises over the draining valley.

- **The camera changes direction at every stop.** Each place is filmed from its own bearing (from the east bank, the west bank, from upstream, from downstream looking back up the valley). Between stops the camera lifts like a crane, pulls back to show the valley and swings round to the next bearing. While you scroll through a stop, the camera slowly circles that place. Scrolling backwards plays the whole flight in reverse.
- **One label at a time.** Each stop has exactly one 3D label. The marker dot pops and sends out rings, the stem grows, the card swings up from the stem on a hinge, its lines slide in one by one and a light sweeps across it. A coloured bar shows how far you are through the stop, and a badge shows the stop number (for example 04/11). Before the camera moves on, the card lifts and folds away and the stem retracts. Then the next label appears. Cards lean slightly with their position on screen, and they move above, below or to the side of their place so they never sit behind a page panel.
- **Fact cards in step.** Each of the eleven fact cards belongs to one stop. It swings in from the right a moment after the label, its lines follow one after another, and it folds up and away before the next stop. The three chapter captions cover stops 1–3, 4–7 and 8–11, and rise and fold the same way.
- **Stop markers.** The progress line at the bottom has one dot per stop. Passed stops turn yellow and the current stop glows.
- Labels, fact cards, captions and the camera all follow the same eased scroll position, so the words always match the picture. With **Pause motion** or the reduced-motion setting, panels switch instantly and the camera still follows the scroll.

### Smooth scrolling and readability

- **Calm, even scrolling:** mouse-wheel scrolling glides with time-based easing, so it feels the same on 60, 120 and 144 Hz screens (the old easing ran over twice as fast on high-refresh monitors). Each wheel notch moves the page a little less, and the page can never run more than about half a screen ahead of what is shown.
- **Longer story:** the rescue section is 1400vh (was 1150vh) and "How relief moves" is 340vh, so every chapter has time to be seen. Overall, the rescue now advances about half as far per wheel notch.
- **Gliding camera:** the 3D camera eases toward each shot and its position is low-pass filtered, so changes between shots flow like a crane move instead of cutting. Mouse parallax is eased too.
- **Captions, banners and labels follow the camera** (the eased progress), so the words always match the picture.
- **Sunshine and greenery:** monsoon daylight at the top, then the sun breaks through and the valley turns bright, ending in warm golden light. Fields, forests and grass use a richer green palette and the rain stops early.
- **Everything readable:** every block of text that sits over the 3D valley has a frosted glass panel behind it; on phones the veil covers the full width.

### Informative banners

- **Rescue banners:** while the rescue plays, eleven small banners slide in one at a time beside the story, each with its source: *Did you know?* facts about the 2022 floods, *Safety tips* from PDMA/NDMA guidance, and *Inside FloodRelief360* notes on how the database protects families (CNIC verification, flagged repeat requests, single-transaction allocation, immutable handovers, 18 tables / 6 triggers / 5 procedures / 3 views). A thin bar on each banner shows how long it will stay.
- **Fact ribbon:** a slow, sunshine-yellow ribbon between the hero and the rescue (pauses on hover and with Pause motion).
- **"When the water rose in 2022":** a section with four figures that count up as they appear (33 million people affected, one-third of the country under water, about 8 million displaced, over $30 billion in damage and losses), linked to the Post-Disaster Needs Assessment and Encyclopaedia Britannica.

Headings use **Bricolage Grotesque**; text uses **Atkinson Hyperlegible Next**, a typeface built for low-vision readers. Both load from Google Fonts when online, with system fonts offline.

### 3D and scroll animation

- **3D rescue valley (public website):** a full-page WebGL scene of a green mountain valley (deodar forests, broadleaf groves, poplars, crop fields, snow peaks, a village mosque, a broken road bridge, leaning power lines) flooded by the monsoon. Muddy floodwater flows with ripples around every flooded house, floating logs, boat wakes, rain and lightning.
- **Rescue in motion (new section, 7 chapters):** scrolling plays a complete rescue. Families wave from their rooftops; rescue boats (shaped hulls with outboard motors and flashing beacons) set out with crews of two or three rescuers in life jackets and helmets; each boat noses in against a house, the bow rescuer reaches up and helps every person step down into a seat one at a time; the boat carries them back to a landing below a relief camp on high, dry ground; the families step ashore and walk up into the camp. The cinematic rescue follows your scroll; every other crew runs continuous, time-driven rescue rounds, so boats keep carrying families to safety even when nobody scrolls. Families come out of their rooftop stairwells, are rescued, walk up to the camp and go into their tents, and the round repeats. Around them: shore teams help people out of the boats, a gauge team reads the river level (the water is at the red danger band) and talks it over by radio, a coordinator calls through a loud-hailer, a relief queue shuffles forward to a volunteer handing out packages, families sit and talk outside their tents, children run, flags fly and lamps glow. A live "Brought to safety" counter keeps rising.
- **Longer journeys and a hot-meal welcome:** the cinematic family lives far out across the flood. After landing they walk up to the camp kitchen (serving table under a shade canopy, steaming pots of daal and rice, a wood-fired stove, a water cooler), receive a plate from the cooks, carry it to a mat and eat together. Every rescued family in the valley follows the same welcome before going to their tent.
- **Film-style scroll (8 chapters, 1400vh):** aerial storm, rooftop close-up, chase camera, a low shot skimming the water as the boat races past, a top-down drone shot, the family's own view from the roof as the boat arrives, an orbit around the boarding, a ride in the boat back to shore, a crane up the hill, the welcome at the kitchen, a camp orbit, then the fly-over as the water drains. People have faces, and elders have white hair and beards.
- **Greenery and atmosphere:** swaying grass tufts and wildflowers, a natural field and forest palette, fuller tree canopies, valley mist over the water in the storm, gentle colour grading and a slow drone-style camera drift.
- **Inertial scrolling:** mouse-wheel scrolling glides smoothly on the public website; keyboard, scrollbar, touch and reduced-motion settings keep native scrolling.
- **Cinematic camera:** an aerial storm opening, a descent to the rooftops, a chase camera behind the boat, low side-tracking shots on the water, an orbit around the boarding, a crane up the hill with the walking families, an orbit of the camp, then a fly-over as the storm clears, the water drains and the valley turns golden. Chapter captions and a live "Brought to safety" counter follow the story.
- **Safety by design:** an automated audit (every 0.05 % of scroll for the cinematic rescue, and every 0.1 s across repeated rounds for every crew) confirms that nobody ever stands below the waterline, every step from roof to boat and boat to shore stays above the water, no boat runs aground, and boats never come within 6 m of each other.
- **River gauge:** a staff gauge on the left reads the water level as you scroll (danger, warning, normal). On phones it becomes a thin bar under the header.
- **Draining headline:** the headline sits half under water and dries out as the page drains.
- **3D relief model:** in the homepage panel and on every role overview. Eighteen crates move from the donation dock to camp stock, reserved crates turn yellow, and then travel to households, whose windows light up. Drag to turn it, or use the rotate and reset buttons. The Receive / Allocate / Deliver tabs drive it (click, arrow keys, Home, End) and advance on their own until you choose one.
- **How relief moves:** a pinned section where the three step cards turn past the viewer in 3D as you scroll. Each card has a "How it works" detail.
- **Workspaces:** the four portal tiles start as a tilted 3D deck and settle flat as they scroll into view.
- **Relief camps:** each card has a tilted 3D site map with a floating pin, the running organization, capacity and a call button.

### Data presentation in the workspaces

- **Metrics as water tanks:** the fill level compares each number with the largest in its set, with a moving wave on top.
- **Status stripes:** each record row carries a teal, yellow or red stripe that matches its status.
- **Tracking pipeline:** Submitted → Approved → Allocated → Delivered drawn as pipes; completed pipes flow.
- **Reports chart:** grouped bars per period with depth faces, a colour-blind-checked palette, a legend, hover values, and the full table underneath. CSV export unchanged.
- **Motion:** pages lift in like a sheet from a table; review, task and tracking cards rise in with a 3D tilt; buttons press down physically; the sign-in dialog swings in.

### Accessibility and performance

- All 3D is drawn with the browser's own WebGL in `static/riverline3d.js`: no downloaded library, image or video, so it works offline. Scenes only draw while visible. The rescue valley lowers its own resolution if a device struggles, uses fewer trees and people on phones, and frames the camera wider on portrait screens.
- **Pause motion** (bottom right on the website, top bar in workspaces) and the operating system's reduced-motion setting stop automatic motion. Dragging, rotating and the step tabs still work, and nothing stays hidden.
- Visible keyboard focus, skip link, labelled controls, and layouts checked from 320 to 1920px with no horizontal scrolling.

Files: `templates/index.html`, `templates/scene.html`, `static/riverline.css` (theme), `static/riverline3d.js` (WebGL scenes), `static/site.js` (scroll story and interactions), `static/app.js` (data and API logic; only its HTML output was restyled). The earlier Mossgrove stylesheets and scripts were removed.

## Requirements 1–8

1. **ERD:** docs/ERD.png; role extensions in docs/Portal_Guide.html.
2. **Tables and data types:** database/01_schema.sql; current docs/Data_Dictionary.html with reasons in Project_Report.html.
3. **Queries, clauses, joins and ordering:** database/06_queries_and_reports.sql.
4. **Views:** database/03_views_indexes.sql.
5. **Indexes:** same file; filtered ownership index in 07_role_portals.sql.
6. **Triggers:** database/04_triggers.sql.
7. **Stored procedures with parameters:** database/05_stored_procedures.sql.
8. **Reports:** daily, weekly, biweekly, monthly, inclusive From/To dates and CSV export.

## Setup on another PC

Requires Python 3.10+, a running SQL Server engine and Microsoft ODBC Driver 17 or 18. Edit SQL_SERVER in .env to match the exact SSMS instance name. Default: localhost\SQLEXPRESS, Windows authentication, database FloodRelief360. Do not copy .venv between PCs; the ZIP excludes it.

```powershell
py -3 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python bootstrap.py
.venv\Scripts\python launch.py
```

bootstrap.py creates .env with a random session secret if absent. Existing accounts and passwords are never reset. A seeded database is not seeded again. Stop the console with Ctrl+C; data remains in SQL Server.

For manual SSMS installation, follow `database/CLASSROOM_GUIDE.txt` and use only the `*_classroom.sql` files. These create the `FloodRelief360_Classroom` database configured in `.env`; never rerun the create or demo seed scripts against an existing database. `bootstrap.py` installs the classroom schema only when that database does not exist, then preserves existing records.

## Demonstration workflow

1. Register a new Family from the public website or use family. A new household begins Pending verification.
2. Submit requested items, quantities and required date. Staff reviews possible duplicates and approves only verified households.
3. Sign in as staff/admin and use Review center to verify households and review quantities.
4. Donor offers supplies. Staff inspects/accepts/verifies them, then receives each verified line once into matching NGO camp stock.
5. Allocate an approved request item from matching camp stock. Reserved quantity is removed atomically.
6. Assign a volunteer from Relief operations. Volunteers can deliver only their assigned outstanding allocations.
7. Record a handover. Partial handovers are supported; cumulative delivered quantity cannot exceed allocation.
8. Inspect family tracking, donor impact and reports. Undelivered allocations can be cancelled to restore stock.

An existing household cannot be claimed online just by entering its CNIC. Admin must verify identity, create a Family account with matching CNIC, and add Family_Users role Household. The ownership index allows one household per account. Original 18 entities are preserved; see the portal guide for new enum values and Families.verification_notes.

## Tests and documentation

```powershell
.venv\Scripts\python -m unittest discover -s tests -p "test_*.py" -v
```

41 database/API tests cover the stock ledger and portal permissions. Optional browser checks: install Playwright and Chromium, start the app, then run `python tests/browser_smoke.py`. See docs/Validation.txt, Test_Results.txt and Browser_Test_Results.txt for actual results. Browser tests remove their temporary records; transactional delivery probes roll back. Identity gaps are expected.

Open START_HERE.html, docs/Portal_Guide.html, docs/Project_Report.html and docs/Data_Dictionary.html. Original proposal, ERD and handwritten requirements are preserved. Portal screenshots are in docs.

## Practical boundaries

Fictional academic demo. NGOStaff coordinates across the network rather than an isolated NGO tenant. No payments, SMS/email, uploaded proof files or GPS routing. max_per_family is a per-request portal limit, not a cross-request or lifetime quota. One inventory batch per donation line; split lines for different camps. Production deployment/load certification is outside this project.

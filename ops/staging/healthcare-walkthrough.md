# Healthcare walk on staging (Modules 09–12)

How to try every healthcare feature yourself on the staging stack: search, hospitals and labs,
doctors and appointments, lab tests with home collection and results, online consultations,
e-prescriptions and health records. **Every role uses its own app.** The automated versions of
these flows run in `backend/test/{provider-directory,doctors,diagnostics,consultations,search}`.

Nothing here costs money: appointments and lab tests are paid at the visit, at the centre or to
the collector, and no payment is taken online. Video calls are not available yet (no media
provider is chosen), so consultations run as chat.

| Role | App | Port | Account |
|---|---|---|---|
| Patient | Customer app (`app/`) | 5173 | your own e-mail (sign up, or the account you already use) |
| Hospital administrator | Facility portal (`web/`) | 5174 | `facility.hospital@staging.pharmalink.test` — Seed Selam General Hospital |
| Lab administrator and collector | Facility portal (`web/`) | 5174 | `facility.lab@staging.pharmalink.test` — Seed Bethel Diagnostic Laboratory |
| Doctor | Doctor portal (`web/`) | 5174 | `doctor.hana@staging.pharmalink.test` — Dr. Hana Tesfaye (Seed) |
| Platform administrator | Operations portal (`web/`) | 5174 | `admin@staging.pharmalink.test` (password and authenticator) |

Open the apps at **http://localhost:5173** (customer app) and **http://localhost:5174** (portals). Use
`localhost`, not `127.0.0.1`: the backend only accepts browser calls from `localhost` pages, so
on `127.0.0.1` the pages load but nothing can be read or saved.

Use a separate browser profile (or a private window) per role, so the sessions don't replace each
other.

## 0. Redeploy staging at `main` and seed

In the staging worktree (`.claude/worktrees/beautiful-moore-19cc3a`), exactly as the
[Phase 1 walk](phase1-walkthrough.md#0-redeploy-staging-at-main) does:

```sh
git fetch origin && git checkout --detach origin/main
node ops/staging/ensure-env-secrets.mjs --check
D="docker compose -f compose.staging.yml --env-file backend/.env.staging --profile tools"
$D up -d --build --pull never
$D build tools
$D run --rm tools npx prisma migrate deploy
$D restart backend
$D run --rm tools npm run prisma:seed
$D run --rm tools npm run staging:seed
```

The staging seed (Work 183) now also creates the hospital, the lab and the doctor:

- **Seed Selam General Hospital** (Arada, Addis Ababa): 24/7 emergency, General medicine and
  Dermatology.
- **Seed Bethel Diagnostic Laboratory** (Bole): five tests — complete blood count (ETB 250), lipid
  profile (ETB 400, fasting), fasting blood glucose (ETB 150, fasting), basic health check
  (ETB 900, fasting) and chest X-ray (ETB 600, centre only). Times at the centre every day
  08:00–12:00 every 30 minutes, and home-collection windows 08:00–10:00, 10:00–12:00, 14:00–16:00
  and 16:00–18:00, for the next 14 days.
- **Dr. Hana Tesfaye (Seed)**, general practice, at the hospital: in person Monday to Saturday
  09:00–12:00 (ETB 500), by video every day 08:00–21:00 (ETB 300), 30-minute times.

Then set the three passwords, one at a time (interactive; typed twice, never shown):

```sh
$D run --rm tools npm run staging:set-password   # choose facility.hospital@…, then again for facility.lab@… and doctor.hana@…
```

Start the apps (each in its own terminal):

```sh
(cd app && npm ci && VITE_API_BASE_URL=http://127.0.0.1:3000 VITE_PAYMENTS_TEST_MODE=true npx vite --port 5173 --strictPort)
(cd web && npm ci && VITE_API_BASE_URL=http://127.0.0.1:3000 npx vite --port 5174 --strictPort)
```

For home collection, your customer account needs a saved address **on the map within 15 km of
Bole** (e.g. Kazanchis or Megenagna). Add one in the customer app's Account page, or at checkout.

## 1. Search (customer app)

1. Open **Search** and type `blod`. The medicines list shows "Showing results for …" and the
   **Also found** panel shows the lab's blood tests (typo tolerance).
2. Type `hana` or `selam`. The doctor and the hospital appear under Also found; **See all** opens
   their pages with the same words.
3. Start typing in the box: suggestions appear; with the box empty, popular searches appear.

## 2. Hospitals and labs

1. **Customer app → Hospitals & labs**: find both facilities, filter by type, open the hospital
   (hours, emergency, departments, its doctors) and the lab (tests with prices and preparation).
2. **Diagnostics** compares the tests across labs by price.
3. **Facility portal as the hospital** (`facility.hospital@…`): edit the profile, a location's
   hours, a department. The change shows in the customer app after a refresh.
4. **Operations portal as Admin**: *Healthcare providers* lists both, with licence and administrator.

## 3. Doctors and appointments

1. **Customer app → Doctors**: find Dr. Hana Tesfaye, open her page, pick an in-person time
   (Monday–Saturday) and book it with a reason. **My appointments** shows it; **Move** it to
   another time, then **Cancel** another one.
2. **Doctor portal** (`doctor.hana@…`): **Appointments** shows the booking with your reason;
   **Schedule** and **Availability** show and change her times (add a block, see the times go).
3. **Facility portal as the hospital**: **Doctors** lists her; **Appointments** shows your booking.

## 4. A video consultation and an e-prescription

1. **Customer app**: book a **video** time with Dr. Hana that starts in about 30–45 minutes (the
   earliest you can book is 30 minutes ahead). In **My appointments**, open **Open consultation**.
   The room opens 15 minutes before the start.
2. Once open, write to the doctor and attach a photo.
3. **Doctor portal → Consultations**: open the appointment, read the message and open the photo,
   then **Start consultation**. The customer is told (in-app notification).
4. Chat back and forth (messages arrive within a few seconds). Save **Notes** (diagnosis, private
   clinical notes, advice), then **Issue e-prescription**: search a medicine (e.g. `azithro`),
   quantity, refills, how to take it.
5. **End consultation**. In the customer app the room now shows the doctor's diagnosis and advice
   (not the private notes) and the e-prescription; **Order these medicines** leads to the shop,
   where the prescribed medicine passes the prescription check at checkout without an upload.

## 5. Lab tests, home collection and results

1. **Customer app**: open the lab, **Book tests**, choose *Complete blood count* and *Lipid
   profile* at the centre, confirm the preparation, pick a time. Book a second visit as **Home
   collection** with your saved address (try the chest X-ray: it is centre-only).
2. **Facility portal as the lab** (`facility.lab@…`):
   - **Lab times**: see both kinds; add times; block one.
   - **Lab bookings**: open the centre booking, **Check in** (from an hour before its time; to try
     it at once, book the earliest time), **Sample collected**, **Processing**. Open **Enter
     result** for each test: values (e.g. LDL 160 mg/dL, flag *high*) and/or a PDF.
   - **Home visits**: the home booking with your address and map link. **Assign me as collector**,
     **Collector on the way** (from two hours before the window), **Sample collected at home**,
     **Sample at the lab**, then enter its results in Lab bookings.
3. **Customer app → My lab tests**: the home visit's progress, then **View results**: values with
   unit, range and flag, and **Open the lab report** for the PDF. Correct a result in the portal
   (**Correct result**): the customer sees the new version marked *Corrected*.

## 6. Health records and sharing

1. **Customer app → My health records**: the timeline has your appointments, the consultation's
   summary, the e-prescription and the lab results. **Add a document** (a PDF), open it, remove it.
2. **Sharing**: find *Hana*, share *Consultations* and *Lab results* for 7 days.
3. **Doctor portal → Shared records**: your name is listed; **View records** shows only those two
   kinds. Back in the app, **Who looked at your records** lists her look. **Stop sharing**: the
   doctor can no longer open them.
4. **Your data**: ask for a copy; the request shows as *received*.

## What to report

For each step: it worked, or what you saw instead (the page, the message, the time). The Amharic
text was reviewed by the owner on 2026-11-29.

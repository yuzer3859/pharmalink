# PharmaLink demo guide

A walk through the whole product on the staging stack, for showing PharmaLink to someone. Every
role uses its own app. Nothing costs money: medicine is paid cash on delivery or through the test
payment gateway, and appointments and lab tests are paid at the visit, at the centre or to the
collector. National ID (Fayda) checks and real payment providers are not connected.

## 1. Start it

One command starts the backend and the three apps, each in its own window, and opens them:

```powershell
powershell -ExecutionPolicy Bypass -File ops\staging\demo.ps1
```

Run it from the staging folder (`.claude\worktrees\beautiful-moore-19cc3a`). Docker Desktop must be
running. Close an app's window to stop it.

| App | Address | Sign in as |
|---|---|---|
| Customer app | http://localhost:5173 | `demo.customer@staging.pharmalink.test` |
| Portals | http://localhost:5174 | see the table below |
| Driver app | http://localhost:5175 | `driver.walk@staging.pharmalink.test` |

| Portal (at 5174) | Account | Who it is |
|---|---|---|
| Pharmacy | `owner.bole@staging.pharmalink.test` | Seed Bole Pharmacy, its owner and pharmacist |
| Facility | `facility.hospital@staging.pharmalink.test` | Seed Selam General Hospital |
| Facility | `facility.lab@staging.pharmalink.test` | Seed Bethel Diagnostic Laboratory |
| Doctor | `doctor.hana@staging.pharmalink.test` | Dr. Hana Tesfaye (Seed), general practice |
| Admin | `admin@staging.pharmalink.test` | Platform administrator (password and authenticator app) |
| Finance | `finance@staging.pharmalink.test` | Finance officer |

**Before the first demo, set the passwords** you will use (typed by you, never shown), once each:

```powershell
docker compose -f compose.staging.yml --env-file backend/.env.staging --profile tools run --rm tools npm run staging:set-password
```

Use a separate browser window (or a private window) per account, so the sign-ins don't replace
each other. All times are Addis Ababa time.

## 2. The pharmacy marketplace

1. **Customer app**: search `paracetamol` (try `paracetmol`: spelling is forgiven), open it, see
   which pharmacies have it and the price. Add it and a vitamin to the cart, **Checkout**, choose
   your saved Kazanchis address and **Cash on delivery**, place the order.
2. **Pharmacy portal** (owner.bole): **Orders** shows the new order. Open it: **Accept**,
   **Start preparing**, **Ready for pickup**.
3. **Driver app** (driver.walk): be online; the delivery is offered (30 seconds to accept; it comes
   back if missed, and the pharmacy can press **Notify drivers**). Accept, pick up, deliver with a
   photo, record the cash.
4. **Customer app**: **My orders** follows each step; the order ends delivered.
5. **Finance portal**: the cash collected appears for reconciliation and settlement.

**A prescription medicine:** on **Prescriptions**, upload a prescription photo and tap **Upload and
send to pharmacies**, confirm the address and send. In the pharmacy portal, **Prescription
requests** shows it: the pharmacist reads it and replies with the medicines and price; the customer
confirms, and it becomes an order.

## 3. Hospitals, labs and doctors

1. **Customer app → Hospitals & labs**: Seed Selam General Hospital (24/7 emergency, departments,
   its doctors) and Seed Bethel Diagnostic Laboratory (tests with prices and how to prepare).
   **Search** `hana` or `blood` shows doctors, hospitals and tests together.
2. **Doctors**: Dr. Hana Tesfaye, with her photo. Book an **in-person** time (Monday–Saturday
   morning) with a reason; **My appointments** shows it, and you can move or cancel it.
3. **Doctor portal** (doctor.hana): **Appointments** shows the booking; **Profile** changes her
   photo; **Availability** changes her hours.

## 4. A video consultation and an e-prescription

1. **Customer app**: book a **video** time with Dr. Hana that starts in about 30–45 minutes (the
   earliest allowed). In **My appointments**, **Open consultation**. The room opens 15 minutes
   before the start.
2. Write to the doctor and attach a photo. **Join video call** opens the call in a new tab.
3. **Doctor portal → Consultations**: open it, read the message, **Start consultation**, **Join
   video call**. (The public video server asks the first person in a call to sign in with Google,
   GitHub or Facebook; do it once on the doctor's side.)
4. The doctor saves **Notes** (diagnosis and advice for the patient; private notes stay with the
   doctor) and **Issues an e-prescription** (search `azithro`, quantity, how to take it).
5. **End consultation**. The customer sees the diagnosis, the advice and the prescription;
   **Order these medicines** passes the prescription check at checkout without an upload.

## 5. Lab tests, home collection and results

1. **Customer app**: open the lab, **Book tests**: *Complete blood count* and *Lipid profile*, as
   **Home collection** at your Kazanchis address (the chest X-ray is centre-only). Confirm the
   preparation and pick a window.
2. **Facility portal** (facility.lab): **Home visits** shows the visit with the address and a map
   link: **Assign me as collector**, **Collector on the way**, **Sample collected at home**,
   **Sample at the lab**. Then **Lab bookings** → **Enter result**: values (e.g. LDL 160 mg/dL,
   *high*) and a PDF.
3. **Customer app → My lab tests → View results**: values with ranges and flags, and the lab report.

## 6. Health records and sharing

1. **Customer app → My health records**: one timeline of appointments, the consultation summary,
   the e-prescription and the lab results; add a document of your own.
2. **Sharing**: share *Consultations* and *Lab results* with Dr. Hana for 7 days.
3. **Doctor portal → Shared records**: the doctor sees only those two kinds. Back in the app,
   **Who looked at your records** lists it; **Stop sharing** ends it at once.

## 7. Running the platform

- **Admin portal** (admin): pharmacies and their licences, healthcare providers, doctors,
  verifications, catalogue approvals, disputes, audit log, analytics.
- **Finance portal** (finance, and finance.checker for approvals): payments, refunds, settlements,
  cash on delivery, payouts with a second approver.
- **Sign-in page** of the portals: choose the workspace, then sign in.

## Not connected in this demo

- **Fayda** national ID: a stand-in approves well-formed numbers.
- **Payments**: a test gateway; no real money moves.
- **Video**: the public Jitsi Meet server, for the demo only; production needs its own server.
- **E-mail and SMS**: in-app notifications work; e-mail goes only to the owner's test inbox, and
  SMS is off.

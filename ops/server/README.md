# Running PharmaLink on a test server

Work 194. This guide puts the whole system on one Linux server so people can test it from their own phones and computers over HTTPS:

| Address | What |
|---|---|
| `https://HOST` | Customer app (`http://HOST` redirects here) |
| `https://HOST:8443` | Operations console (pharmacy, facility, doctor, admin, finance) |
| `https://HOST:8444` | Driver app |
| `https://HOST:9443` | Stored files (signed links; nobody opens this by hand) |

`HOST` is the server's domain name (best) or its public IP address.

> [!IMPORTANT]
> **This is a test server, not production.** It runs the staging stack (`compose.staging.yml`) with `NODE_ENV=development`, the mock Fayda provider, the **test payment gateway** (no real money), synthetic seed data and sign-in accounts on `staging.pharmalink.test`. PostgreSQL has no backups, Redis no password. Don't put real patients, real payments or real medical records on it.

## What the server needs

- A Linux server (Ubuntu 22.04/24.04 or similar, x86-64) with at least 2 CPUs, 4 GB of RAM and 20 GB of disk.
- Docker Engine with Compose v2.24 or later (`docker compose version`), and Git.
- Open ports 80, 443, 8443, 8444 and 9443 in the server's firewall or security group.
- **For a real certificate:** a domain name (for example `test.yourcompany.com`) with a DNS A record pointing at the server. Without a domain, use the IP address. Browsers then show a certificate warning once for each of the four addresses; accept it, and everything works.

## 1. Get the code

```bash
git clone https://github.com/yuzer3859/pharmalink.git
cd pharmalink
```

## 2. Bring the MinIO image with you

MinIO (where uploaded documents and photos live) no longer publishes images that can be downloaded, so the server can't pull it. Copy the one already on the computer that runs staging today.

On that computer (PowerShell or Git Bash, in the repository folder):

```bash
docker save quay.io/minio/minio:RELEASE.2024-05-10T01-41-38Z -o minio-image.tar
scp minio-image.tar user@HOST:~/
```

On the server:

```bash
docker load -i ~/minio-image.tar
```

## 3. Create the settings file

The settings live in `backend/.env.staging`. Git never stores this file. The commands generate every secret and never print one.

```bash
node ops/staging/rehearse-clean-install.mjs --init-env   # needs Node.js 22; creates backend/.env.staging
node ops/staging/ensure-env-secrets.mjs                  # adds the MFA and file-storage keys
```

No Node.js on the server? Create the file on your computer with the same two commands and copy it over with `scp` (it holds secrets: never e-mail it or commit it).

Then open `backend/.env.staging` in an editor and add these lines at the end:

```dotenv
# Work 194: the test server's address and certificate.
PUBLIC_HOST=test.yourcompany.com      # or the server's IP address, e.g. 203.0.113.10
CADDY_TLS=you@yourcompany.com         # with a domain: your e-mail, for a free Let's Encrypt certificate
# CADDY_TLS=internal                  # with an IP address: the server's own certificate
```

**E-mail (optional).** Sign-up codes and password resets go out by e-mail through Resend. Add `RESEND_API_KEY` and `RESEND_FROM_EMAIL` in the same editor; a sender on a domain verified in your Resend account. Without them, the staff accounts below still work, because their passwords are set on the server.

**Continue with Google (optional).** The customer app's sign-in and sign-up pages show a "Continue with Google" button once `GOOGLE_CLIENT_ID` is set. Google only allows it on a **domain name** (not a bare IP address) over https:

1. In [Google Cloud Console](https://console.cloud.google.com/) pick or create a project, then open **APIs & Services → OAuth consent screen**: user type **External**, app name "PharmaLink", your support e-mail. While it is in **Testing**, add the Google accounts that will try it under **Test users**.
2. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type **Web application**. Under **Authorized JavaScript origins** add `https://HOST` (and `http://localhost:5173` to try it on your own computer). No redirect URI is needed.
3. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`) into `backend/.env.staging`:

   ```dotenv
   GOOGLE_CLIENT_ID=1234567890-abc123.apps.googleusercontent.com
   ```

   The client ID is not a secret; there is no client secret to copy. Restart the backend (`$D up -d backend`) after changing it.

A first Google sign-in creates a customer account with that Gmail address, already verified and without a password ("Forgot your password?" sets one). If a customer account with the same address exists, the two are joined.

Check the file (it shows no values):

```bash
node ops/staging/ensure-env-secrets.mjs --check
```

## 4. Start everything

Every command uses both compose files. Set this once per terminal:

```bash
D="docker compose -f compose.staging.yml -f compose.server.yml --env-file backend/.env.staging"
```

The first build takes 5–10 minutes.

```bash
$D --profile tools build
$D up -d postgres redis minio
$D --profile tools run --rm tools npx prisma migrate deploy    # creates the database tables
$D --profile tools run --rm tools npm run prisma:seed          # roles and permissions
$D up -d --pull never backend gateway
$D --profile tools run --rm tools npm run staging:seed         # the demo data and sign-in accounts
```

Check it:

```bash
$D ps                                   # backend "healthy", gateway "running"
curl -k https://HOST/api/health/ready   # {"success":true,"data":{"status":"ok",...
```

## 5. Set the sign-in passwords

The seeded accounts have no password until you set one. Run it once per account; it asks for the e-mail and the new password and shows neither:

```bash
$D --profile tools run --rm tools npm run staging:set-password
```

The accounts are listed at the end of the `staging:seed` output and in [`../staging/demo-guide.md`](../staging/demo-guide.md). The main ones:

| Account | Use it in |
|---|---|
| `demo.customer@staging.pharmalink.test` | Customer app |
| `admin@staging.pharmalink.test` | Console → Admin Dashboard (asks to set up an authenticator app at first sign-in) |
| `finance@staging.pharmalink.test` | Console → Finance Portal |
| `facility.hospital@…`, `facility.lab@…` | Console → Facility Portal |
| `doctor.hana@staging.pharmalink.test` | Console → Doctor Portal |
| `owner.bole@staging.pharmalink.test` | Console → Pharmacy Portal |
| `driver.walk@staging.pharmalink.test` | Driver app |

Then follow [`../staging/demo-guide.md`](../staging/demo-guide.md), replacing `http://localhost:5173` with `https://HOST`, `:5174` with `https://HOST:8443` and `:5175` with `https://HOST:8444`.

## Updating to a newer version

```bash
git pull
$D --profile tools build
$D --profile tools run --rm tools npx prisma migrate deploy
$D up -d --build --pull never backend gateway
$D --profile tools run --rm tools npm run staging:seed   # adds anything new; changes nothing that exists
```

## Day to day

| Task | Command |
|---|---|
| See what runs | `$D ps` |
| Backend log | `$D logs -f --tail 100 backend` |
| Gateway log (certificates, requests) | `$D logs -f --tail 100 gateway` |
| Stop everything (data kept) | `$D stop` |
| Start again | `$D up -d backend gateway` |

`$D down -v` **deletes the database, the files and the certificates.** Use it only to start over from nothing.

## When something is wrong

- **The browser can't connect.** Check that ports 80, 443, 8443, 8444 and 9443 are open in the firewall, and that `$D ps` shows the gateway running.
- **Certificate error with a domain.** Let's Encrypt must reach the server on port 80 and 443, and the DNS record must point at the server. `$D logs gateway` says why a certificate failed. While you sort it out, `CADDY_TLS=internal` works.
- **Pictures or documents don't open (IP address).** Open `https://HOST:9443` once and accept the certificate warning; the browser then loads files from it.
- **`required variable PUBLIC_HOST is missing`.** Add `PUBLIC_HOST` to `backend/.env.staging` (step 3).
- **`pull access denied` for MinIO.** Load the image (step 2).
- **No Google button.** `GOOGLE_CLIENT_ID` is empty, or the backend was not restarted. **"The given origin is not allowed"** (in the Google pop-up): add `https://HOST` to the client's Authorized JavaScript origins; it can take a few minutes to apply.
- **The driver app can't find the location.** The page must be on `https://`. On a phone, allow location for the site.

## How it fits together

`compose.server.yml` adds one service, `gateway`: Caddy with the three apps built in (`ops/server/gateway.Dockerfile`, `ops/server/Caddyfile`). It also adjusts the backend for the server: `WEB_ORIGIN` lists the three app addresses, signed file links use `https://HOST:9443`, and `TRUST_PROXY` lets rate limits see each person's address. Each app calls the API under `/api` on its own address; the gateway forwards those calls to the backend on the private Docker network. PostgreSQL, Redis and MinIO are never exposed to the internet. The backend and MinIO stay published on the server's own `127.0.0.1` only, as on staging.

# Terraform — VP Dietetic Center

App infrastructure on Google Cloud, region **europe-west9 (Paris)**, project `vp-dietetic-center`.

```
vp-dietetic-center
├── Artifact Registry  vp-dietetic          (shared, created with the staging state)
├── Cloud SQL          vp-dietetic-db       (shared, db-f1-micro, no internet access)
│   ├── vp_staging
│   └── vp_prod
├── Cloud Run          staging-api, staging-frontend, staging-api-migrate (job)
│                      prod-api,    prod-frontend,    prod-api-migrate    (job)
└── Cloud Storage      <project>-staging-documents, <project>-prod-documents
```

Not managed here (see [`../bootstrap/bootstrap.sh`](../bootstrap/bootstrap.sh)): APIs, service
accounts, the GitHub login link (Workload Identity Federation) and secrets.
Cost guard: [`../budget-cutoff`](../budget-cutoff).

## Who applies what

| Change | Done by |
|---|---|
| Infrastructure (this folder) | **The project owner, from their machine** (`terraform apply`) |
| New app images | GitHub Actions CD (`.github/workflows/cd.yml`) |

The CI/CD deploy account can only push images and update existing Cloud Run services and jobs.
It cannot create databases, buckets or new APIs, change permissions, or read secrets, so a stolen
GitHub token cannot use it to create expensive resources. CI only runs `terraform fmt`/`validate`.

## Custom domain

Cloud Run cannot map a domain in europe-west9 and a load balancer would cost more than the rest
of the project, so Firebase Hosting serves `staging.app.dietetiquecenter.fr` /
`app.dietetiquecenter.fr` (free certificate, edge cache for static files) and forwards every
request to the frontend service. After the first apply of an environment, add the records from
`terraform output dns_records` at the registrar (LWS); the certificate follows within an hour.
Also add the domain to the OAuth client's authorized JavaScript origins (Google sign-in).

## API access

The API's own `run.app` address is public, but it only answers requests carrying the
`<env>-proxy-token` secret, which the frontend's nginx adds to everything it forwards under
`/api`. Direct calls get a 403 (only `/api/v1/health` is open, for the startup probe and CD).

## Sign-in

Google is the only way to sign in (no passwords, and the app sends no e-mail): the API checks the
ID token against the `<env>-google-oauth-client-id` secret (see « OAuth clients » below). The sign-in without Google used for local
development (`DEV_LOGIN=true`) is never set here, and the API refuses to start with it on Cloud
Run. Accounts are created with `apps/api/prisma/create-user.cjs` (see `apps/api/README.md`).

## OAuth clients

Each environment has its own Google OAuth client (sign-in and Google Calendar), in the secrets
`<env>-google-oauth-client-id` and `<env>-google-oauth-client-secret`, and the frontend gets the ID
from the `VITE_GOOGLE_CLIENT_ID` secret of its GitHub environment. The consent screen (branding,
authorised domains, publishing status, scopes) belongs to the project, so both clients share it:

| Env | OAuth client (project `vp-dietetic-center`) | Authorised JavaScript origin |
|---|---|---|
| staging | its own Web client | `https://staging.app.dietetiquecenter.fr` |
| prod | its own Web client | `https://app.dietetiquecenter.fr` |

The popup flow needs no redirect URI. Two clients keep the credentials apart (one can be renewed or
revoked alone); the consent screen stays common. It must be **In production** (in « Testing » only
the listed test users can sign in and Google Calendar access lasts 7 days), unverified: a scope
tried on staging is a scope of prod too. A project of its own for prod's client was considered and
left out: one practitioner, everything else already lives in this project.

Bootstrap creates the secrets; it gives staging the client both environments used to share
(`google-oauth-client-*`, to delete once staging runs on the new ones) and prints the commands to
fill prod's.

## Google Calendar

Appointments can be pushed to each practitioner's Google Calendar, with Google's invitation to the
patient ([docs/AGENDA_GOOGLE.md](../../docs/AGENDA_GOOGLE.md)). Off by default
(`calendar_sync_enabled = false`). To turn it on for an environment:

1. Google Cloud console › Google Auth Platform › Data Access: add the
   `https://www.googleapis.com/auth/calendar.events.owned` scope (events of the calendars she owns,
   her main one included). It replaces `calendar.events` and `calendar.calendarlist.readonly`, which
   can be removed: connections made with them keep working. In
   Audience check that the app is
   **In production** (in « Testing », refresh tokens expire after 7 days). It stays unverified:
   practitioners see Google's « unverified app » screen once, when they connect their calendar.
2. Re-run bootstrap (Calendar API), then give `<env>-google-oauth-client-secret` the client secret of the
   same OAuth client as sign-in (bootstrap prints the command).
3. `terraform apply -var="env=$ENV" -var="calendar_sync_enabled=true"`: the API gets the secret. There is no background job (it kept the API awake around the clock):
   what Google did not take is sent again from the app, by the practitioner.

Never rotate `<env>-token-encryption-key`: the API always reads it (it encrypts the secrets of the
authenticator apps too). The stored secrets and refresh tokens could no longer be read: everyone would
have to set up her app again (an admin resets it) and every practitioner connect her calendar again.

## Database access

Cloud SQL has no authorized networks and requires client certificates, so the only way in is
Google's Cloud SQL connector, which checks IAM (`roles/cloudsql.client`). Cloud Run mounts it at
`/cloudsql`; `DATABASE_URL` uses `?host=/cloudsql/<connection name>`.
For a local admin session use the [Cloud SQL Auth Proxy](https://cloud.google.com/sql/docs/postgres/sql-proxy).

## Apply

Prerequisites: Terraform >= 1.17, `gcloud auth login` and `gcloud auth application-default login`
as the project owner, bootstrap already run for the environment.

The API always reads `<env>-token-encryption-key` (it encrypts the secrets of the authenticator
apps). Check it has a version before applying, or the new revision cannot start; if the list is
empty, re-run bootstrap, which creates it:

```sh
gcloud secrets versions list "$ENV-token-encryption-key" --project vp-dietetic-center --filter="state=ENABLED"
```

```sh
cd infra/terraform
ENV=staging   # or prod (staging first: it creates the shared registry and database instance)

terraform init -reconfigure -backend-config="prefix=infra/$ENV"

# The DB password comes from Secret Manager, never typed or stored in a file
export TF_VAR_db_password="$(gcloud secrets versions access latest --secret "$ENV-db-password" --project vp-dietetic-center | tr -d '\r\n')"

terraform plan  -var="env=$ENV"
terraform apply -var="env=$ENV"
unset TF_VAR_db_password
```

The first apply creates the Cloud Run services with a public placeholder image; the first CD run
replaces it. Terraform ignores the image afterwards.

The state (in `gs://vp-dietetic-tfstate`) contains the DB password: only the project owner can read it.

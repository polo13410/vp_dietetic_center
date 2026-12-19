# Upgrade plan: major bumps left out of PR #107

Written 2026-12-19, from `staging` @ 1371947. Nothing has been changed yet. Versions are the `npm view` latest as of today.
Prod is live (health data, FR + CH), so every runtime bump goes to staging first and gets a manual check there before prod.

Checked the same day against the code and the npm registry: the versions, peer ranges and code facts below hold. Corrections are marked **(checked)**. The upstream breaking changes come from the release notes and are re-read in each PR.

## TL;DR: order

**Status 2026-12-20:** rows 1–13 are done and in prod (#110–#131, prod release #119). Row 12 is applied to both states. Row 13: Cloud SQL upgraded to Postgres 18.7 on 2026-12-19, 22:23–23:06 UTC (43 min), after an on-demand backup `before-pg18` (id 1797718872912); `ANALYZE` run on both databases, both apps checked, both Terraform plans show no changes (#128). Only 14 is left, blocked upstream.

| # | PR (branch) | What | Effort | Risk | Needs |
|---|---|---|---|---|---|
| 1 | **done #112** `chore/deps-git-hooks` | commitlint 21, lint-staged 17 | 15 min | very low (dev only) | none |
| 2 | **done #110** `chore/deps-api-small` | helmet 9, class-validator 0.15, pino 10 + pino-http 11 + nestjs-pino 5 | 30 min | low | none |
| 3 | **done #113** `chore/deps-frontend-small` | lucide-react 1, @hookform/resolvers 7, react-router 8, recharts 3 (+ `react-is`) | 1–2 h | low | none |
| 4 | **done #115** `chore/deps-test-stack` | Vitest 5 + @vitest/coverage-v8 5, jsdom 31 | 1–2 h | low (tests only) | none |
| 5 | **done #117** `chore/deps-vite8` | Vite 8, @vitejs/plugin-react 6 | 1–2 h | medium (prod bundle) | 4 helps (Vitest 5 accepts Vite 8) |
| 6 | **done #116** `chore/deps-eslint10` | ESLint 10, eslint-plugin-import → eslint-plugin-import-x, delete dead eslintrc files | 1 h | low (lint only) | none |
| 7 | **done #111** `chore/deps-google-clients` | google-auth-library 11, @google-cloud/storage 9 | 2–3 h incl. staging check | **medium-high**: sign-in, KMS field encryption, Calendar, documents | none |
| 8 | **done #122** `chore/ts6` | TypeScript 6.0 + tsconfig cleanup | 2–3 h | medium (build only) | none; **required by 9** |
| 9 | **done #124** `chore/nest12` | NestJS 12 + every `@nestjs/*` | 2–4 h | medium | 8 |
| 10 | **done #125** `chore/prisma7` | Prisma 7 + `@prisma/adapter-pg` + `prisma.config.ts` | 1 day + staging soak | **high**: every query, the migrate job, field encryption | ideally after 9 (one runtime major at a time) |
| 11 | **done #126** `chore/node26` | Node 24 → 26 (CI, Dockerfiles, @types/node) | 1 h | low-medium | after 2–10 (every new major accepts Node 26) |
| 12 | **done #123** `chore/terraform-upgrade` | Terraform 1.7.5 → 1.17 in CI, google/google-beta `~> 5.0` → `~> 8.0` | 2–4 h, applied by hand | medium (infra drift) | none; **required by 13** |
| 13 | **done #121, #128** `chore/postgres-18` | Cloud SQL POSTGRES_15 → 17/18, plus CI and docker-compose images | half a day + a maintenance window | **high**: one instance holds both staging and prod | 12; before Nov 2027 |
| 14 | `chore/ts7` | TypeScript 7 | ? | — | **blocked** upstream (see below) |

You can run 1–7 in any order or in parallel. They touch disjoint `package.json` lines, but they share `pnpm-lock.yaml`, so merge them one at a time and rebase. 8 → 9 is a hard chain. Run 10, 12 and 13 alone, each with its own staging soak.

---

## 1. commitlint 19 → 21, lint-staged 15 → 17 (root devDeps)

- **commitlint 20/21**: Node ≥ 22.12 is required. The CLI output format changed (the input is shown on a new line, and `--legacy-output` exists). Our config is `extends: config-conventional` plus one `body-max-line-length` rule in `package.json`, so nothing changes. Bump `@commitlint/cli` and `@commitlint/config-conventional` together.
- **lint-staged 16/17**: Node ≥ 22.22.1 and git ≥ 2.32 are required. `yaml` is now optional, but our config is JSON in `package.json`, so this doesn't affect us. It now runs `git update-index --again` instead of `git add`. Check that one commit through husky still restages files fixed by `eslint --fix`.
- Local machine: Node 26.13, git 2.56. Both are fine.

## 2. helmet 9, class-validator 0.15, pino stack (api)

- **helmet 8 → 9** (2026-12-08): Node ≥ 22. CSP directive values must be a string, an array or a Set. Our directives in [main.ts](../apps/api/src/main.ts) are all arrays, so nothing breaks. The other changes (the `max-age` cap on HSTS, the `Referrer-Policy` empty string) don't affect us because we use the defaults. No code change.
- **class-validator 0.14 → 0.15.1**: the only breaking change is the new options argument of `@IsIBAN`, which we don't use (the grep finds only `IsString/IsOptional/Length/IsEnum/Matches/…`, `registerDecorator` and `ValidateBy`). `@nestjs/swagger` peers `class-validator: *`. No code change.
- **pino 9 → 10**: the only breaking change is dropping Node 18. **pino-http 10 → 11** is a compatibility bump for pino 10. **nestjs-pino 4 → 5** peers `pino ^10`, `pino-http ^11` and `@nestjs/* ^11.0.8 || ^12.0.2`, with Node ≥ 22.12. It supports Nest 11 *and* 12, so it can land before step 9. Bump the three together. Usage is only `LoggerModule.forRoot({ pinoHttp: { transport, autoLogging.ignore, serializers } })` in `app.module.ts` and `Logger` in `main.ts`. The API is unchanged.
- Check: `npm test` and `npm run typecheck`, then confirm in staging that request logs still show method, path and status only, with no headers (that's the `requestLog`/`responseLog` serializers). This is a privacy requirement.

## 3. Frontend libraries

- **lucide-react 0.479 → 1.x** (96 files, about 100 icons): brand icons were removed (we use none), the UMD build was removed (we don't use it), and **`aria-hidden` is now on by default**. The guide doesn't mention removing the deprecated aliases (`AlertCircle`, `Loader2`, `CheckCircle2`, `MoreHorizontal`, `BarChart3`…). `pnpm typecheck` will say so if any are gone. Check that icon-only buttons have an `aria-label`. That was already needed, but the icon no longer fills the gap by accident.
- **@hookform/resolvers 5 → 7**: the only breaking change in 7 is the typebox resolver. We use `zodResolver` in 4 dialogs (zod ^4.6, which is in its peer range). No code change.
- **react-router 7 → 8** (declarative mode: `BrowserRouter`, `Routes`, `Route`, `Link`, `useNavigate`, `useSearchParams`… plus `MemoryRouter` in 15 tests): the package is ESM-only, needs Node ≥ 22.22 and React ≥ 19.2.7 (we have ^19.3.1), and `react-router-dom` is gone. We already import from `react-router` everywhere. The other breaking items (middleware, `.data` URLs, the Cloudflare proxy) are framework-mode only. Expect no code change. The `vendor` manualChunk in `vite.config.ts` names `react-router`, so check it still resolves.
- **recharts 2 → 3** (only `CorpulenceChart.tsx` and `MetricsChart.tsx`: `LineChart`, `Line`, `XAxis`, `YAxis`, `CartesianGrid`, `Tooltip formatter`, `ResponsiveContainer`): the internal state was rewritten, and `CategoricalChartState`/`activeIndex` were removed (we use neither). The Tooltip `formatter` types are stricter (`value` may be `undefined`). Our `Number(value)` copes, but typecheck will tell. `accessibilityLayer` is on by default. **Add `react-is` (^19) as a dependency**: it is a peer in v3. Visual check of both charts in staging (axes, tooltip, line colors).

## 4. Vitest 4 → 5, jsdom 26 → 31

- **Vitest 5**: Node ^22.12 || ^24 || ≥26, Vite ≥ 6.4 (we have 6.4.6, and 5 also accepts 7 and 8, so this can land before or after step 5).
  - **`clearMocks` now defaults to `true`.** Our tests share module-level mocks (`src/test/setup.ts` mocks Prisma). A test that counts calls made in a previous test or a `beforeAll` will now see 0. Run both suites. If a few fail, fix the test rather than setting `clearMocks: false`.
  - It no longer looks for config files in parent directories. Each app has its own `vitest.config.ts`, so this doesn't affect us.
  - Reporter, blob and attachment output now defaults to `.vitest/`. The coverage output stays `coverage/`, so the CI `upload-artifact` paths (`apps/*/coverage`) are unchanged. Add `.vitest/` to `.gitignore`.
  - `toThrow('')` now matches any error. The grep finds no usage.
  - Coverage thresholds (the ratchet in both configs) may move a little. Don't lower them. If the counts change, note why.
- **jsdom 31**: a new CSS engine (computed styles differ), parsing can pause at blocking scripts (not relevant for testing-library renders), and canvas moved to `@napi-rs/canvas` (we don't install either). Node ^22.22.2 || ^24.15 || ≥26. Risk: snapshot or `toHaveStyle` assertions. Run the frontend suite.
- `@vitest/coverage-v8` must be exactly the same version as `vitest`.

## 5. Vite 6 → 8, @vitejs/plugin-react 5 → 6

- Vite 8 is Rolldown-based and ESM-only, and needs Node ^20.19 || ≥22.12. plugin-react 6 peers `vite ^8` only (React Refresh goes through Oxc, and Babel is optional), so **bump both together**. `@tailwindcss/vite` already accepts Vite 8.
- **This breaks our config**: `build.rollupOptions.output.manualChunks` in [vite.config.ts](../apps/frontend/vite.config.ts) uses the **object form, which Vite 8 no longer supports** (the function form is deprecated). Rewrite the 4 groups (vendor, query, ui, charts) with Rolldown's chunk-groups option, or just delete them and let Rolldown split. **(done in #117)** The option is `build.rolldownOptions.output.codeSplitting.groups` (`advancedChunks` is deprecated too); the groups were deleted, which cut the first load from 198 to 186 kB gzip. Measure `dist/` before and after. The nginx cache rules depend on hashed filenames, not chunk names.
- `server.proxy` and `resolve.alias` are unchanged. Also check `vite preview`, the Playwright e2e run (it uses the dev server or the build), and the production Dockerfile build.
- Vite 7 is skipped. Its breaking changes (Node 20.19, the default `build.target` raised to baseline-widely-available) are included in 8.

## 6. ESLint 9 → 10

- ESLint 10 removes eslintrc entirely, needs Node ^20.19 || ^22.13 || ≥24, and finds the config from each linted file's directory. Our root `eslint.config.cjs` is flat config and the app `lint` scripts run inside `apps/*`, so check that `pnpm lint` from each app still finds the root config (it now searches upward from the file, which works).
- `@typescript-eslint/*` 8.76 already peers `eslint ^10`.
- **eslint-plugin-import 2.32 does not support ESLint 10** (its peer range stops at ^9, and there is no release). Switch to **`eslint-plugin-import-x`** (4.20, peers eslint ^10). Rename the rule `import/order` → `import-x/order` in the two blocks of `eslint.config.cjs`, and rename any `eslint-disable import/...` comments (grep first). Its alphabetize/groups behavior is meant to match, but `pnpm lint` may still reorder a few imports.
- **Delete dead code**: `packages/config/eslint/{base,react,nest}.js` are eslintrc-format configs that nothing imports (they are only listed in `packages/config/package.json` exports, and the react one names plugins that aren't even installed). Remove them along with the exports entries, and drop `eslint`/`eslint-plugin-import` from `packages/config` devDeps if nothing else needs them.

## 7. google-auth-library 10 → 11, @google-cloud/storage 8 → 9

Bump both in one PR. Storage 9 moved its transport to gaxios, and keeping the two in step avoids two gaxios copies.

- **google-auth-library 11**: Node ≥ 22. 11.0 kept gaxios 7, and **11.3+ moved to gaxios 8** and gcp-metadata 9. I found no detailed changelog (the repo moved into the `google-cloud-node` monorepo and the old one is archived), so treat the error shape as unverified. Usage that matters:
  - `OAuth2Client.verifyIdToken` for sign-in (`auth.service.ts`) and for the Calendar and Mail connect flows, plus `getToken`, `setCredentials` and `client.request(...)` for the Calendar REST calls (`calendar-sync.service.ts`) and Gmail.
  - `GoogleAuth({ scopes: cloudkms })` + `client.request` in [data-keys.ts](../apps/api/src/common/crypto/data-keys.ts): **KMS unwrap of the field-encryption keys**. If this breaks, no clinical text can be decrypted.
  - Error handling relies on gaxios' shape: `statusOf()` reads `error.response.status`, and `isRevoked()` reads `error.response.data.error === 'invalid_grant'` (`calendar-sync.service.ts:30-39`). Check that this still holds with gaxios 8.
  - **(checked)** Two more helpers read the same shape: `isRevoked()` in `invoices/invoice-mail.ts:63` (also treats a 401 as revoked) and `statusOf()` in `patients/patient-purge.service.ts:25` (reads `error.code` from Storage). The existing specs build these errors by hand (`googleError()` in `calendar-sync.service.spec.ts:29`), so they will **not** notice a shape change. Add one test per helper that throws a real `GaxiosError` built from the installed `gaxios`.
- **@google-cloud/storage 9**: Node ≥ 22. Response headers are now Web `Headers` (`.get()`), `ApiError` is no longer exported (it became `GaxiosError`), and low-level request options moved from `uri/qs/json` to `url/params/data`. Our usage in [storage.service.ts](../apps/api/src/modules/documents/storage.service.ts) is `file.download()`, `file.save(..., { resumable: false })` and `file.delete({ ignoreNotFound: true })`. It reads no headers and doesn't use `ApiError`, so expect no code change, but check the spec mocks.
- **Staging check (required, with test data only)**: Google sign-in, Calendar connect + sync of an appointment (create, move, cancel) with a revoked-token case if possible, Gmail send if it's in use, document upload, download and delete, and opening a patient file (KMS decrypt). Calendar sync is ON in prod, so this path must not regress.

## 8. TypeScript 5.9 → 6.0

TS 6.0 is the last JS-based compiler, and the bridge to 7: it deprecates what 7 removes. You need it anyway, because **`@nestjs/schematics` 12 requires TS 6** and `@nestjs/swagger` 12 peers `typescript ^5.5 || ^6`. typescript-eslint 8.76 peers `typescript <6.1`, so 6.0.x is fine.

Things in this repo that 6.0 flags, or whose defaults changed:
- **`baseUrl`** is deprecated, and we use it in `apps/api/tsconfig.json` and `apps/frontend/tsconfig.json`. Delete it and write `paths` relative to the tsconfig (`"@vp/types": ["../../packages/types/src/index.ts"]`, `"@/*": ["./src/*"]`). The Vite and Vitest aliases are separate and unchanged.
- **`moduleResolution: "Node"` (node10)** is deprecated, and we use it in `packages/config/tsconfig/nest.json`. Replace it with `"module": "nodenext", "moduleResolution": "nodenext"`. The api package has no `"type": "module"`, so its `.ts` files stay CommonJS, extensionless relative imports stay legal, and the emitted code is still `require`. It also understands `exports` maps and `require(esm)` (Node 24), which steps 9 and 10 need, because Nest 12 and Prisma 7 ship ESM. Check `nest build` output still runs (`node dist/main`).
- **`types` now defaults to `[]`**: `@types/*` are no longer pulled in automatically. Add `"types": ["node"]` to `nest.json` (`process`, `Buffer`). **(checked)** The frontend needs nothing more: `src/vite-env.d.ts` already references `vite/client`, and every test file imports from `'vitest'` explicitly, so `vitest/globals` is not needed. `base.json` is already `NodeNext`; only `nest.json` overrides it with `CommonJS`/`Node`.
- `rootDir` now defaults to the tsconfig folder. The api and types packages set it explicitly, which is fine.
- `target` ES2021/ES2020 and `esModuleInterop: true` are still allowed.
- Use `"ignoreDeprecations": "6.0"` only as a temporary escape. The point is to arrive at 7 clean.
- Bump `typescript` in all 4 packages (config, types, api, frontend) to the same `~6.0.3`.

## 9. NestJS 11 → 12

Latest: core/common/platform-express 12.7, cli 12.0, config 12.1, jwt 12.0, passport 12.0, swagger 12.1. `@nestjs/throttler` 6.8 already accepts 12 and stays as it is.

- The core packages are now ESM, but **CommonJS apps keep working**, and migrating our own code isn't required. This needs `nodenext` resolution from step 8 (or Node's `require(esm)`, which Node 24 has).
- Node ≥ 20 (cli ≥ 20.11, swagger ^20.19 || ≥22.12).
- **Lifecycle hooks now run in module-hierarchy order** instead of registration or import order. Our hooks: **(checked)** only `PrismaService.onModuleInit/onModuleDestroy`; no other class implements a lifecycle hook. Check nothing relies on Prisma being connected *before* another module's `onModuleInit` (Prisma connects lazily anyway).
- Upgrade `@nestjs/cli` first (`nest upgrade` ships with it), then all `@nestjs/*` in one go. The `nest-cli.json` swagger plugin (`"plugins": ["@nestjs/swagger"]`) is a TS compiler-API transformer, and it is one of the reasons TS 7 is blocked (see 14).
- Other items in the guide (Joi 18, GraphiQL, NATS 3, Jest on old Node) don't apply. We use Vitest, express and class-validator.
- **(found in #110)** The request log's `route` field holds the pino middleware's catch-all pattern (`/api{/*splat}`), never the matched endpoint, because pino reads the request before Nest routes it. Not a privacy issue; fix it here if you want useful routes in the logs.
- Check: unit and DB tests, `nest build`, the Swagger UI in dev (`/api/docs` shows the DTO schemas, which proves the plugin ran), and a staging smoke test.

## 10. Prisma 6.19 → 7.x (7.10.1 today; 8.0 is in RC, so stay on 7 for now)

This is the largest app-side change. It has its own PR and its own staging soak, and it should not be combined with anything else.

**(checked)** The npm `latest` tag of `prisma` already points to **8.0.0-rc.45** (7.10.1 is tagged `prev`). Pin the versions explicitly (`prisma@7.10.1 @prisma/client@7.10.1 @prisma/adapter-pg@7.10.1`); never install `@latest`. `@prisma/adapter-pg` brings `pg` as its own dependency: add `pg` directly only if our code imports it.

Breaking changes that hit us:
- **The Rust engine is gone, and a driver adapter is required.** Add `@prisma/adapter-pg` (and `pg`), then construct with `new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }), log })`. Places to change:
  - `PrismaService` constructor (`src/prisma/prisma.service.ts`), which also wraps with `withFieldEncryption` (`$extends` query hooks are still supported)
  - `src/scripts/encrypt-backfill.ts` (runs in the migrate job), `prisma/seed.ts`, `prisma/create-user.cjs` (uses `require('@prisma/client')`)
  - **15 `*.db.spec.ts` files** that call `new PrismaClient` with a test URL. Add one small helper (for example `src/test/prisma.ts`) instead of 15 copies.
- **`prisma.config.ts` is required.** The `url = env("DATABASE_URL")` line leaves `schema.prisma` and goes into the config, and env vars are **no longer auto-loaded** from `.env` (load them in the config with `dotenv` or `process.loadEnvFile`).
  - **Dockerfile**: the production stage copies only `apps/api/prisma/`. It must also copy `prisma.config.ts` (and whatever it imports), or the migrate job's `npx prisma migrate deploy` (Terraform `api_migrate`, args in `main.tf:397`) fails. Changing those args means a hand-applied Terraform change, so keep the command the same if you can.
  - CI step `prisma migrate deploy` with `DATABASE_URL` set still works once the config reads `process.env`.
- **Generator**: `prisma-client-js` still works in 7 but is deprecated. Either keep it for this PR (smaller diff), or move to `provider = "prisma-client"` with an explicit `output` and `moduleFormat = "cjs"`. That rewrites every `from '@prisma/client'` import (about 100 files), so do that move as its own follow-up PR.
- **Connection string**: the URL is now parsed by `pg`, not Prisma. Prisma-only query params (`connection_limit`, `pool_timeout`, `schema`, `pgbouncer`, `socket_timeout`) are ignored, and the pool size moves into `PrismaPg({ max })`. The Cloud SQL socket form (`?host=/cloudsql/<instance>`) is supported by `pg`. **Before you start, have the project owner look at the `<env>-db-url` secret format (PowerShell + gcloud) without pasting it anywhere.**
- **Error shape**: [charts.service.ts](../apps/api/src/modules/charts/charts.service.ts) catches the statement timeout as `PrismaClientKnownRequestError && error.meta?.code === '57014'`. With driver adapters, raw-query DB errors carry the Postgres code under a different `meta` path. `charts.timeout.db.spec.ts` covers this and will tell. `P2002` (unique, `consultations.service.ts`) is still mapped by the adapter, and `consultations.db.spec.ts` covers it.
- `$queryRaw`/`$executeRaw`/`Prisma.sql` tagged templates, `$queryRawUnsafe` (backfill), interactive and batch `$transaction`, and `pg_advisory_xact_lock` stay the same. Check interactive transaction timeouts under the adapter (invoice numbering takes an advisory lock in a transaction, and `invoices.db.spec.ts` covers it).
- Node ≥ 20.19 and TS ≥ 5.4 (Prisma recommends 5.9, and 6.0 is fine). The Metrics preview was removed (we don't use it).
- Side benefit: there is no engine binary, so the alpine image gets smaller and cold starts should be faster.
- Check: the full DB test suite in CI (it has a Postgres service), the e2e run, and staging: run the migrate job (migrate + `encrypt-backfill`), open patient files (decryption), create an invoice (numbering lock), view a chart (timeout path), sign in. Let it soak in staging for a few days before prod.

## 11. Node 24 → 26

- Node 26 has been the active LTS ("Lithium") since October 2026 (v26.15.1 on 2026-12-17). Node 24 is maintenance LTS until April 2028, so **there is no rush**. Do it after the library majors so a Node regression isn't confused with a library one.
- Every target version above accepts Node 26 (Prisma 7 engines `>=24`, Vitest 5 `>=26`, jsdom 31 `>=26`, react-router `>=22.22`).
- Change `.github/workflows/ci.yml` (`node-version: "24"` ×2), `apps/api/Dockerfile` and `apps/frontend/Dockerfile` (`node:24-alpine` → `node:26-alpine`; nginx stays as it is), and `@types/node` ^24 → ^26 in both apps. Bump the tsconfig `lib` only if you want the new APIs.
- No native modules to rebuild (xlsx is pure JS, and Prisma 7 has no engine binary).
- **(found)** Node 25+ no longer bundles corepack, so `corepack enable` fails in `node:26-alpine`. The Dockerfiles now run `npm install -g pnpm@12.30.1` (the `packageManager` version; bump both together). CI is unaffected (`pnpm/action-setup`); the migrate job uses `npx`.

## 12. Terraform 1.7.5 → 1.17, providers google/google-beta 5 → 8

The project owner applies this by hand, plans before applying, staging state first, then prod. CI only runs `fmt` and `validate`.

- **Terraform CLI**: set `terraform_version` in `ci.yml` and `required_version` in `backend.tf` (`>= 1.7` → `>= 1.17`) to match what the owner runs locally. The state format is forward-compatible, and an older binary can't read state written by a newer one, so upgrade the local binary and CI together.
- **Providers**: currently locked at 5.45.2 (`.terraform.lock.hcl`), and the latest is 8.12. Go **one major at a time** (`~> 6.0` → plan → `~> 7.0` → plan → `~> 8.0` → plan) with `terraform init -upgrade`. Fix each plan until it shows no unexpected change, and only then apply.
  - `settings.ip_configuration.require_ssl` was deprecated in favor of `ssl_mode` and is gone in later majors. Our comment already calls it a "legacy flag". Delete the line and keep `ssl_mode = "TRUSTED_CLIENT_CERTIFICATE_REQUIRED"`.
  - In v6, `google_cloud_run_v2_service`/`_job` got a `deletion_protection` argument (default `true`). Expect it in the plan, and set it explicitly.
  - v6 labels: provider-added `goog-terraform-provisioned` and the `terraform_labels`/`effective_labels` split show up as in-place diffs on labelled resources.
  - Firebase Hosting resources (`google-beta`, lines 522–556) changed most across these majors. Read their notes in each upgrade guide.
  - Remember to pass `-var="calendar_sync_enabled=true"` on every staging plan and apply (a project rule), and the matching value in prod (sync is ON there).
- **(checked)** `.terraform.lock.hcl` is **git-ignored** (`.gitignore:59`): the 5.45.2 lock exists only on the owner's machine, and CI resolves `~> 5.0` on its own. Decide in this PR whether to start committing it (HashiCorp recommends it, so CI and both states use the same provider build). Local Terraform is already 1.17.2.

## 13. Cloud SQL POSTGRES_15 → 18

- **Rehearsal 2026-12-19 (done):** `vp-dietetic-db` offers 16, 17 and 18 in place; target **18**. Clone (`gcloud sql instances clone`): ~25 min. In-place upgrade of the clone to 18 on db-f1-micro: **42 min**, so plan **a 1 h 30 window** (both environments down). Cloud SQL took its own backup before upgrading. On the upgraded clone (18.7), both databases: 26/26 migrations applied, none failed, no invalid index; `ANALYZE` < 0.5 s each (the "permission denied" warnings on shared catalogs are normal for a non-superuser). The 15 DB specs on an empty database of the clone, Prisma 7: 67 passed, 5 skipped, 1 failed: the 20-invoices-at-once test, with "Unable to start a transaction in the given time" (Prisma's 2 s `maxWait`), because each query took 26 ms from the owner's machine through the proxy, against ~1 ms in-region; it passes in CI on Postgres 18. Run the specs with `--no-file-parallelism` there: max_connections is **25** on this tier, unchanged by the upgrade. The clone was deleted afterwards.
- **Order:** let Prisma 7 + Node 26 soak on staging, release them to prod (#119), check prod, then upgrade, so a problem afterwards can only come from Postgres 18.
- **Runbook (PowerShell, owner):**
  1. Announce the window to the practitioners (evening, 1 h 30).
  2. `gcloud sql backups create --instance vp-dietetic-db --project vp-dietetic-center --description "before-pg18"`
  3. `gcloud sql instances patch vp-dietetic-db --project vp-dietetic-center --database-version=POSTGRES_18` (the exact command rehearsed; it waits; if gcloud gives up waiting, the operation continues: `gcloud sql operations list --instance vp-dietetic-db --project vp-dietetic-center --limit 3`).
  4. Merge the `chore/postgres-18` PR (`database_version = "POSTGRES_18"`), then `terraform plan` on the staging state (with `calendar_sync_enabled=true` and the password from Secret Manager, as in the infra README) must show **No changes**; same for prod.
  5. `ANALYZE` on `vp_staging` and `vp_prod` (Cloud SQL Studio in the console, or psql through the Cloud SQL proxy), then `/api/v1/health` on both, sign in, open a patient file, issue an invoice, view a chart.
- Rollback: `gcloud sql backups list --instance vp-dietetic-db --project vp-dietetic-center`, then `gcloud sql backups restore <id> --restore-instance vp-dietetic-db --project vp-dietetic-center`; it brings back Postgres 15 and the data as of the backup.

Original notes:

- PG 15 community EOL is **November 2027**. After that, Cloud SQL moves the instance to paid extended support, which matters for the budget. Target the newest version Cloud SQL offers in-place for this instance:
  `gcloud sql instances describe <instance> --format="value(upgradableDatabaseVersions)"` (PowerShell only). This also confirms the version is available for our ENTERPRISE edition and shared-core tier.
- **One instance hosts both `vp_staging` and `vp_prod`** (`main.tf:71`, owned by the staging state). A major upgrade takes **both environments down at once**, for minutes. There is no "staging first" on this instance, so rehearse instead:
  1. Bump `postgres:15-alpine` → `postgres:17-alpine` in `ci.yml` (×2) and `docker-compose.yml` in its own PR first, so the tests and migrations run against the target version.
  2. Clone the instance (`gcloud sql instances clone`), upgrade the clone, and point a throwaway API at it (or run the DB specs against it) to check migrations, field encryption and charts.
  3. Take an on-demand backup, announce a maintenance window to the practitioners, and change `database_version` in Terraform (in-place major upgrade, on provider ≥ step 12). Apply from the staging state.
  4. Afterwards, run `ANALYZE` on both databases (planner statistics don't survive a major upgrade), check `/api/v1/health`, sign in, open a patient file, then delete the clone.
- Schedule it early in 2027, well before the deadline. Do it after step 12 (newer provider) and after step 10 (Prisma 7 + `pg` tested on the target version in CI).

## 14. TypeScript 7: blocked, recheck each quarter

TS 7 (native Go compiler, 7.1.2 today) removes everything 6.0 deprecated. Three of our tools still can't use it:
- **typescript-eslint** peers `typescript >=4.8.4 <6.1.0`. Type-aware lint needs the JS compiler API.
- **`@nestjs/swagger`** peers `typescript ^5.5 || ^6`, and its CLI plugin in `nest-cli.json` is a compiler-API transformer. `nest build` goes through the TS API too. `emitDecoratorMetadata`, which Nest DI needs, has to work in whatever emits our JS.
- The TS 7 programmatic API was only planned for 7.1. Tools are catching up.

Until those peer ranges include 7, stay on 6.0. As an optional speed-up, run `tsgo` (`@typescript/native-preview`, or TS 7 installed under an npm alias) for the `typecheck` script only, while `nest build` and ESLint keep TS 6. When the peers allow it, step 8 has already removed the deprecated options, so the bump should be mechanical.

---

## Workflow reminders

- Follow the usual PR flow: one branch per row above, cut from `staging`. Run `npm test` / `npm run typecheck` (npx is broken locally) before each PR.
- Rows 7, 10 and 13 touch health-data paths (KMS decryption, all queries, the DB). Never use real patient data for checks. Use staging with test accounts.
- Prod deploys are approved by the project owner, not by an agent.
- The dead-code cleanup ran alongside rows 1–7 (#114, no behaviour change); row 6 deleted the dead `packages/config/eslint/*.js`.
- Parallel PRs all touch `pnpm-lock.yaml`: when one conflicts, merge `origin/staging`, regenerate the lockfile with `pnpm install` (never by hand), rerun the checks. pnpm refuses brand-new releases (minimum release age): don't let `pnpm install` add an exception to `pnpm-workspace.yaml`, pick the previous patch instead.

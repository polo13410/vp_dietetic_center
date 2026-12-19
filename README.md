# VP Dietetic Center

Application métier pour diététicienne et psycho-nutritionniste, pensée pour l'iPad comme pour
l'ordinateur :

- **dossier patient** : récapitulatif, dossier médical, mesures (IMC et métabolisme de base
  calculés, jamais stockés), historique des séances ;
- **séance en deux temps**, avec le rappel de la séance précédente ;
- **factures** avec avoirs, remises et tiers payant (mutuelles, organismes) ;
- **agenda** par type de rendez-vous, sur plusieurs cabinets, avec envoi dans le Google Agenda de
  la praticienne et invitation du patient ;
- **compte rendu au médecin traitant** pré-rempli, en PDF ;
- **documents** du patient et **journal d'accès** aux données.

Trois rôles : praticienne (ses patients uniquement), assistante (fiches administratives et
rendez-vous de toutes les praticiennes, jamais le dossier médical, les séances ni les factures) et
admin (comptes et journal d'accès, aucune donnée patient). Connexion avec Google uniquement.

Le produit, l'architecture et l'avancement sont décrits dans [docs/PLAN.md](docs/PLAN.md).

## Stack

| | |
|---|---|
| Frontend | React 19, Vite 6, TypeScript, TanStack Query, React Hook Form + Zod, Tailwind CSS 4 + shadcn/ui, React Router 7, Recharts |
| API | Node.js 24, NestJS 11, TypeScript, Prisma 6 |
| Base de données | PostgreSQL 15 |
| Tests | Vitest (unitaires, avec seuils de couverture), Playwright (bout en bout) |
| Monorepo | pnpm 12 (workspaces) + Turborepo |
| Hébergement | Google Cloud, région Paris : Firebase Hosting, Cloud Run, Cloud SQL, Cloud Storage |
| Infra et CI/CD | Terraform, GitHub Actions |

## Démarrage local

### Prérequis

- Node.js 26
- pnpm 12 : `npm install -g pnpm@12.30.1` (la version de `packageManager` dans `package.json` ; Node 25+ ne fournit plus corepack)
- Docker et Docker Compose

### Installation

```bash
# 1. Dépendances
pnpm install

# 2. Variables d'environnement (modèles commentés)
cp apps/api/.env.example apps/api/.env
cp apps/frontend/.env.example apps/frontend/.env

# 3. PostgreSQL
docker compose up -d postgres

# 4. Migrations, puis données de démonstration
pnpm db:migrate
pnpm db:seed

# 5. API et frontend en mode développement
pnpm dev
```

| | |
|---|---|
| Application | http://localhost:5173 |
| API | http://localhost:3000/api/v1 |
| Swagger (hors production) | http://localhost:3000/api/docs |

Tout peut aussi tourner dans Docker (PostgreSQL, API et frontend) avec `pnpm docker:up`.

### Se connecter en local

Il n'y a pas de mot de passe : on se connecte avec Google. En local, la **connexion de
développement**, sous le bouton Google de la page de connexion, ouvre la session d'un compte
enregistré à partir de son e-mail. Elle est activée par `DEV_LOGIN=true` (déjà dans
`apps/api/.env.example` et `docker-compose.yml`), et l'API refuse de démarrer avec ce réglage sur
staging ou en production.

Comptes créés par le seed (local uniquement) :

| E-mail | Rôle |
|---|---|
| admin@vp-dietetic.fr | ADMIN |
| praticienne@vp-dietetic.fr | PRATICIENNE |
| assistante@vp-dietetic.fr | ASSISTANTE |

La praticienne a deux cabinets, deux types de rendez-vous (Bilan, Suivi), une mutuelle et sept
patients avec leurs séances, factures et comptes rendus. Parmi eux, Martine Roux est le cas de test
des calculs. `pnpm db:seed` recrée ces données à chaque lancement.

**Avec la vraie connexion Google** : renseignez `GOOGLE_CLIENT_ID` (API) et `VITE_GOOGLE_CLIENT_ID`
(frontend) avec un client OAuth qui autorise l'origine `http://localhost:5173`, puis créez un
compte avec votre adresse Google (voir [apps/api/README.md](apps/api/README.md)).

**Google Agenda** est coupé par défaut (`CALENDAR_SYNC_ENABLED=false`). Pour l'essayer en local,
il faut en plus le secret du client OAuth et une clé de chiffrement : voir
[docs/AGENDA_GOOGLE.md](docs/AGENDA_GOOGLE.md) et les commentaires de `apps/api/.env.example`.

## Scripts

```bash
pnpm dev            # API et frontend en mode développement
pnpm dev:tui        # Pareil, avec l'interface en terminal de Turborepo
pnpm build          # Build de tous les packages
pnpm test           # Tests unitaires (Vitest)
pnpm test:e2e       # Tests de bout en bout (Playwright, voir apps/frontend/README.md)
pnpm lint           # ESLint sur tout le code
pnpm lint:fix       # ESLint, avec les corrections automatiques
pnpm typecheck      # Vérification des types TypeScript
pnpm clean          # Supprime les builds et node_modules

pnpm db:generate    # Génère le client Prisma
pnpm db:migrate     # Applique les migrations (et en crée une après un changement du schéma)
pnpm db:seed        # Recrée les données de démonstration
pnpm db:studio      # Ouvre Prisma Studio

pnpm docker:up      # Démarre PostgreSQL, l'API et le frontend dans Docker
pnpm docker:down    # Arrête les conteneurs
pnpm docker:logs    # Suit les logs des conteneurs
```

## Structure du dépôt

```
vp_dietetic_center/
├── apps/
│   ├── api/             # API NestJS (Prisma : schéma, migrations, seed)
│   └── frontend/        # Application React (tests de bout en bout dans e2e/)
├── packages/
│   ├── types/           # Types TypeScript partagés entre l'API et le frontend
│   └── config/          # Configurations ESLint et TypeScript partagées
├── infra/
│   ├── bootstrap/       # Amorçage du projet Google Cloud (APIs, comptes de service, secrets)
│   ├── budget-cutoff/   # Coupure de la facturation si le budget mensuel est dépassé
│   └── terraform/       # Infrastructure Google Cloud
├── docs/                # Plan, charte visuelle, refonte, Google Agenda
└── .github/
    ├── workflows/       # CI (ci.yml) et déploiement (cd.yml)
    └── dependabot.yml   # Mises à jour des GitHub Actions
```

## Environnements et déploiement

Deux environnements sur Google Cloud, **staging** et **prod**, chacun avec sa base, son bucket de
documents, ses secrets et son client OAuth Google.

- **Images** : la CD (`cd.yml`) se lance à chaque push sur `staging` ou `prod`. Elle construit les
  images qui ont changé, applique les migrations, déploie sur Cloud Run et vérifie que l'API répond.
  Le déploiement en production attend une approbation manuelle.
- **Infrastructure** : Terraform est appliqué à la main, depuis le poste du compte propriétaire du
  projet Google Cloud, jamais par la CI. Le compte utilisé par GitHub ne peut que pousser des images et mettre à jour les services
  existants, et se connecte à Google Cloud sans clé (Workload Identity Federation).
- **Coût** : l'API est facturée à la requête et rien ne tourne en tâche de fond, donc une instance
  inutilisée ne coûte rien. La facturation est coupée automatiquement si le budget mensuel est
  dépassé.

Détails : [infra/terraform/README.md](infra/terraform/README.md) et
[docs/PLAN.md](docs/PLAN.md) § 6.

## Contribuer

1. Créer une branche depuis `staging` : `feat/…`, `fix/…`, `chore/…` ou `docs/…`.
2. Écrire les commits en [Conventional Commits](https://www.conventionalcommits.org/), en
   minuscules (`feat(patients): …`) : commitlint les vérifie au commit.
3. Ouvrir une PR vers `staging`. Trois checks doivent passer avant le merge :
   `Lint + Typecheck + Test + Build`, `End-to-end tests` et `Terraform fmt + validate`.
4. Merger : sur `staging`, l'auto-merge fusionne la PR dès que la CI est verte, et le déploiement
   suit. Pour la production, une PR de `staging` vers `prod` est mergée à la main.

Règles du dépôt (public) :

- `staging` et `prod` n'acceptent que des PR (pas de push direct ni de force push), mergées en
  merge commit, avec la CI verte ;
- les workflows ont des droits en lecture seule par défaut, les actions sont épinglées par SHA et
  limitées à une liste autorisée, et une PR venant d'un fork ne reçoit aucun secret ;
- Dependabot propose chaque semaine les mises à jour des GitHub Actions.

Les captures d'écran des descriptions de PR vont dans la branche `screenshots`, un dossier par lot
(`lot16-payers/…`), liées par `https://raw.githubusercontent.com/<dépôt>/screenshots/<lot>/<fichier>`.
Elles ne doivent montrer que les données de démonstration.

## Documentation

| Document | Contenu |
|---|---|
| [docs/PLAN.md](docs/PLAN.md) | Produit, architecture, sécurité, déploiement, avancement |
| [docs/DESIGN.md](docs/DESIGN.md) | Charte visuelle et composants |
| [docs/REFONTE.md](docs/REFONTE.md) | Refonte métier et UX : lots et décisions |
| [docs/AGENDA_GOOGLE.md](docs/AGENDA_GOOGLE.md) | Envoi des rendez-vous dans Google Agenda |
| [apps/api/README.md](apps/api/README.md) | API : démarrage, tests, création de comptes |
| [apps/frontend/README.md](apps/frontend/README.md) | Frontend : démarrage, tests de bout en bout |
| [infra/terraform/README.md](infra/terraform/README.md) | Infrastructure, clients OAuth, application de Terraform |
| [infra/budget-cutoff/README.md](infra/budget-cutoff/README.md) | Coupure de la facturation au-delà du budget |

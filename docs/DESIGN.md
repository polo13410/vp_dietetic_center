# Charte visuelle et composants

> Contrat d'interface de la refonte (voir `docs/REFONTE.md` § 2 et § 3.3).
> Tout écran nouveau ou migré suit ce document. Si un besoin n'y est pas couvert, on complète ce document dans la même PR plutôt que d'inventer un style local.

Les utilisatrices sont des soignantes : sur iPad pendant la consultation (paysage surtout, portrait toléré), sur ordinateur pour l'administratif. L'interface doit être **calme et prévisible**, et **dense sur iPad** (tout à 75 %, § 5) : la largeur de l'écran sert à montrer plus de contenu, une action principale bien visible, les mêmes composants partout.

---

## 1. Couleurs

Les couleurs viennent du logo (`apps/frontend/public/logo_full_transparent.png`) : le vert feuille de « Dietetic Center » devient la couleur principale, le turquoise du « VP » la couleur secondaire, le vert poire de la mascotte un accent doux. Les teintes du logo sont trop claires pour du texte ; les valeurs ci-dessous sont des versions assombries (mode clair) ou éclaircies (mode sombre) qui tiennent le **contraste AA** (4,5:1 pour le texte, 3:1 pour les bordures de champ et l'anneau de focus).

Les variables sont dans `apps/frontend/src/styles/globals.css` (`:root` pour le clair, `.dark` pour le sombre), au format HSL `H S% L%` comme le veut shadcn/ui. Elles sont exposées à Tailwind : `bg-primary`, `text-area-patients`, `bg-success-soft`… **Aucune couleur Tailwind en dur** (`bg-blue-100`, `text-emerald-600`…) dans le nouveau code : si une couleur manque, on ajoute une variable.

### 1.1 Base

| Variable                 | Clair     | Sombre    | Usage                                                     |
| ------------------------ | --------- | --------- | --------------------------------------------------------- |
| `--background`           | `#F6F8F3` | `#0F1712` | Fond de l'app (légèrement vert, moins dur que le blanc)   |
| `--foreground`           | `#1B2A21` | `#E4ECE5` | Texte principal (vert très foncé, celui du contour poire) |
| `--card`                 | `#FFFFFF` | `#17221B` | Cartes, sections, barre latérale, en-tête                 |
| `--popover`              | `#FFFFFF` | `#17221B` | Menus, listes déroulantes, fenêtres                       |
| `--primary`              | `#3D7A2C` | `#86C467` | Vert feuille : bouton principal, lien, état actif, focus  |
| `--primary-foreground`   | `#FFFFFF` | `#0F1A0C` | Texte sur `primary`                                       |
| `--secondary`            | `#E3F2EE` | `#143A33` | Turquoise doux : bouton secondaire                        |
| `--secondary-foreground` | `#14594D` | `#9FE0D2` | Texte sur `secondary`                                     |
| `--accent`               | `#EEF5D3` | `#26341C` | Vert poire doux : survol, élément sélectionné d'un menu   |
| `--accent-foreground`    | `#2E4A1B` | `#D8EBA6` | Texte sur `accent`                                        |
| `--muted`                | `#EDF1E8` | `#1F2C24` | Fonds discrets (en-tête de tableau, champ de recherche)   |
| `--muted-foreground`     | `#56655B` | `#A3B3A8` | Texte secondaire, aides, sous-titres                      |
| `--destructive`          | `#B42D24` | `#E5675D` | Supprimer, désactiver, erreurs de champ                   |
| `--border`               | `#D9E0D3` | `#2B3A31` | Bordures de cartes et séparateurs                         |
| `--input`                | `#8A9885` | `#6A7E71` | Bordure des champs (3:1 sur la carte)                     |
| `--ring`                 | `#3D7A2C` | `#86C467` | Anneau de focus clavier                                   |
| `--scrim`                | `#101914` | `#000000` | Voile derrière une fenêtre ou la barre latérale ouverte par-dessus la page, toujours avec une opacité (`bg-scrim/60`) |

Couleurs du logo, **décoratives uniquement** (illustrations, mascotte, jamais pour du texte) : `--brand-leaf` `#7DAA4F`, `--brand-teal` `#4DBFA8`, `--brand-pear` `#D6E87C`, `--brand-ink` `#1F3A2B`, `--brand-blush` `#F2A7A0` (joues de la mascotte). Classes : `fill-brand-pear`, `stroke-brand-ink`…

### 1.2 Couleurs sémantiques (badges, alertes)

Chaque ton a une couleur forte (texte, icône) et une version douce (fond). Le texte fort sur le fond doux tient 4,5:1.

| Ton       | Fort clair | Doux clair | Fort sombre | Doux sombre | Sens                                          |
| --------- | ---------- | ---------- | ----------- | ----------- | --------------------------------------------- |
| `success` | `#2F7A3A`  | `#E3F3E2`  | `#7FCB86`   | `#173322`   | Fait, actif, réglé                             |
| `warning` | `#8A5A00`  | `#FCF1D6`  | `#E9B95A`   | `#382A10`   | À faire, en attente d'action, brouillon        |
| `danger`  | `#B42D24`  | `#FBE6E3`  | `#F08A80`   | `#3D1A17`   | Annulé, désactivé, urgent                      |
| `info`    | `#1F6390`  | `#E1EEF8`  | `#7DB8E8`   | `#132D42`   | Prévu, en cours, information neutre utile      |
| `neutral` | `#56655B`  | `#EDF1E8`  | `#A3B3A8`   | `#1F2C24`   | Archivé, autre, sans importance particulière   |

Classes : `text-success bg-success-soft`, etc. `StatusBadge` les utilise ; ne pas refaire de badge à la main.

### 1.3 Une couleur par espace

Chaque grand espace a sa couleur. Elle ne paraît qu'à un endroit à la fois : l'élément actif de la barre latérale et l'icône du `PageHeader`, pour savoir où l'on est. Au repos, les icônes du menu, des `Section` et des `EmptyState` restent grises (`text-muted-foreground`), pour que le contenu porte la couleur et pas le décor. La source unique est `apps/frontend/src/components/layout/areas.ts`.

| Espace              | Clé        | Fort clair | Doux clair | Fort sombre | Doux sombre | Icône (lucide)    |
| ------------------- | ---------- | ---------- | ---------- | ----------- | ----------- | ----------------- |
| Accueil             | `home`     | `#3D7A2C`  | `#EAF4E3`  | `#86C467`   | `#1F3318`   | `LayoutDashboard` |
| Patients            | `patients` | `#167565`  | `#DDF1EC`  | `#5CCDB6`   | `#123630`   | `Users`           |
| Agenda              | `agenda`   | `#2563A6`  | `#E1ECF8`  | `#7DB0EC`   | `#152B45`   | `CalendarDays`    |
| Factures            | `invoices` | `#9A5B0B`  | `#FBEEDB`  | `#E7AE5C`   | `#3A2910`   | `Receipt`         |
| Paramètres          | `settings` | `#52606D`  | `#E9EDF0`  | `#A9B6C2`   | `#232C33`   | `Settings`        |
| Utilisateurs        | `users`    | `#8E3F72`  | `#F6E4EF`  | `#E08CC2`   | `#3A1830`   | `UserCog`         |
| Journal d'accès     | `audit`    | `#5B55A0`  | `#ECEAF7`  | `#A9A3E6`   | `#24223F`   | `ScrollText`      |

Classes : `text-area-patients`, `bg-area-patients-soft`. La couleur d'espace sert aux **icônes et repères**, pas aux boutons : le bouton principal reste `primary` partout, pour qu'on le reconnaisse d'un écran à l'autre.

### 1.4 Vérifier le contraste

Toute nouvelle couleur est vérifiée en clair **et** en sombre : 4,5:1 pour un texte, 3:1 pour une icône seule, une bordure de champ ou un anneau de focus. Le calcul utilisé est celui des WCAG 2.1 (luminance relative).

## 2. Typographie

Police système (`font-sans` de Tailwind), aucune police à télécharger. **Texte de base 16 px.**

| Rôle                         | Classe                      | Taille     | Graisse    |
| ---------------------------- | --------------------------- | ---------- | ---------- |
| Titre de page (`PageHeader`) | `text-2xl sm:text-3xl`      | 24 → 30 px | `semibold` |
| Titre de section / fenêtre   | `text-xl`                   | 20 px      | `semibold` |
| Sous-titre, intertitre       | `text-lg`                   | 18 px      | `medium`   |
| Texte courant, champs, boutons, menus | `text-base`        | 16 px      | `normal` / `medium` |
| Secondaire (aide, sous-titre de page, en-tête de tableau, badge) | `text-sm` | 14 px | `normal` / `medium` |
| Mentions techniques uniquement (raccourci clavier, identifiant technique, date de version) | `text-xs` | 12 px | `normal` |

- Pas de texte plus petit que 12 px, pas de `text-[10px]`.
- Pas de texte en capitales pour les titres ; les en-têtes de tableau restent en casse normale.
- Interlignage par défaut de Tailwind ; `leading-relaxed` pour les longs textes (notes, conseils).

## 3. Espacements, formes, ombres

- Échelle Tailwind (4 px). Valeurs usuelles : `gap-2` (8) entre icône et texte, `gap-3`/`gap-4` entre éléments d'une ligne, `space-y-6` (24) entre sections d'une page, `p-5 sm:p-6` dans une carte.
- Marges de page (gabarit) : `px-4 py-5` sur téléphone, `sm:px-6`, puis `lg:px-8 lg:py-7`. Sur écran tactile, elles suivent l'échelle de 75 % (§ 5).
- Rayon : `--radius` = 0,75 rem (12 px). `rounded-xl` pour les cartes, `rounded-lg` pour les boutons et champs, `rounded-full` pour les badges et pastilles.
- Ombres très légères (`shadow-sm`) sur les cartes ; les fenêtres et menus ont `shadow-lg`. Pas d'ombres décoratives.

## 4. Largeur de page et grilles

Une seule largeur pour toutes les pages : l'écran entier jusqu'à `max-w-[120rem]` (1920 px). Pas de bandes vides sur les côtés : la place libre montre plus de contenu. C'est le gabarit `PageShell` (`components/layout/PageShell.tsx`), utilisé par `AppLayout`. **Une page ne pose pas de `max-w-*` ni de `mx-auto` sur son conteneur racine.** Seuls les longs textes (notes, conseils) gardent une largeur de lecture (`max-w-prose`) là où ils sont affichés.

Les blocs se placent de gauche à droite puis passent à la ligne, chacun entre une largeur mini et la place disponible (utilités de `globals.css`) :

| Utilité       | Pour                                   | Colonnes                                                    |
| ------------- | -------------------------------------- | ----------------------------------------------------------- |
| `grid-fields` | Champs d'un formulaire (un groupe)     | autant de 15 rem que possible ; les colonnes vides restent (champs alignés d'un groupe à l'autre) |
| `grid-cards`  | Cartes d'une page, d'une liste         | autant de 22 rem que possible ; les cartes s'étirent pour remplir la ligne |

Un champ qui doit prendre toute la ligne (texte long) pose `col-span-full`. On garde les grilles calculées quand les largeurs ont un sens (`sm:grid-cols-6` + `col-span-*` pour une adresse, `grid-cols-[11rem_1fr]` pour date + texte) et la grille personnalisable des onglets de la fiche (`CustomizableGrid`, en fractions de la largeur). Pas de `sm:grid-cols-2 lg:grid-cols-3` pour un formulaire ou une liste de cartes dans le nouveau code. Les tableaux ont un `min-w-[…rem]` et défilent de côté seulement si la page est plus étroite, jamais de haut en bas (§ 5).

## 5. Règles tactiles et d'accès

- **Échelle tactile** : sur écran tactile (`@media (pointer: coarse)`, variante Tailwind `coarse:`), `html` est à 75 % : texte, marges et composants (tout est en rem) rétrécissent ensemble. Le critère est le type d'écran et non la largeur (un iPad paysage et un portable font 1366 px). L'ordinateur reste à 100 %. Les points de rupture (`sm`, `lg`…) ne bougent pas. Pas de tailles en px dans le nouveau code, sauf les seuils tactiles ci-dessous.
- **Cibles ≥ 44 × 44 px** : sur tactile, chaque bouton, lien, onglet, élément de menu ou case a une zone de toucher invisible d'au moins 44 × 44 px centrée sur lui (`::after`, règle de base de `globals.css`), même si le contrôle paraît plus petit ; les champs font au moins 36 px de haut. Sur ordinateur, boutons et champs gardent `h-11`, éléments de menu `min-h-11`, boutons-icônes `size-11`. Ne pas réduire les boutons par `className="h-8"` dans le nouveau code ; ne pas poser de `::after` sur un contrôle.
- **Pas de zoom de Safari sur un champ** : la balise viewport porte `maximum-scale=1` (iOS garde le pincement pour zoomer), les champs peuvent donc être sous 16 px.
- **Rien qui ne marche qu'au survol** : pas d'information seulement dans un `title` ou une infobulle, pas d'action qui n'apparaît qu'au survol d'une ligne. Une infobulle peut répéter un libellé visible, jamais le remplacer. Les boutons-icônes ont un `aria-label`.
- **Clavier virtuel** : les champs sont dans le flux normal de la page (pas de pied de page fixe qui recouvre le champ actif) ; les fenêtres longues défilent.
  - Un formulaire de plusieurs champs pose le hook `useKeepFieldVisible` (`hooks/useKeepFieldVisible.ts`) sur son conteneur : il fait défiler le champ actif au-dessus du clavier de l'iPad (qui recouvre la page sans la redimensionner) et donne la hauteur cachée (`keyboardInset`) à ajouter en bas. Sur une fenêtre, il la remonte en haut de l'écran (voir `AppointmentFormDialog`). Il fait défiler la page, ou la fenêtre qui contient le champ, jamais pendant la frappe : Safari garde lui-même le curseur visible.
- **C'est la page qui défile**, jamais un bloc à l'intérieur : un bloc qui défile garde le geste ou la molette et bloque la page. Un contenu long allonge la page. La barre latérale et l'en-tête sont `sticky` ; un contenu collé dessous pose `top-[var(--sticky-top)]` et un `z-index` sous 30, un bloc plus haut que l'écran `sticky-whole` (panneau « Rappel »). Seules exceptions : les fenêtres et les listes de choix, par-dessus la page, et le défilement **de côté** d'un tableau (`overflow-x-auto`, qui bloque ici le défilement vertical).
- **App sur l'écran d'accueil** (`public/manifest.json`) : `scope: "/"` garde toutes les pages dans l'app. Une bande opaque (`--app-top`) au-dessus de l'en-tête évite le flou d'iOS 26 en haut de l'écran. Après un changement du manifeste ou de l'icône, il faut supprimer l'app de l'écran d'accueil et la rajouter. Les icônes sont en cache un an : une nouvelle icône prend un nouveau nom.
  - Bon clavier pour chaque champ : `type="tel"` + `inputMode="tel"`, `type="email"` + `inputMode="email"`, `inputMode="decimal"` pour une taille ou un poids, `inputMode="numeric"` pour un âge ou un code postal. `focusNextOnEnter` sur le `<form>` : la touche « Suivant » passe au champ suivant et n'envoie le formulaire que depuis le dernier.
- Focus visible partout (`ring-2 ring-ring`), ordre de tabulation naturel.
- Une couleur n'est jamais la seule information : un badge a toujours un libellé, une erreur un texte.

### Barre latérale

- Ordinateur et iPad paysage (≥ 1024 px) : ouverte (libellés en `text-base`, icône colorée de l'espace). Un bouton la réduit en rail d'icônes ; le choix est mémorisé (`Alt+S` aussi).
- iPad portrait (640 à 1024 px) : rail d'icônes par défaut, avec un bouton « Menu » qui ouvre la barre complète par-dessus la page. Elle se referme au choix d'une page, d'un appui hors du menu ou avec Échap.
- Téléphone (< 640 px) : pas de rail (il prendrait un cinquième de l'écran) ; le bouton « Menu » est à gauche de l'en-tête.
- État actif évident : fond doux de l'espace, icône et texte dans sa couleur, barre verticale à gauche, `aria-current="page"`.

## 6. Composants partagés

Un seul composant par usage. Ils sont dans `apps/frontend/src/components/shared/` (et `layout/` pour le gabarit) ; les primitives shadcn sont dans `components/ui/`.

| Composant      | Quand l'utiliser                                                                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PageHeader`   | En haut de **chaque** page : `title`, `subtitle` optionnel, `back` (`{ to, label }`) pour les pages de détail, `actions` (le bouton principal à droite, au plus un ou deux), `area` pour l'icône colorée de l'espace. |
| `Section`      | Toute carte de contenu : `icon` + `title` + `description` optionnelle + `action` optionnelle (en haut à droite) + contenu. La pastille de l'icône est neutre (`bg-muted`). Remplace `Block`, `Panel`, `InfoCard` et les `Section` locales. `Card` brut seulement pour un cas qui n'a pas de titre (barre de filtres, tableau seul). `size="compact"` (titre `text-lg`, marges réduites, action toujours sur la ligne du titre) pour les écrans denses : récapitulatif du patient, panneau « Rappel » de la séance, cartes en colonnes étroites. |
| `Field`        | Tout champ de formulaire : `label`, `hint` (aide **sous le champ**, avec l'erreur : des champs côte à côte restent alignés, qu'ils aient une aide ou non ; une phrase seule sans point final), `required` (affiche « obligatoire » en toutes lettres, pas d'astérisque), `error`. Il relie lui-même libellé, aide et erreur au champ (`id`, `aria-describedby`, `aria-invalid`). Ordre fixe : libellé, champ, aide, erreur, espacés de 8 px (`space-y-2`). Un champ fait à la main (choix Femme / Homme, signature) suit le même ordre. Une valeur non modifiable reste un champ : `Input readOnly` (fond `muted`, bordure discrète), avec un cadenas si besoin. |
| `EmptyState`   | Liste ou zone vide : `illustration="pear"` (logo officiel de la mascotte ; `"pear-calm"` reste un alias pour les usages existants), sinon `icon` (pastille neutre), `title` (une phrase, sans point final), `description` optionnelle, `action` (le bouton qui fait avancer). Exemple : « Aucune séance pour l'instant » + « Démarrer le bilan ». |
| `Stepper`      | Assistants en plusieurs étapes (création de patient, etc.) : `steps` (`label`, `description` optionnelle) et `current` (index). Avec `onStepClick`, on peut revenir à une étape terminée ; jamais sauter en avant. |
| `SegmentedControl` | Choix entre deux à quatre vues ou filtres, tous visibles (« Semaine · Jour · Liste », « Suivis · Archivés », « Mois · Trimestre · Année ») : `label` (lu par les lecteurs d'écran), `options`, `value`, `onChange`. Pas de menu déroulant pour si peu de choix. |
| `Pagination`   | Sous une liste paginée : « Page 2 sur 5 » + « Précédent » / « Suivant ». N'affiche rien s'il n'y a qu'une page. |
| `StatusBadge`  | Tout statut ou type affiché en pastille. Couleurs via les tons sémantiques (§ 1.2). Un nouveau statut s'ajoute dans sa table, avec un libellé français. Hauteur fixe 24 px (`h-6`, bordure comprise), `px-2.5 text-sm font-medium`, `rounded-full`, sur une seule ligne : il tient exactement dans une ligne `text-base`. |
| `PearMascot`   | Logo officiel de la mascotte (`public/logo_small.png`) pour états vides, accueil, fin d'assistant. Proportions conservées, taille ajustable via `className`. Décoratif par défaut ; `title` fournit le texte alternatif si nécessaire. |
| `SaveIndicator`| Sous tout champ enregistré automatiquement (avec le hook `useAutosave` : enregistre peu après la frappe et en quittant le champ) : « Enregistrement… », « Enregistré à 14 h 32 », ou l'erreur en clair. Rien avant la première modification. |
| `ConfirmDialog`| Toute suppression ou action irréversible : titre en question, conséquence en une phrase, bouton d'action nommé (« Désactiver », pas « Confirmer »). |
| `PageShell`    | Gabarit de page (largeur, marges). Posé par `AppLayout`, pas par les pages. |
| `CustomizableGrid` | Onglets de la fiche patient que l'utilisatrice dispose elle-même (« Récapitulatif », « Dossier médical », « Mesures ») : chaque carte est un bloc de la liste blanche `PATIENT_LAYOUTS` de `@vp/types` (largeur S, M, L ou pleine sur une grille de 12 colonnes ; toute la largeur sur téléphone). « Personnaliser » : poignée de déplacement (souris, doigt, clavier), largeur, « Masquer » / « Afficher », « Réinitialiser », « Terminer ». La disposition est enregistrée sur le compte (`useLayout`), la même pour tous les patients ; les allergies ne se masquent jamais. Un nouveau bloc s'ajoute dans `PATIENT_LAYOUTS` et sa copie de l'API. |

Boutons (`components/ui/button.tsx`) :

- `default` (vert plein) : **l'action principale de l'écran, une seule**.
- `outline` ou `secondary` : actions secondaires.
- `ghost` : actions tertiaires, boutons-icônes dans un en-tête.
- `destructive` : seulement dans la fenêtre de confirmation, pas dans la page.
- Toujours un libellé verbe + objet (« Nouveau compte », « Enregistrer la séance »). Icône à gauche facultative.

Tableaux : un seul rythme, dans `components/shared/table/rhythm.ts` (ne pas réécrire les classes à la main).

- En-tête `tableHead` sur le `<thead>` (fond `muted`, `text-sm font-medium text-muted-foreground`) et `headCell` sur chaque `<th>` : 48 px de haut. Flèche de tri et entonnoir collés au libellé (`gap-1`) ; l'en-tête d'une colonne de montants est calé à droite comme ses cellules.
- Cellule `cell` : `px-4 py-3 align-top`, première colonne `pl-6`, dernière `pr-4`. Ligne principale `text-base leading-6` : 24 px, badges et liens compris (un élément de 44 px, avatar ou bouton dans une cellule, prend `-my-2.5` pour tenir sur la ligne). Ligne secondaire `subLine` : `block text-sm leading-5 text-muted-foreground`, sans marge au-dessus. Une ligne à deux niveaux fait donc 68 px, une ligne simple 48 px.
- Colonne d'actions `actionCell` : boutons `size-11` centrés sur la ligne (`align-middle`, sans padding vertical). Les actions d'une ligne sont des boutons visibles (pas un menu `…` caché quand il n'y a que deux actions), ou un menu `…` d'au moins 44 px.
- Pas de largeur imposée aux colonnes (`min-w-[…]`, `w-24`) : elles prennent la taille de leur contenu. Seule une barre de proportion garde une largeur fixe.
- Montants : `formatMoney` / `formatAmount`, un seul format français quelle que soit la devise (« 40,00 € », « −50,00 CHF », vrai signe moins) ; le PDF remet un tiret, absent de ses polices.

Tri et filtres (`components/shared/table/`) : chaque colonne d'un tableau se trie et se filtre.

- `SortableHeader` : l'en-tête est un bouton de 44 px (croissant, décroissant, puis ordre par défaut), avec une flèche et `aria-sort`. Le tri est enregistré sur le compte (`useTableSort`, liste blanche `TABLE_SORT_KEYS` de `@vp/types`) : on le retrouve après une reconnexion.
- `ColumnFilter` : l'entonnoir à côté de l'en-tête ouvre le filtre de la colonne (texte « contient », cases à cocher, période, de… à…). Il est plein quand le filtre est actif. Les filtres ne sont pas enregistrés (`useTableFilters`).
  - Liste de plus de 8 valeurs : un champ « Contient… » au-dessus des cases. Il resserre la liste affichée ; tant que rien n'est coché, il filtre à lui seul (toutes les valeurs qui contiennent le texte, « 2a01:cb15 » garde toutes ces adresses). Dès qu'une case est cochée, seules les valeurs cochées comptent (l'une ou l'autre) et le texte ne sert plus qu'à chercher. Une ligne sous le champ dit lequel des deux s'applique.
  - La fenêtre prend la largeur de son contenu, entre 18 et 28 rem, sans jamais dépasser l'écran (8 px de marge, elle se décale ou s'ouvre au-dessus) ; en hauteur, seule la liste défile, le champ et « Effacer ce filtre » restent visibles. Une valeur trop longue finit par « … » et s'affiche en entier au survol (`title`). Lignes de 44 px pour le doigt. Chasse fixe seulement si la colonne l'utilise déjà dans le tableau (`mono`, adresses IP).
- `TableFiltersBar` au-dessus du tableau (« 2 filtres actifs » + « Réinitialiser les filtres »), `FilteredEmptyRow` quand plus aucune ligne ne correspond : les en-têtes restent affichés.
- Liste paginée : tri et filtres côté API ; un filtre qui peut contenir un nom, un téléphone ou un e-mail part dans le corps d'un `POST …/search`, jamais dans l'adresse. Liste chargée en entier : `useClientTable`.

## 7. Ton des textes

- **Français, vouvoiement**, phrases courtes. Une idée par phrase.
- **Ses mots** : ceux de la feuille de Valérie (« Bilan », « Suivi », « Habitudes et évolution », « Conseils diététiques »), pas de vocabulaire de logiciel (« entité », « enregistrement », « synchroniser », « valider le formulaire »).
- Accents et typographie française : « Paramètres », « Déconnexion », espace insécable avant `:` `?` `!`, apostrophe typographique `’`.
- Boutons : verbe à l'infinitif + objet (« Créer le compte », « Ajouter une mesure »). Pas de « OK », « Valider », « Soumettre ».
- Titres, sous-titres, descriptions d'une phrase et états vides **sans point final** ; seuls les textes de plusieurs phrases gardent leurs points.
- États vides : ce qui manque + ce qu'on peut faire (« Aucun compte ne correspond à cette recherche »).
- Titre de page : il nomme le contexte (« Vendredi 20 novembre », « Patients »), pas de salutation.
- Erreurs : ce qui ne va pas + comment corriger, sans reproche ni code (« L’adresse e-mail n’est pas valide. »). Jamais de message technique brut (`500`, `undefined`).
- Confirmations : la question porte sur l'action (« Désactiver le compte de Marie Dupont ? ») et la conséquence est dite (« Elle ne pourra plus se connecter. »).
- Enregistrement automatique : indicateur discret « Enregistré à 14 h 32 ».
- Dates : « lundi 3 mars », heures « 14 h 30 » ; pas de format technique (`2026-03-03`).

## 8. Mode sombre

Gardé, choisi par l'utilisatrice (bouton soleil/lune de l'en-tête, mémorisé). Il suit la même palette (valeurs § 1). Tester chaque écran migré dans les deux modes.

## 9. Migrer une page

1. Retirer `max-w-*`/`mx-auto` du conteneur racine (le gabarit s'en charge).
2. Remplacer le titre maison par `PageHeader` (avec `area`).
3. Remplacer les cartes locales (`Block`, `Panel`, `InfoCard`, `Section` locale) par `Section`.
4. Remplacer les champs maison par `Field` + `Input`/`Select`/`Textarea`.
5. Remplacer les vides par `EmptyState`, les badges de couleur par `StatusBadge`.
6. Remplacer `text-sm` par `text-base` pour le contenu, `text-xs` par `text-sm` sauf mention technique ; retirer les couleurs Tailwind en dur.
7. Grilles de formulaires et de cartes en `grid-fields` / `grid-cards` (§ 4).
8. Vérifier sur écran tactile simulé (échelle 75 %) à 1366 × 1024 et 1024 × 768 (iPad paysage), 768 × 1024 (portrait), 390 × 844 (iPhone), puis sur ordinateur à 1440 et 1920 px, en clair et en sombre.

La page témoin est `apps/frontend/src/pages/admin/UsersPage.tsx` (et `components/admin/UserFormDialog.tsx`).

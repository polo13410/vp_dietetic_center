# Densité iPad / mobile — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 75 % sur écran tactile, pages pleine largeur (≤ 1920 px), grilles qui coulent, zones de toucher de 44 px.

**Architecture:** CSS d'abord (`globals.css` : échelle, `touch-target`, `grid-fields`, `grid-cards`), puis composants partagés (`PageShell`, `Button`, `Input`, onglets, barre latérale, en-tête), puis conversion des grilles des pages.

**Tech Stack:** React 19, Tailwind 4 (rem), Vitest + Testing Library, Playwright (captures).

**Spec:** `docs/superpowers/specs/2026-12-10-tablet-density-design.md`

## Global Constraints

- Échelle 75 % uniquement sous `@media (pointer: coarse)` ; ordinateur inchangé.
- Zone de toucher ≥ 44 × 44 px sur tactile ; champs ≥ 36 px de haut sur tactile.
- Viewport : `width=device-width, initial-scale=1, maximum-scale=1`.
- Largeur de page unique : `max-w-[120rem]`.
- Ne pas défaire les correctifs iOS de la PR #84 (`AppLayout.tsx`, règles html/body).
- Commits : pas de co-auteur Claude, `[skip ci]` sauf le dernier.

## Review Focus

- Bouton dans un conteneur `overflow-hidden` : la zone de toucher est rognée → retombe à la taille visible, rien ne casse.
- Bouton déjà positionné (`absolute`, fermeture de fenêtre) : `touch-target` ne doit pas lui imposer `relative`.
- Champ touché sur iOS : pas de zoom (viewport) — à vérifier sur l'iPad réel.
- Grille `grid-fields` dans une fenêtre étroite (téléphone) : une colonne, pas de débordement (`min(100%, …)`).
- Texte long (notes, motifs) sur 1920 px : lignes lisibles.

---

### Task 1: Échelle, zone de toucher, grilles (CSS + viewport)

**Files:** Modify `apps/frontend/src/styles/globals.css`, `apps/frontend/index.html`

- [ ] `@media (pointer: coarse) { html { font-size: 75% } }` dans `@layer base`.
- [ ] `@utility touch-target` : `::after` absolu centré, `min-width/min-height: 44px` sous `(pointer: coarse)` uniquement ; le parent n'est mis en `relative` que s'il est `static` (via `:where(.touch-target:not(.absolute,.fixed))`).
- [ ] `@utility grid-fields` / `grid-cards` (valeurs du spec).
- [ ] Viewport mis à jour.

### Task 2: Composants partagés

**Files:** `ui/button.tsx`, `ui/input.tsx`, `ui/select.tsx`, `ui/textarea.tsx`, `ui/tabs.tsx`, `ui/dialog.tsx`, `ui/dropdown-menu.tsx`, `layout/PageShell.tsx` (+ test), `layout/Sidebar.tsx`, `layout/Header.tsx`, `shared/table/SortableHeader.tsx`

- [ ] `touch-target` sur Button, onglets, fermeture de fenêtre, éléments de menu, liens de la barre latérale, en-têtes triables.
- [ ] Champs : `coarse:min-h-9` (variante `coarse` = `@media (pointer: coarse)`).
- [ ] PageShell : une largeur `max-w-[120rem]`, marges resserrées ; test mis à jour.
- [ ] Téléphone : rail masqué sous `sm`, bouton Menu dans l'en-tête.
- [ ] `pnpm --filter @vp/frontend test` vert.

### Task 3: Grilles des pages

**Files:** les grilles `sm:grid-cols-2|3` / `lg:grid-cols-*` de formulaires et listes de cartes (inventaire : `grep -rn "grid-cols" src`).

- [ ] Formulaires → `grid-fields` ; listes de cartes → `grid-cards`. Grilles calculées (`grid-cols-6` + `col-span`, gabarits `[11rem_1fr]`, `CustomizableGrid`) inchangées.
- [ ] Tests verts, typecheck, lint.

### Task 4: Captures, DESIGN.md, PR

- [ ] Captures avant/après (script Playwright, tactile simulé) 1366×1024, 1024×768, 390×844, 1920×1080.
- [ ] DESIGN.md §§ 3–5 mis à jour.
- [ ] Rebase sur `staging` (avec #84 si fusionnée), PR vers `staging`.

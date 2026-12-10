# Densité iPad / mobile et pages qui remplissent la largeur

## Pourquoi

L'app a été conçue sur un écran 32" 4K. Sur iPad en paysage (barre Safari, clavier), tout paraît zoomé et on voit très peu de contenu à la fois. Sur ordinateur, les pages sont bloquées à 1024 px et laissent deux bandes vides ; les tableaux défilent de côté alors qu'il reste de la place.

## Objectifs

- iPad et téléphone : tout à 75 % (texte, marges, composants), même zone de toucher.
- Partout : les pages utilisent la largeur ; les blocs et les champs se placent de gauche à droite entre une largeur mini et maxi, puis passent à la ligne.
- Les tableaux prennent la largeur disponible avant de défiler.

Non-objectifs : dézoomer l'ordinateur (Ctrl − reste à l'utilisateur) ; changer le système de blocs personnalisables de la fiche patient (déjà en fractions de la largeur, il suit la page élargie).

Anti-objectifs : un bouton difficile à toucher ; Safari qui zoome sur un champ ; des lignes de texte de 2000 px.

## Approches considérées

1. **Taille de base du document à 75 % sur écran tactile** (`@media (pointer: coarse)`), Tailwind étant en rem : tout suit. **Retenue.**
2. CSS `zoom` ou `initial-scale` de la balise viewport : casse le focus des champs et les éléments fixes sur iOS. Écartée.
3. Réduire classe par classe (`text-sm`, `p-4`…) : des centaines de modifications, sans garantie de cohérence. Écartée.

Le critère est le type d'écran, pas la largeur : un iPad paysage et un portable font tous deux 1366 px.

## Design

1. **Échelle** — `globals.css` : `html { font-size: 75% }` sous `(pointer: coarse)`. Les points de rupture (`sm`, `lg`…) restent en px réels : une media query en rem se calcule sur la taille du navigateur, pas sur celle de `html`.
2. **Zone de toucher** — une utilité `touch-target` : sur écran tactile, un `::after` invisible centré d'au moins 44 × 44 px. Posée sur `Button`, onglets, liens de la barre latérale, boutons-icônes et en-têtes triables. Champs : hauteur mini 36 px sur tactile.
3. **Zoom de Safari sur les champs** — `maximum-scale=1` dans la balise viewport (iOS garde le pincement ; Android le perd, usage marginal).
4. **Largeur** — `PageShell` : `default` passe de `max-w-5xl` à `max-w-[120rem]` (1920 px) ; `wide` disparaît (une seule largeur). Les textes longs (notes) gardent `max-w-prose` là où ils sont affichés.
5. **Grilles qui coulent** — deux utilités dans `globals.css` :
   - `grid-fields` : `repeat(auto-fill, minmax(min(100%, 15rem), 1fr))` pour les champs d'un formulaire (largeurs égales, alignées d'un groupe à l'autre) ;
   - `grid-cards` : `repeat(auto-fit, minmax(min(100%, 22rem), 1fr))` pour les cartes d'une page (elles s'étirent pour remplir la ligne).
   Elles remplacent les `sm:grid-cols-2 lg:grid-cols-3` des formulaires et des listes de cartes. Les grilles à colonnes calculées (`sm:grid-cols-6` avec `col-span`, `[11rem_1fr]`) restent.
6. **Tableaux** — leurs `min-w-[…rem]` suivent l'échelle ; avec la page élargie ils ne défilent plus sur iPad.
7. **Espacements** — marges de page et de cartes resserrées sur tactile ; sur téléphone (< 640 px), le rail d'icônes disparaît et le bouton « Menu » passe dans l'en-tête.
8. **DESIGN.md** — règles mises à jour (échelle tactile, zone de toucher, largeur unique, grilles qui coulent).

## Laissé au constructeur

Valeurs exactes des mini (15rem / 22rem) et des marges, à ajuster sur captures ; choix des grilles à convertir page par page.

## Vérification

Captures avant / après à 1366 × 1024, 1024 × 768 (paysage iPad, tactile simulé), 390 × 844 (iPhone) et 1920 × 1080 (ordinateur), dans la PR.

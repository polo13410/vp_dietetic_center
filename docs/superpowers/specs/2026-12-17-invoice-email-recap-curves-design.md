# Facture par mail, courbe de l'enfant, IMC et taille au récapitulatif — design

Validé le 2026-12-17. Petit changement : design court.

## Intention

- Envoyer une facture au patient sans recopier son adresse ni rédiger le mail à chaque fois.
- Lever la confusion sur la « Courbe de corpulence » de l'onglet Mesures.
- Voir l'évolution de l'IMC et de la taille depuis le Récapitulatif, pas seulement le poids.

## Approches (mail)

| Approche | Compromis | Choix |
|---|---|---|
| A. Lien Gmail pré-rempli (`mail.google.com/mail/?view=cm…`) dans un nouvel onglet + téléchargement du PDF à glisser dans le mail | Un geste de plus (glisser le PDF) ; aucune autorisation Google nouvelle, aucun coût | **Retenue** |
| B. Brouillon Gmail créé par l'API avec le PDF joint | Pièce jointe déjà en place, mais scope Gmail restreint : nouvelle vérification OAuth + audit de sécurité payant, accès à la boîte mail | Écartée |
| C. Envoi par l'app (SMTP / service d'e-mail) | Nouvelle infra, plus un mail préparé par elle | Écartée |

## 1. « Envoyer par mail »

- Bouton à côté de « Voir » / « Télécharger » partout où une facture **patient** (ou son avoir) apparaît : onglet Factures du dossier (`InvoicesTable`), séance (`SessionInvoice`), fin de séance (`SessionEndDialog`), préparation (`PrepareInvoiceDialog`).
- Au clic : téléchargement du PDF (`downloadInvoicePdf` existant) **et** ouverture d'un nouvel onglet Gmail compose avec :
  - À : e-mail du patient (vide s'il n'en a pas) ;
  - Objet : `Facture n° <numéro>` (`Avoir n° …` pour un avoir) ;
  - Corps : « Bonjour <Prénom>, Veuillez trouver ci-joint la facture de votre séance du <date>. Bien cordialement, <Prénom Nom de la praticienne> » ;
  - `authuser=<son e-mail de connexion>` pour ouvrir le bon compte quand plusieurs sont connectés.
- Toast : « Le PDF est téléchargé : glissez-le dans le mail ».
- Rien de médical dans le mail : seulement « séance », numéro, date.
- Non-objectif : factures d'organismes (pas de champ e-mail sur `Payer`).
- Ouvrir l'onglet **dans le geste du clic** (avant l'`await` du PDF) pour ne pas être bloqué par le bloqueur de pop-up.

## 2. Courbe de l'enfant

La « Courbe de corpulence » est la courbe IMC selon l'âge (seuils IOTF), affichée seulement avant 18 ans (REFONTE § 3.1). Elle est **gardée**, renommée **« IMC de l'enfant selon l'âge »**, description « Courbes de référence IOTF, avant 18 ans ». Changer le titre dans `PATIENT_LAYOUTS` (api et `packages/types`) et dans `MeasuresPanel`, et les tests qui le citent. L'id de bloc `corpulence` ne change pas (les dispositions enregistrées restent valides).

## 3. Récapitulatif : Poids · IMC · Taille

- Le graphique des Chiffres clés (page et panneau) propose les boutons **Poids · IMC · Taille** du `MetricsChart`, une courbe à la fois (échelles trop différentes pour superposer).
- **IMC** : calculé à chaque pesée (déjà fourni par la frise : `figures.bmi`), proposé **seulement à partir de 18 ans** ; avant, c'est la courbe de l'enfant qui fait foi.
- **Taille** : proposée seulement si elle a changé (`heightChanges`, même règle que l'onglet Mesures).
- Les faits marquants restent dessinés sur chaque courbe.

## Laissé au constructeur

- Comment `MetricsChart` reçoit la série IMC (série dérivée vs pseudo-type de mesure).
- Où lire l'e-mail du patient selon l'écran (patient déjà chargé, ou prop).
- Un test par comportement nouveau : URL Gmail construite, boutons du récapitulatif (IMC absent avant 18 ans, Taille absente si constante), nouveau titre.

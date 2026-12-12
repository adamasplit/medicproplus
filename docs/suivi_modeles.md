# Suivi d'Avancement des Modèles Prédictifs

Ce document retrace les choix méthodologiques, les expérimentations effectuées sur les jeux de données et modèles de *MedicPropLus*, ainsi que les décisions d'évolution guidées par les tests réels.

---

## 1. Solubilité Aqueuse (logS)

* **Dataset choisi :** ESOL (Delaney), 1 128 molécules.
* **Variable cible :** Solubilité aqueuse en $\log(\text{mol/L})$ (continue, problème de régression).
* **Descripteurs d'entrée (POM) :** 9 descripteurs physico-chimiques RDKit :
  - `cLogP`, `TPSA`, `MW`, `HBD`, `HBA`, `RotatableBonds`, `AromaticRings`, `Heteroatoms`, `RingCount`.
* **Modèles entraînés :**
  - **Random Forest Regressor :** $R^2 \approx 0.896$ en validation croisée (surpasse la référence de Delaney $R^2 \approx 0.813$).
  - **Ridge Regression :** $R^2 \approx 0.787$ en validation croisée.
* **Bilan :** Résultats très satisfaisants et stables. Le modèle capture bien la solubilité à partir des descripteurs globaux de taille et de polarité.

---

## 2. Toxicité Clinique (ClinTox) : Expérimentation Initiale

### Choix initial du dataset
* **Dataset :** ClinTox (source DeepChem / FDA).
* **Taille :** 1 480 molécules après nettoyage.
* **Variable cible :** `CT_TOX` (variable binaire : 1 = échec en essai clinique pour toxicité, 0 = approuvé ou non toxique en clinique).
* **Modèle retenu :** `RandomForestClassifier` avec pipeline de standardisation (`StandardScaler`).

### Caractéristiques et contraintes
* **Très fort déséquilibre de classes :**
  - 112 molécules toxiques (classe 1) soit **7,57 %**.
  - 1 368 molécules non toxiques (classe 0) soit **92,43 %**.
* **Seuillage forcé :**
  - Pour compenser le déséquilibre et ne pas manquer les molécules toxiques (maximiser le rappel), un seuil de décision abaissé à `threshold = 0.25` a été appliqué à la place du seuil standard de 0.50.

### Tests effectués sur l'application & Résultats obtenus
Des tests ont été menés sur l'interface web avec des molécules usuelles et de référence :
1. **Faux positifs critiques :** Des molécules courantes non toxiques aux doses usuelles (comme l'**Aspirine**) sont catégorisées comme **toxiques** (`valeur = 1.00`).
2. **Indice de confiance faible (< 50 %) :**
   - Sur l'interface, la majorité des prédictions affichent une confiance modérée à faible.
   - Ce phénomène s'explique par un désaccord interne important entre les arbres de la forêt (consensus faible, probabilités oscillant entre 20 % et 35 %).
3. **Comportement imprévisible :** Dès qu'un quart des arbres soupçonne une toxicité, la molécule bascule en "toxique", sans certitude statistique réelle.

### Analyse critique des causes d'échec
* **Insuffisance des 9 descripteurs physico-chimiques globaux :**
  La toxicité biologique n'est pas une simple propriété thermodynamique comme la solubilité. Elle dépend de mécanismes d'action très précis et de groupements chimiques locaux réactifs (**toxicophores** : amines aromatiques, accepteurs de Michael, dérivés nitrés, etc.). 9 descripteurs macroscopiques (masse molaire, LogP, nombre de liaisons rotatives...) ne peuvent pas distinguer une molécule bénigne d'une molécule toxique ayant un gabarit similaire.
* **Complexité de la variable `CT_TOX` :**
  Le critère "échec en essai clinique" regroupe une multitude de toxicités très hétérogènes (hépatotoxicité, cardiotoxicité, toxicité rénale...), ce qui rend l'apprentissage extrêmement bruité pour un échantillon de seulement 112 cas positifs.

---

## 3. Décision d'Évolution : Pivot vers la $\text{DL}_{50}$ (Toxicité Aiguë)

Au vu des résultats non exploitables de ClinTox avec la représentation actuelle, il a été décidé de remplacer ce modèle par un jeu de données de **$\text{DL}_{50}$ (Dose Létale 50 %)**.

### Bénéfices du remplacement :
1. **Passage d'une classification binaire à une régression continue :**
   - Prédire une valeur quantitative continue ($\text{pDL}_{50} = -\log_{10}(\text{mol/kg})$ ou en $\text{mg/kg}$).
   - Élimination des problèmes de seuillage artificiel (`threshold = 0.25`) et du déséquilibre de classes.
2. **Harmonisation de l'architecture :**
   - Réutilisation directe du pipeline de régression déjà éprouvé sur la solubilité (`RandomForestRegressor`).
   - L'indice de confiance en régression (basé sur l'écart-type des prédictions des arbres rapporté à la variance de la cible) est mathématiquement plus robuste et naturel.
3. **Interprétabilité réglementaire (Normes GHS / ONU) :**
   - La valeur prédite permet une classification officielle par seuils de toxicité aiguë :
     - **Catégorie 1** : $\le 5\text{ mg/kg}$ *(Extrêmement toxique)*
     - **Catégorie 2** : $5 - 50\text{ mg/kg}$ *(Très toxique)*
     - **Catégorie 3** : $50 - 300\text{ mg/kg}$ *(Toxique)*
     - **Catégorie 4** : $300 - 2000\text{ mg/kg}$ *(Nocif - ex: Aspirine)*
     - **Catégorie 5 / Non classé** : $> 2000\text{ mg/kg}$ *(Faible toxicité - ex: Paracétamol)*
4. **Volume de données :**
   - Utilisation du jeu de référence **Rat Oral $\text{LD}_{50}$** (Zhu et al. via *Therapeutics Data Commons*), comptant environ **7 400 molécules** (5 fois plus grand que ClinTox).

---

## 4. Mise en Œuvre du Pivot : le Jeu $\text{DL}_{50}$

Notebooks : `dataset_toxicite_dl50.ipynb` puis `modele_toxicite_dl50.ipynb`. Ils remplacent
`dataset_toxicite.ipynb` et `modele_toxicite.ipynb`, conservés comme trace de
l'expérimentation ClinTox.

### Le jeu de données et sa traçabilité
* **Source :** jeu `LD50_Zhu` du *Therapeutics Data Commons*, hébergé sur Harvard Dataverse,
  fichier `4267146`. C'est l'identifiant que la bibliothèque PyTDC utilise elle-même
  (`tdc/metadata.py`) : la source est donc traçable jusqu'au code qui la publie, et le
  notebook la télécharge directement.
* **Taille :** 7 385 lignes à l'origine, **7 342 molécules** après canonisation des SMILES
  et moyennage des doublons. Aucune molécule écartée pour invalidité chimique.
* **Doublons :** 37 molécules mesurées plusieurs fois, désaccord médian de 0,21 unité log,
  4 cas au-delà d'une unité. La dispersion a été examinée **avant** de moyenner, et le
  nombre de mesures est conservé en colonne.
* **Variable cible :** `pDL50` $= -\log_{10}(\text{DL}_{50}$ en mol/kg$)$. Une valeur élevée
  signifie une molécule plus toxique.

### Vérification de l'unité
L'unité n'a pas été prise sur parole. En posant
$\text{DL}_{50}[\text{mg/kg}] = 10^{-Y} \times M \times 1000$, on retrouve les valeurs
publiées : bromoforme 1 147 mg/kg, aspirine 200 mg/kg, paracétamol 1 944 mg/kg. L'hypothèse
est donc confirmée, et c'est elle qui fixe `direction = "lower"` dans les fiches.

Les catégories GHS se répartissent sans classe marginale : 236 / 655 / 1 236 / 2 796 / 2 419
molécules des catégories 1 à 5. À comparer aux 112 cas positifs de ClinTox.

### Découpage : par squelette, et mesure de l'optimisme
Découpage **par squelette de Bemis-Murcko** (1 677 squelettes distincts), 5 874 molécules en
entraînement et 1 468 en test, avec contrôle qu'aucun squelette n'apparaît des deux côtés.
C'est le découpage que TDC recommande pour ce jeu.

Le découpage aléatoire a été calculé aussi, non pour être publié mais pour chiffrer ce qu'il
cache. Pour la même forêt et les mêmes descripteurs :

| Découpage | MAE test | $R^2$ test |
| :--- | :--- | :--- |
| Par squelette | 0,673 | **0,272** |
| Aléatoire | 0,494 | **0,521** |

Le seul changement de découpage double presque le $R^2$ annoncé. C'est la confirmation
chiffrée, sur nos propres données, du soupçon qui pesait sur les scores de solubilité.

### Comparaison des modèles (découpage par squelette, 9 descripteurs)

| Modèle | CV MAE | MAE test | RMSE test | $R^2$ test |
| :--- | :--- | :--- | :--- | :--- |
| Socle (moyenne) | — | 0,830 | — | −0,056 |
| **Random Forest** | **0,515** | **0,673** | **0,915** | **0,272** |
| Gradient Boosting | 0,534 | 0,693 | 0,947 | 0,220 |
| Ridge | 0,631 | 0,711 | 0,926 | 0,255 |
| k plus proches voisins | 0,550 | 0,712 | 0,983 | 0,161 |

Tous battent le socle. Barre de référence : le leaderboard TDC du même jeu s'étale de 0,552
(réseau profond sur graphe moléculaire) à 0,685 en MAE, sur ses propres découpages, donc non
superposable au nôtre — il situe un ordre de grandeur, pas un classement.

Test de **permutation de la cible** : $R^2$ effondré à −0,068. Aucune fuite détectable.

### Décisions d'ingénierie
* **On reste à 9 descripteurs.** `FractionCSP3` et `HeavyAtomCount` ont été testés : ils
  dégradent légèrement le test par squelette (0,686 contre 0,673), étant redondants avec
  `MW` et `RingCount`. Le contrat `features.version = "1"` est donc partagé par les trois
  catégories de plugins.
* **Élagage de la forêt.** `min_samples_leaf = 4` fait passer le fichier de 22 Mo à 7,3 Mo
  pour 0,007 de MAE, soit 1 %. Les 200 arbres sont conservés : l'indice de confiance a
  besoin de leur dispersion.
* **Deux plugins exportés**, pour que le tableau de bord ait deux méthodes à comparer comme
  pour la solubilité : `Toxicity/random_forest_dl50` (MAE 0,680, $R^2$ 0,259) et
  `Toxicity/ridge_dl50` (MAE 0,711, $R^2$ 0,255). Le Gradient Boosting a été écarté malgré
  sa deuxième place à la MAE : troisième modèle à base d'arbres, il n'apporte rien à
  comparer avec la forêt, et sa structure `estimators_` à deux dimensions ne se prête pas au
  calcul de dispersion de l'indice de confiance.
* **Référence du domaine d'applicabilité :** recalculée avec `NearestNeighbors` et non plus
  par diffusion de tableaux, qui demanderait des téraoctets de mémoire à cette taille. La clé
  `y_std` a été ajoutée, celle que le backend attend en régression.

### Tests sur l'application
Molécules de référence, prédiction de la forêt aléatoire :

| Molécule | Prédit | Littérature | Confiance |
| :--- | :--- | :--- | :--- |
| Paracétamol | 1 549 mg/kg | ~1 944 mg/kg | 72 % |
| Aspirine | 458 mg/kg | ~200 mg/kg | 62 % |
| Nicotine | 363 mg/kg | ~50 mg/kg | 65 % |
| Caféine | 1 225 mg/kg | ~192 mg/kg | **35 %** |
| Strychnine | 111 mg/kg | ~16 mg/kg | **32 %** |

**Analyse critique.** Le modèle **sous-estime systématiquement la toxicité des alcaloïdes
neurotoxiques** : caféine, nicotine et strychnine sont tirées vers le gros du jeu, constitué
de produits industriels des catégories 4 et 5. L'erreur atteint un facteur 7 sur la
strychnine. Ce n'est pas un défaut de réglage mais la limite de la représentation : la
toxicité de ces molécules tient à un mécanisme d'action précis, et 9 descripteurs globaux
n'en voient rien — exactement le diagnostic déjà posé sur ClinTox.

**Ce qui a changé malgré tout.** L'indice de confiance tombe précisément sur les molécules
où le modèle se trompe : domaine d'applicabilité à 0,52 et 0,57 pour la strychnine et la
caféine, contre 0,89 à 0,92 pour l'aspirine et le paracétamol. Là où ClinTox affirmait
« toxique » avec une valeur de 1,00 sur l'aspirine sans aucun signal d'alerte, le modèle
$\text{DL}_{50}$ se trompe en annonçant qu'il n'est pas en terrain connu. Le garde-fou
remplit son rôle.

**Conclusion.** Ce modèle sert à **écarter et à hiérarchiser** des candidats, pas à conclure
qu'une molécule est sûre, et c'est ce que les fiches `plugin.toml` annoncent explicitement.
La suite logique est une empreinte structurale (Morgan / ECFP) capable de détecter les
toxicophores : c'est un changement de contrat de descripteurs, donc un
`features.version = "2"` et une entrée à ajouter au catalogue du backend.

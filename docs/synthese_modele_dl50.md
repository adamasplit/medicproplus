# Synthèse — Mise en place du modèle de toxicité aiguë ($\text{pLD}_{50}$)

*Date : 10 décembre 2026*

Ce document résume le travail réalisé pour remplacer le premier modèle de toxicité binaire (`ClinTox`, trop limité et déséquilibré) par un modèle de **régression continue** basé sur la dose létale 50 % orale chez le rat ($\text{LD}_{50}$).

---

## 1. Choix et récupération du nouveau dataset

* **Source :** jeu de référence **Rat Oral $\text{LD}_{50}$** (`LD50_Zhu`, Zhu et al.) récupéré via *Therapeutics Data Commons* (`PyTDC`).
* **Volume :** **7 385 molécules** (soit environ 5 fois plus que ClinTox et ses 1 480 molécules).
* **Variable cible (`pLD50`) :** $-\log_{10}(\text{LD}_{50}\text{ en mol/kg})$, continue :
  * Minimum : `-0.343`
  * Maximum : `10.207`
  * Moyenne : `2.544`
* **Note environnement :** installation de `PyTDC`

---

## 2. Nettoyage et préparation des données (`training/notebooks/dataset_dl50.ipynb`)

Le pipeline de nettoyage suit exactement les mêmes conventions que `dataset_toxicite.ipynb` et `dataset_solubilite.ipynb` :

1. Renommage de la colonne `Drug` en `smiles` et vérification des valeurs manquantes / doublons.
2. Validation chimique de chaque SMILES via `RDKit` (`Chem.MolFromSmiles`) et suppression des entrées invalides.
3. Calcul des **9 descripteurs physico-chimiques (POM)** compatibles avec le catalogue backend (`backend/app/predictions/descriptors.py`) :
   * `cLogP`, `TPSA`, `MW`, `HBD`, `HBA`, `RotatableBonds`, `AromaticRings`, `Heteroatoms`, `RingCount`.
4. Export du jeu propre dans `training/data/ld50_propre_ml.csv` (7 385 lignes, colonnes `smiles`, les 9 descripteurs et `pLD50`).

---

## 3. Entraînement des modèles et export du plugin (`training/notebooks/modele_dl50.ipynb`)

* **Protocole :** séparation aléatoire **80 / 20** (`random_state = 42`), validation croisée `KFold` (5 plis, métrique $R^2$) et comparaison avec une baseline `DummyRegressor`.
* **Modèles comparés :** `Ridge`, `GradientBoostingRegressor`, `RandomForestRegressor` et `KNeighborsRegressor`, chacun intégré dans un `Pipeline` avec `StandardScaler`.
* **Modèle retenu et exporté :** `RandomForestRegressor` (`n_estimators = 250`, `max_depth = 40`, `bootstrap = True`).
  * **Score sur le jeu de test :** $R^2 = \mathbf{0.495}$, $\text{RMSE} = \mathbf{0.672}$.
* **Domaine d’applicabilité et indice de confiance :** génération de `ad_reference.joblib` adapté à la régression (`k = 5`, `d95 = 1.472`, `y_std = 0.962`), permettant le calcul automatique du score de confiance dans `backend/app/predictions/registry.py`.
* **Déploiement du plugin :** création du dossier `plugins/random_forest_dl50/` contenant :
  * `plugin.toml` (propriété `pLD50`, unité `-log10(mol/kg)`, plage `[1.0, 5.0]`, sens `direction = "lower"`)
  * `model.joblib`
  * `ad_reference.joblib`

---

## 4. Comment lire et interpréter une valeur de $\text{pLD}_{50}$

La valeur prédite est exprimée en **$\text{pLD}_{50} = -\log_{10}(\text{LD}_{50}\text{ en mol/kg})$**.

> **Règle de lecture essentielle :**  
> **Plus la valeur de $\text{pLD}_{50}$ est élevée, plus la molécule est toxique** (une plus petite dose suffit à être létale). À l’inverse, **plus la valeur est basse, moins la molécule est toxique** (`direction = "lower"` dans l’interface).

### Conversion en $\text{mg/kg}$ (normes GHS / ONU)

$$\text{LD}_{50}\ (\text{mg/kg}) = 10^{-\text{pLD}_{50}} \times \text{MW} \times 1000$$

Pour une molécule typique ($\text{MW} \approx 300\text{ g/mol}$), voici les ordres de grandeur correspondant aux catégories réglementaires GHS :

| $\text{pLD}_{50}$ (pour ~300 g/mol) | Équivalent $\text{LD}_{50}$ | Catégorie GHS | Interprétation |
| :--- | :--- | :--- | :--- |
| **$> 4.8$** | $\le 5\text{ mg/kg}$ | **Catégorie 1** | Extrêmement toxique (mortel à très faible dose) |
| **$3.8 - 4.8$** | $5 - 50\text{ mg/kg}$ | **Catégorie 2** | Très toxique |
| **$3.0 - 3.8$** | $50 - 300\text{ mg/kg}$ | **Catégorie 3** | Toxique |
| **$2.2 - 3.0$** | $300 - 2000\text{ mg/kg}$ | **Catégorie 4** | Nocif |
| **$< 2.2$** | $> 2000\text{ mg/kg}$ | **Catégorie 5 / Non classé** | Faible toxicité (sûr aux doses usuelles) |

---

## 5. Molécules de test et valeurs attendues

Molécules de référence utilisées pour vérifier le comportement du plugin sur l’interface web (valeurs expérimentales issues de `ld50_propre_ml.csv`, sauf la nicotine hors dataset) :

| Molécule | SMILES | $\text{pLD}_{50}$ attendue | Niveau de toxicité |
| :--- | :--- | :---: | :--- |
| **Éthanol** | `CCO` | **0.81** | Très faible |
| **Paracétamol** | `CC(=O)Nc1ccc(O)cc1` | **1.80** | Faible |
| **Ibuprofène** | `CC(C)Cc1ccc(C(C)C(=O)O)cc1` | **2.51** | Modérée / Nocif |
| **Diazépam** | `CN1C(=O)CN=C(c2ccccc2)c2cc(Cl)ccc21` | **2.91** | Nocif |
| **Aspirine** | `CC(=O)Oc1ccccc1C(=O)O` | **2.96** | Nocif |
| **Caféine** | `Cn1c(=O)c2c(ncn2C)n(C)c1=O` | **3.00** | Toxique (limite Cat. 3) |
| **Nicotine** *(hors dataset)* | `CN1CCC[C@H]1c1cccnc1` | **~3.51** | Très toxique |
| **Strychnine** | `O=C1CC2OCC=C3CN4CCC56c7ccccc7N1C5C2C3CC46` | **5.15** | Extrêmement toxique |
| **Parathion** | `CCOP(=S)(OCC)Oc1ccc([N+](=O)[O-])cc1` | **5.16** | Extrêmement toxique |

---

## 6. Bilan et pistes d’amélioration

* **Ce qui fonctionne :** le modèle constitue une base saine et cohérente (régression continue sans faux positifs aberrants dus au seuillage, domaine d’applicabilité fonctionnel, intégration directe dans le tableau de bord).
* **Limite actuelle :** avec $R^2 = 0.495$ ($\text{RMSE} = 0.672$), les performances restent plafonnées par l’utilisation des seuls **9 descripteurs physico-chimiques globaux**, qui ne capturent pas les groupements toxiques locaux (toxicophores comme les groupements nitrés, organophosphorés, époxydes, etc.).
* **Prochaine piste d’évolution :** enrichir `backend/app/predictions/descriptors.py` avec des fragments RDKit (`rdkit.Chem.Fragments`) ou des empreintes moléculaires (MACCS / Morgan) pour permettre au modèle de mieux distinguer les structures fortement toxiques.

---
title: MedicPropLus
emoji: 🧪
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
short_description: Éditeur de molécules et comparaison de modèles de prédiction
---

# MedicPropLus

Application web pour visualiser et éditer des molécules, lancer des modèles de prédiction dessus et comparer les résultats.

Cahier des charges : [docs/cahier_des_charges_MedicPL.pdf](docs/cahier_des_charges_MedicPL.pdf)

## Lancer le front

```sh
cd frontend
npm install
npm run dev
```

L'interface tourne sur http://localhost:5173. Ses appels `/api/...` sont renvoyés vers le backend sur le port 8000 (proxy dans `vite.config.ts`), il n'y a donc pas d'URL à changer entre le dev et la prod.

## Lancer en un seul service

Pour une démo ou un déploiement, le backend sert lui-même l'interface construite : un seul port, une seule origine, aucun CORS.

```sh
cd frontend && npm run build
cd ../backend && .venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Tout est alors sur http://localhost:8000, API comprise. Le montage est conditionnel : sans `frontend/dist`, l'API démarre seule et c'est Vite qui sert l'interface. `MEDICPL_FRONTEND_DIR` permet de ranger les fichiers ailleurs.

## Arborescence

```
backend/              API Python
  app/molecules/      import/export, validation, valences, coordonnées 2D
  app/predictions/    chargement et lancement des plugins, historique
  app/comparison/     valeurs de référence, écarts entre méthodes, export CSV
  tests/
frontend/             interface web (React + Vite + Tailwind)
  src/molecules/      import, graphe, édition, onglets
  src/predictions/    choix des plugins, avancement, résultats
  src/comparison/     vue côte à côte, graphiques
plugins/              un dossier par grande catégorie de propriété
  LogS/               la solubilité
    ridge_logs/
      plugin.toml     propriétés prédites, unités, plage, descripteurs, version
      model.joblib    les poids du modèle
    random_forest_logs/
  Toxicity/           la toxicité
    random_forest_dl50/
    ridge_dl50/
    random_forest_tox/
training/             notebooks et scripts d'entraînement, jamais déployé
  notebooks/
  data/               datasets, hors git
examples/             molécules de test (SMILES, .sdf, .mol, .mol2)
docs/                 cahier des charges, comptes rendus
```

Pour ajouter un modèle, à voir mais pour l'insant créer un dossier avec une fiche descriptive (a determiner la forme) sur /plugins

## Entraînement des modèles

Notebooks, scripts d'entraînement et datasets vont dans `training/`. Ce dossier ne sera pas déployé (on ne met en ligne que `backend/`, `frontend/` et `plugins/`) et l'appli a 0 contact avec ce chemin.

un entraînement produit un fichier qu'on copie dans le dossier du plugin(poids du modèle)

```sh
cd training
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

Puis choisir `training/.venv` comme noyau du notebook dans VS Code.


## Branches

- `main` : versions livrées, taguées `v1.0`, `v2.0`...
- `dev` : branche de travail


## Versions

- V1 : import, visualisation, édition, plugin RDKit
- V2 : modèles GNN, saisie des données de synthèse
- V3 (à confirmer) : autres méthodes de référence, comparaison avancée, gestion des droits

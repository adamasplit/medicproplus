"""Découverte des plugins de prédiction.

Un plugin est un dossier contenant une fiche `plugin.toml` et un fichier de
poids. Les dossiers sont rangés sous `plugins/` par grande catégorie de
propriété prédite, par exemple `plugins/solubilite/ridge/`. La recherche est
récursive : la profondeur de rangement n'a donc pas besoin d'être connue, et
un plugin posé directement sous `plugins/` reste trouvé. Le cœur applicatif ne connaît aucun modèle : il lit la
fiche, calcule les descripteurs qu'elle déclare et appelle les poids. Ajouter
un modèle revient donc à déposer un dossier, sans toucher au code (objectif O2
du cahier des charges).

Le dossier est relu à chaque demande. C'est volontaire : un plugin déposé ou
retiré est pris en compte sans redémarrer le serveur (exigence F4.7). Les
poids, eux, ne sont chargés qu'une fois et gardés en mémoire.
"""

from __future__ import annotations

import math
import os
try:
    import tomllib
except ModuleNotFoundError:
    import tomli as tomllib
import warnings
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
from rdkit import Chem

from app.predictions import descriptors

PRET = "prêt"

# Les poids déjà chargés, par chemin de fichier.
_MODELES: dict[Path, Any] = {}
_AD_REFS: dict[Path, Any] = {}


def plugins_dir() -> Path:
    """Le dossier des plugins. Surchargeable pour les tests."""
    surcharge = os.environ.get("MEDICPL_PLUGINS_DIR")
    if surcharge:
        return Path(surcharge)
    return Path(__file__).resolve().parents[3] / "plugins"


@dataclass(frozen=True)
class Property:
    """Une propriété prédite, et de quoi l'afficher honnêtement.

    `low` et `high` délimitent la plage souhaitable de la propriété : c'est
    elle qui donne une échelle commune aux axes du radar, puisque des unités
    aussi différentes qu'un log et des mg/kg ne se comparent pas autrement.
    Elle est déclarée par le plugin, donc consultable et discutable, plutôt
    que décidée en silence par l'interface.
    """

    key: str
    label: str
    unit: str
    description: str = ""
    low: float | None = None
    high: float | None = None
    direction: str = "in_range"
    decimals: int = 2
    kind: str = "number"
    classes: list[str] = field(default_factory=list)


def niveau_confiance(score: int) -> str:
    """Le mot qui accompagne un indice de confiance.

    Les seuils vivent ici et nulle part ailleurs : l'agrégation entre
    méthodes doit parler la même langue qu'une méthode isolée.
    """
    if score >= 75:
        return "Élevée"
    if score >= 45:
        return "Modérée"
    return "Faible"


@dataclass(frozen=True)
class PredictionResult:
    value: float
    confidence: int | None = None
    confidence_label: str | None = None
    confidence_details: dict[str, float] | None = None


@dataclass(frozen=True)
class Plugin:
    """Une fiche de plugin, lue mais pas encore chargée."""

    name: str
    version: str
    directory: Path
    status: str
    category: str = ""
    properties: list[Property] = field(default_factory=list)
    feature_names: list[str] = field(default_factory=list)
    feature_version: str = ""
    model_path: Path | None = None
    threshold: float | None = None
    training: dict[str, Any] = field(default_factory=dict)

    @property
    def ready(self) -> bool:
        return self.status == PRET

    def _charger(self):
        """Charge les poids une fois, et vérifie qu'ils attendent bien nos colonnes.

        Un modèle scikit-learn ajusté sur un tableau nommé retient ses noms de
        colonnes. On les compare à la liste déclarée dans la fiche : c'est la
        seule occasion de détecter que l'ordre a changé depuis l'entraînement.
        Sans ce contrôle, le modèle répondrait des valeurs plausibles et
        fausses, sans aucune erreur visible.
        """
        modele = _MODELES.get(self.model_path)
        if modele is not None:
            return modele

        import joblib  # importé tard : seuls les plugins en ont besoin

        modele = joblib.load(self.model_path)

        # Un classifieur ne produit pas un nombre mais une classe. L'afficher
        # comme une valeur continue, et surtout en faire une moyenne entre
        # méthodes, n'aurait aucun sens : on refuse le plugin tant que sa
        # fiche ne le déclare pas.
        if hasattr(modele, "classes_"):
            numeriques = [p.key for p in self.properties if p.kind != "class"]
            if numeriques:
                raise RuntimeError(
                    "le modèle est un classifieur, mais la fiche déclare "
                    f"{', '.join(numeriques)} comme valeur numérique. Ajoutez "
                    'kind = "class" et la liste classes = [...] à la propriété.'
                )

        attendus = getattr(modele, "feature_names_in_", None)
        if attendus is not None and list(attendus) != self.feature_names:
            raise RuntimeError(
                "les descripteurs de la fiche ne correspondent pas à ceux du "
                f"modèle : fiche {self.feature_names}, modèle {list(attendus)}"
            )
        _MODELES[self.model_path] = modele
        return modele

    def _charger_ad_ref(self) -> dict[str, Any] | None:
        """Charge les données du domaine d'applicabilité si présentes."""
        ad_path = self.directory / "ad_reference.joblib"
        if not ad_path.is_file():
            return None
        if ad_path in _AD_REFS:
            return _AD_REFS[ad_path]

        import joblib

        ref = joblib.load(ad_path)
        _AD_REFS[ad_path] = ref
        return ref

    def _calculer_confiance(
        self, modele: Any, valeurs: list[float], proba: float | None = None
    ) -> tuple[int | None, str | None, dict[str, float] | None]:
        """Croise le domaine d'applicabilité et le consensus interne du modèle."""
        ad_ref = self._charger_ad_ref()
        if ad_ref is None:
            return None, None, None

        x_vec = np.array([valeurs], dtype=float)
        if hasattr(modele, "named_steps") and "scaler" in modele.named_steps:
            x_scaled = modele.named_steps["scaler"].transform(x_vec)
            estimateur = modele.named_steps.get("clf") or modele.named_steps.get("reg") or modele[-1]
        else:
            x_scaled = x_vec
            estimateur = modele

        X_train_scaled = ad_ref["X_train_scaled"]
        d95 = ad_ref["d95"]
        k = ad_ref.get("k", 5)

        dists = np.linalg.norm(X_train_scaled - x_scaled[0], axis=1)
        d_new = float(np.sort(dists)[:k].mean())
        score_ad = math.exp(-math.log(2) * (d_new / d95)) if d95 > 0 else 1.0

        score_modele = 1.0
        if hasattr(estimateur, "estimators_"):
            if hasattr(estimateur, "predict_proba"):
                probas_arbres = np.array(
                    [tree.predict_proba(x_scaled)[0, 1] for tree in estimateur.estimators_]
                )
                std_arbres = float(np.std(probas_arbres))
                score_modele = max(0.0, 1.0 - 2.0 * std_arbres)
            else:
                preds_arbres = np.array(
                    [tree.predict(x_scaled)[0] for tree in estimateur.estimators_]
                )
                std_arbres = float(np.std(preds_arbres))
                y_std = ad_ref.get("y_std", 1.0)
                score_modele = math.exp(-math.log(2) * (std_arbres / y_std)) if y_std > 0 else 1.0

        score_global = round(100 * score_ad * score_modele)
        niveau = niveau_confiance(score_global)

        details: dict[str, float] = {
            "domaine_applicabilite": round(score_ad, 3),
            "consensus_modele": round(score_modele, 3),
        }
        if proba is not None:
            details["probabilite"] = round(proba, 4)

        return score_global, niveau, details

    def predict(self, mol: Chem.Mol) -> list[PredictionResult]:
        """Prédit les propriétés déclarées pour une molécule RDKit.

        Les poids sont chargés à la première demande seulement. Une erreur de
        chargement remonte telle quelle : c'est la route qui décidera d'en
        faire un résultat en erreur plutôt qu'un échec global.
        """
        if not self.ready or self.model_path is None:
            raise RuntimeError(self.status)

        modele = self._charger()
        valeurs = descriptors.compute(mol, self.feature_names)

        # On vient de vérifier au chargement que les noms de colonnes du
        # modèle correspondent à la fiche : l'avertissement de scikit-learn
        # sur l'absence de noms n'a donc plus d'objet.
        with warnings.catch_warnings():
            warnings.filterwarnings("ignore", message=".*valid feature names.*")
            proba: float | None = None
            if self.threshold is not None and hasattr(modele, "predict_proba"):
                proba = float(modele.predict_proba([valeurs])[0][1])
                sortie = float(proba >= self.threshold)
            else:
                sortie = modele.predict([valeurs])[0]
            confiance, niveau, details = self._calculer_confiance(modele, valeurs, proba)            
        
        if hasattr(sortie, "__len__"):
            return [PredictionResult(float(v), confiance, niveau, details) for v in sortie]
        return [PredictionResult(float(sortie), confiance, niveau, details)]


def _lire_propriete(bloc: dict[str, Any]) -> Property:
    """Lit une propriété déclarée, en tolérant les champs absents.

    `range = [min, max]` est optionnel : sans lui, la propriété s'affichera
    comme un nombre, mais ne pourra pas figurer sur un axe de radar, faute
    d'échelle de référence.
    """
    plage = bloc.get("range") or []
    low = float(plage[0]) if len(plage) == 2 else None
    high = float(plage[1]) if len(plage) == 2 else None
    return Property(
        key=str(bloc.get("key", "?")),
        label=str(bloc.get("label", bloc.get("key", "?"))),
        unit=str(bloc.get("unit", "")),
        description=str(bloc.get("description", "")),
        low=low,
        high=high,
        direction=str(bloc.get("direction", "in_range")),
        decimals=int(bloc.get("decimals", 2)),
        kind=str(bloc.get("kind", "number")),
        classes=[str(c) for c in bloc.get("classes", [])],
    )


def _categorie(dossier: Path, fiche: dict[str, Any]) -> str:
    """La grande catégorie à laquelle appartient le plugin.

    Le rangement fait foi : le dossier parent sous `plugins/` donne la
    catégorie. Une fiche peut la redéclarer, par exemple pour l'afficher
    accentuée là où un nom de dossier ne l'est pas.
    """
    declaree = fiche.get("category")
    if declaree:
        return str(declaree)
    try:
        parties = dossier.relative_to(plugins_dir()).parts
    except ValueError:
        return ""
    return parties[0] if len(parties) > 1 else ""


def _lire_fiche(chemin: Path) -> Plugin:
    """Lit une fiche et décrit ce qui l'empêche éventuellement de servir.

    Un plugin mal formé n'est pas ignoré en silence : il apparaît dans la
    liste avec le motif de son refus, pour que l'interface puisse l'afficher
    (exigence F4.1).
    """
    dossier = chemin.parent
    nom = dossier.name

    try:
        with chemin.open("rb") as fichier:
            fiche = tomllib.load(fichier)
    except (OSError, tomllib.TOMLDecodeError) as erreur:
        return Plugin(
            name=nom,
            version="?",
            directory=dossier,
            category=_categorie(dossier, {}),
            status=f"fiche illisible : {erreur}",
        )

    nom = str(fiche.get("name", nom))
    version = str(fiche.get("version", "?"))
    categorie = _categorie(dossier, fiche)

    proprietes = [_lire_propriete(bloc) for bloc in fiche.get("properties", [])]

    bloc_features = fiche.get("features", {})
    noms = [str(n) for n in bloc_features.get("descriptors", [])]
    bloc_model = fiche.get("model", {})
    fichier_modele = dossier / str(bloc_model.get("file", "model.joblib"))
    seuil_brut = bloc_model.get("threshold")
    seuil = float(seuil_brut) if seuil_brut is not None else None

    commun = {
        "name": nom,
        "version": version,
        "directory": dossier,
        "category": categorie,
        "properties": proprietes,
        "feature_names": noms,
        "feature_version": str(bloc_features.get("version", "")),
        "model_path": fichier_modele,
        "threshold": seuil,
        "training": dict(fiche.get("training", {})),
    }

    if not proprietes:
        return Plugin(**commun, status="aucune propriété déclarée")
    if not noms:
        return Plugin(**commun, status="aucun descripteur déclaré")

    manquants = descriptors.inconnus(noms)
    if manquants:
        return Plugin(**commun, status=f"descripteurs inconnus : {', '.join(manquants)}")
    if not fichier_modele.is_file():
        return Plugin(**commun, status=f"poids introuvables : {fichier_modele.name}")

    return Plugin(**commun, status=PRET)


def discover() -> list[Plugin]:
    """Toutes les fiches présentes, triées par nom de dossier."""
    racine = plugins_dir()
    if not racine.is_dir():
        return []
    # Récursif, pour que le rangement par catégorie reste libre.
    return [_lire_fiche(chemin) for chemin in sorted(racine.rglob("plugin.toml"))]


def get(name: str) -> Plugin | None:
    """Le plugin portant ce nom, s'il existe."""
    for plugin in discover():
        if plugin.name == name:
            return plugin
    return None

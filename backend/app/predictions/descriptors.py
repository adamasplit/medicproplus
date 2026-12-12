"""Catalogue des descripteurs qu'un plugin peut demander.

Un plugin déclare dans sa fiche la liste des descripteurs dont son modèle a
besoin, et dans quel ordre. Ce module fait la correspondance entre ces noms et
le calcul correspondant. Ajouter un descripteur ici suffit à le rendre
disponible pour tous les plugins, sans toucher au reste.

Chaque entrée porte aussi son libellé et son explication : l'interface doit
pouvoir dire à l'utilisateur ce qu'est un descripteur, pas seulement afficher
un nombre.

L'ordre compte : un modèle scikit-learn reçoit un tableau de nombres, pas un
dictionnaire. Si l'ordre change entre l'entraînement et la prédiction, le
modèle répond des valeurs plausibles et fausses, sans la moindre erreur.
"""

from collections.abc import Callable
from dataclasses import dataclass

from rdkit import Chem
from rdkit.Chem import Descriptors


@dataclass(frozen=True)
class Descriptor:
    key: str
    label: str
    unit: str
    description: str
    compute: Callable[[Chem.Mol], float]


def _d(key: str, label: str, unit: str, description: str, compute) -> tuple[str, Descriptor]:
    return key, Descriptor(key=key, label=label, unit=unit, description=description, compute=compute)


CATALOGUE: dict[str, Descriptor] = dict(
    [
        _d("cLogP", "Lipophilie (cLogP)", "", "Partage entre l'octanol et l'eau, estimé par la méthode de Crippen. Au-delà de 5, la molécule est généralement trop lipophile pour être absorbée correctement.", Descriptors.MolLogP),
        _d("TPSA", "Surface polaire", "Å²", "Somme des surfaces des atomes polaires. Au-delà d'environ 140 Å², le passage des membranes devient difficile.", Descriptors.TPSA),
        _d("MW", "Masse moléculaire", "g/mol", "Masse moyenne de la molécule. La règle de Lipinski place une limite usuelle autour de 500 g/mol.", Descriptors.MolWt),
        _d("ExactMW", "Masse exacte", "g/mol", "Masse monoisotopique, celle que mesure un spectromètre de masse.", Descriptors.ExactMolWt),
        _d("HBD", "Donneurs de liaison H", "", "Nombre de groupes capables de donner un hydrogène à une liaison hydrogène, typiquement les OH et NH.", Descriptors.NumHDonors),
        _d("HBA", "Accepteurs de liaison H", "", "Nombre d'atomes capables d'accepter une liaison hydrogène, principalement les azotes et oxygènes.", Descriptors.NumHAcceptors),
        _d("RotatableBonds", "Liaisons rotatives", "", "Nombre de liaisons simples autour desquelles la molécule peut tourner. Mesure sa souplesse.", Descriptors.NumRotatableBonds),
        _d("AromaticRings", "Cycles aromatiques", "", "Nombre de cycles aromatiques, benzène et apparentés.", Descriptors.NumAromaticRings),
        _d("Heteroatoms", "Hétéroatomes", "", "Nombre d'atomes autres que le carbone et l'hydrogène.", Descriptors.NumHeteroatoms),
        _d("RingCount", "Cycles", "", "Nombre total de cycles, aromatiques ou non.", Descriptors.RingCount),
        _d("FractionCSP3", "Fraction sp³", "", "Part des carbones hybridés sp³, c'est-à-dire tétraédriques. Mesure le caractère tridimensionnel de la molécule.", Descriptors.FractionCSP3),
        _d("HeavyAtomCount", "Atomes lourds", "", "Nombre d'atomes hors hydrogènes.", Descriptors.HeavyAtomCount),
    ]
)


def inconnus(noms: list[str]) -> list[str]:
    """Les noms de descripteurs que ce catalogue ne connaît pas."""
    return [nom for nom in noms if nom not in CATALOGUE]


def compute(mol: Chem.Mol, noms: list[str]) -> list[float]:
    """Calcule les descripteurs demandés, dans l'ordre demandé."""
    return [float(CATALOGUE[nom].compute(mol)) for nom in noms]


def tous(mol: Chem.Mol) -> list[tuple[Descriptor, float]]:
    """Tout le catalogue, calculé pour une molécule."""
    return [(descripteur, float(descripteur.compute(mol))) for descripteur in CATALOGUE.values()]

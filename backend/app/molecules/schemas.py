"""Ce que l'API reçoit et renvoie.

Ces modèles sont le contrat avec le front. Tout changement ici doit être
répercuté dans `frontend/src/molecules/api.ts`.
"""

from typing import Literal

from pydantic import BaseModel

from app.molecules.molecule import BondOrder


class AtomOut(BaseModel):
    """Un atome tel que le front l'affiche.

    Les trois dernières valeurs ne sont pas stockées dans le modèle, elles
    sont recalculées à chaque lecture. Le front n'a donc aucune règle de
    chimie à connaître, et aucune valeur ne peut se désynchroniser du graphe.
    """

    id: int
    element: str
    charge: int
    used_valence: int
    free_valence: int
    implicit_hydrogens: int


class BondOut(BaseModel):
    id: int
    a: int
    b: int
    order: int


class MoleculeOut(BaseModel):
    """L'état complet d'une molécule.

    Chaque opération renvoie cet état entier plutôt qu'un fragment. Le front
    remplace ce qu'il affiche au lieu de fusionner, donc il ne peut pas
    diverger du serveur.
    """

    id: str
    atoms: list[AtomOut]
    bonds: list[BondOut]
    formula: str


class AddAtomIn(BaseModel):
    """Ajout d'un atome, isolé ou directement lié à un atome existant.

    `bonded_to` à None correspond au premier atome qu'on pose sur une
    molécule vide. Sinon, c'est le geste courant de l'éditeur : un clic sur
    un atome existant, et le nouvel atome arrive déjà lié.

    `order` est typé `BondOrder` : pydantic refuse donc un 7 à l'entrée, sans
    qu'on ait une seule ligne de validation à écrire.
    """

    element: str
    # Tant que `free_valence` ne sait pas traiter les charges, l'API les refuse
    # à l'entrée. Sinon un atome chargé entrerait dans la molécule et la
    # rendrait illisible : chaque lecture suivante échouerait sur lui.
    # Redeviendra un `int` le jour où la règle par colonne sera écrite.
    charge: Literal[0] = 0
    bonded_to: int | None = None
    order: BondOrder = BondOrder.SINGLE


class AddBondIn(BaseModel):
    """Liaison entre deux atomes qui existent déjà."""

    a: int
    b: int
    order: BondOrder = BondOrder.SINGLE


class SetBondOrderIn(BaseModel):
    """Remplacement de l'ordre d'une liaison existante."""

    order: BondOrder

class ImportSmilesIn(BaseModel):
    """Saisie d'un code SMILES envoyé par le frontend."""
    smiles: str

class ExportOut(BaseModel):
    """Une molécule sérialisée, prête à être copiée ou enregistrée.

    Le contenu voyage en texte plutôt qu'en fichier : le front décide ensuite
    de l'afficher, de le copier dans le presse-papier ou de le proposer au
    téléchargement, sans aller-retour supplémentaire.
    """

    format: str
    filename: str
    content: str


class DescriptorOut(BaseModel):
    """Un descripteur calculé sur la molécule, avec son explication.

    L'interface doit pouvoir dire ce qu'est chaque nombre affiché, pas
    seulement l'afficher.
    """

    key: str
    label: str
    unit: str
    description: str
    value: float


class SetElementIn(BaseModel):
    """Remplacement de l'élément d'un atome existant."""

    element: str


class AddRingIn(BaseModel):
    """Pose d'un cycle, éventuellement accroché à un atome existant.

    `aromatic` produit un cycle en liaisons alternées : notre modèle ne connaît
    pas de liaison aromatique, c'est RDKit qui la perçoit ensuite.
    """

    size: int = 6
    aromatic: bool = True
    attach_to: int | None = None


class AtomPosition(BaseModel):
    atom_id: int
    x: float
    y: float


class LayoutOut(BaseModel):
    """Une disposition 2D calculée, dans l'unité de RDKit."""

    positions: list[AtomPosition]

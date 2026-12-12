"""Traduction de notre modèle vers RDKit : l'inverse de `rdkit_parser`.

Cette traduction sert deux fois. Les plugins de prédiction ont besoin d'un
objet RDKit pour calculer leurs descripteurs, et l'utilisateur a besoin
d'exporter sa molécule en SMILES ou en fichier. Une seule fonction produit
les deux, donc l'export et la prédiction voient exactement la même molécule.
"""

from rdkit import Chem
from rdkit.Chem import AllChem

from app.molecules.molecule import BondOrder, Molecule, MoleculeError

_ORDRES = {
    BondOrder.SINGLE: Chem.BondType.SINGLE,
    BondOrder.DOUBLE: Chem.BondType.DOUBLE,
    BondOrder.TRIPLE: Chem.BondType.TRIPLE,
}


def to_rdkit(molecule: Molecule) -> Chem.Mol:
    """Construit un objet RDKit à partir de notre graphe.

    Nos liaisons sont en forme de Kekulé, jamais marquées aromatiques :
    c'est la sanitisation de RDKit qui perçoit l'aromaticité, et c'est très
    bien ainsi, elle le fait mieux que nous.

    Lève une MoleculeError si la molécule ne passe pas la sanitisation, par
    exemple parce qu'une valence est intenable une fois les cycles perçus.
    """
    editable = Chem.RWMol()
    index: dict[int, int] = {}

    for atom in molecule.atoms():
        rd_atom = Chem.Atom(atom.element)
        rd_atom.SetFormalCharge(atom.charge)
        index[atom.id] = editable.AddAtom(rd_atom)

    for bond in molecule.bonds():
        editable.AddBond(index[bond.a], index[bond.b], _ORDRES[bond.order])

    mol = editable.GetMol()
    try:
        Chem.SanitizeMol(mol)
    except Chem.MolSanitizeException as erreur:
        raise MoleculeError(f"molécule invalide pour RDKit : {erreur}") from None
    return mol


def to_smiles(molecule: Molecule) -> str:
    """Le SMILES canonique de la molécule."""
    return Chem.MolToSmiles(to_rdkit(molecule))


def to_molblock(molecule: Molecule) -> str:
    """Un bloc MOL, avec des coordonnées 2D calculées.

    Contrairement au SMILES, ce format conserve une disposition : c'est lui
    qu'il faut choisir pour enregistrer un dessin, pas le SMILES.
    """
    mol = to_rdkit(molecule)
    AllChem.Compute2DCoords(mol)
    return Chem.MolToMolBlock(mol)


def layout_2d(molecule: Molecule) -> list[tuple[int, float, float]]:
    """Une disposition 2D lisible, calculée par RDKit (exigence F2.4).

    Importer une molécule ne donne aucune coordonnée : un SMILES décrit un
    graphe, pas un dessin. Sans ce calcul, l'interface doit inventer des
    positions, et des atomes se retrouvent les uns sur les autres. RDKit sait
    placer les cycles et les angles de liaison comme le ferait un chimiste.

    Les coordonnées sont renvoyées telles quelles, dans l'unité de RDKit :
    c'est au front de les ramener à la taille de sa vue, puisque lui seul la
    connaît.
    """
    mol = to_rdkit(molecule)
    AllChem.Compute2DCoords(mol)
    conformation = mol.GetConformer()
    return [
        (atom.id, conformation.GetAtomPosition(rang).x, conformation.GetAtomPosition(rang).y)
        for rang, atom in enumerate(molecule.atoms())
    ]

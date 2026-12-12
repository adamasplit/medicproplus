"""Routes HTTP de l'édition de molécules.

Deux principes :

- chaque opération renvoie l'état complet de la molécule, jamais un fragment ;
- les erreurs de chimie ne sont pas attrapées ici. `MoleculeError` remonte
  jusqu'à `main.py`, qui la traduit en 422. Ça évite un try/except dans
  chaque route et garantit un format d'erreur unique pour le front.
"""

from collections import Counter

from fastapi import APIRouter, HTTPException

from app.molecules.molecule import Molecule
from app.molecules.rdkit_export import layout_2d, to_molblock, to_rdkit, to_smiles
from app.molecules.schemas import (
    AddAtomIn,
    AddBondIn,
    AddRingIn,
    AtomOut,
    AtomPosition,
    BondOut,
    DescriptorOut,
    ExportOut,
    ImportSmilesIn,
    LayoutOut,
    MoleculeOut,
    SetBondOrderIn,
    SetElementIn,
)
from app.molecules.store import store
from app.molecules.rdkit_parser import build_molecule_from_smiles

router = APIRouter(prefix="/api/molecules", tags=["molecules"])


def hill_formula(molecule: Molecule) -> str:
    """Formule brute en notation de Hill.

    Le carbone d'abord, l'hydrogène ensuite, puis le reste par ordre
    alphabétique. L'éthanol donne « C2H6O », une molécule vide donne « ».

    Les hydrogènes implicites comptent : ce ne sont pas des atomes du graphe,
    mais ils font partie de la molécule.
    """
    comptes: Counter[str] = Counter()
    for atom in molecule.atoms():
        comptes[atom.element] += 1
        comptes["H"] += molecule.implicit_hydrogens(atom.id)

    def rang(symbole: str) -> tuple[int, str]:
        if symbole == "C":
            return (0, "")
        if symbole == "H":
            return (1, "")
        return (2, symbole)

    return "".join(
        symbole if comptes[symbole] == 1 else f"{symbole}{comptes[symbole]}"
        for symbole in sorted(comptes, key=rang)
        if comptes[symbole] > 0
    )


def to_schema(molecule_id: str, molecule: Molecule) -> MoleculeOut:
    """Transforme le modèle d'édition en réponse JSON.

    C'est ici que les valeurs dérivées sont calculées : valence utilisée,
    valence libre, hydrogènes implicites, formule. Elles ne sont jamais
    stockées, donc jamais fausses.
    """
    atoms = [
        AtomOut(
            id=atom.id,
            element=atom.element,
            charge=atom.charge,
            used_valence=molecule.used_valence(atom.id),
            free_valence=molecule.free_valence(atom.id),
            implicit_hydrogens=molecule.implicit_hydrogens(atom.id),
        )
        for atom in molecule.atoms()
    ]
    bonds = [
        BondOut(id=bond.id, a=bond.a, b=bond.b, order=int(bond.order))
        for bond in molecule.bonds()
    ]
    return MoleculeOut(
        id=molecule_id,
        atoms=atoms,
        bonds=bonds,
        formula=hill_formula(molecule),
    )


def get_or_404(molecule_id: str) -> Molecule:
    """La molécule, ou une HTTPException 404 si l'identifiant est inconnu.

    `store.get` lève un KeyError ; c'est ici qu'il devient un code HTTP.
    """
    try:
        return store.get(molecule_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Molécule non trouvée")


@router.post("", response_model=MoleculeOut, status_code=201)
def create_molecule() -> MoleculeOut:
    """Crée une molécule vide et renvoie son état."""
    molecule_id, molecule = store.create()
    return to_schema(molecule_id, molecule)


@router.get("/{molecule_id}", response_model=MoleculeOut)
def read_molecule(molecule_id: str) -> MoleculeOut:
    """L'état courant d'une molécule."""
    return to_schema(molecule_id, get_or_404(molecule_id))


@router.post("/{molecule_id}/atoms", response_model=MoleculeOut, status_code=201)
def add_atom(molecule_id: str, payload: AddAtomIn) -> MoleculeOut:
    """Ajoute un atome, isolé ou lié à un atome existant.

    Rien à attraper : si la chimie refuse l'opération, la MoleculeError
    remonte et devient un 422 avec son message et l'atome en cause.
    """
    molecule = get_or_404(molecule_id)
    if payload.bonded_to is None:
        molecule.add_atom(payload.element, charge=payload.charge)
    else:
        molecule.add_atom_bonded_to(
            payload.bonded_to,
            payload.element,
            order=payload.order,
            charge=payload.charge,
        )
    return to_schema(molecule_id, molecule)


@router.post("/{molecule_id}/bonds", response_model=MoleculeOut, status_code=201)
def add_bond(molecule_id: str, payload: AddBondIn) -> MoleculeOut:
    """Relie deux atomes qui existent déjà."""
    molecule = get_or_404(molecule_id)
    molecule.add_bond(payload.a, payload.b, order=payload.order)
    return to_schema(molecule_id, molecule)


@router.delete("/{molecule_id}/atoms/{atom_id}", response_model=MoleculeOut)
def remove_atom(molecule_id: str, atom_id: int) -> MoleculeOut:
    """Retire un atome et toutes ses liaisons."""
    molecule = get_or_404(molecule_id)
    molecule.remove_atom(atom_id)
    return to_schema(molecule_id, molecule)


@router.delete("/{molecule_id}/bonds/{bond_id}", response_model=MoleculeOut)
def remove_bond(molecule_id: str, bond_id: int) -> MoleculeOut:
    """Retire une liaison, les deux atomes restent."""
    molecule = get_or_404(molecule_id)
    molecule.remove_bond(bond_id)
    return to_schema(molecule_id, molecule)


@router.patch("/{molecule_id}/bonds/{bond_id}", response_model=MoleculeOut)
def set_bond_order(molecule_id: str, bond_id: int, payload: SetBondOrderIn) -> MoleculeOut:
    """Remplace une liaison par une autre : simple, double ou triple."""
    molecule = get_or_404(molecule_id)
    molecule.set_bond_order(bond_id, payload.order)
    return to_schema(molecule_id, molecule)


@router.post("/import", response_model=MoleculeOut, status_code=201)
def import_smiles(payload: ImportSmilesIn) -> MoleculeOut:
    """Importe une molécule depuis un code SMILES."""
    try:
        molecule = build_molecule_from_smiles(payload.smiles)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    molecule_id = store.add(molecule)
    return to_schema(molecule_id, molecule)


@router.get("/{molecule_id}/export", response_model=ExportOut)
def export_molecule(molecule_id: str, format: str = "smiles") -> ExportOut:
    """Sérialise la molécule courante (F1.5).

    Deux formats pour deux usages : le SMILES se colle dans un message ou une
    base de données, le bloc MOL conserve une disposition en deux dimensions
    et se relit dans n'importe quel logiciel de chimie.
    """
    molecule = get_or_404(molecule_id)
    if not molecule.atoms():
        raise HTTPException(status_code=422, detail="La molécule est vide.")

    if format == "smiles":
        return ExportOut(
            format=format,
            filename=f"{molecule_id}.smi",
            content=to_smiles(molecule),
        )
    if format == "mol":
        return ExportOut(
            format=format,
            filename=f"{molecule_id}.mol",
            content=to_molblock(molecule),
        )
    raise HTTPException(status_code=422, detail=f"Format inconnu : {format}")


@router.get("/{molecule_id}/descriptors", response_model=list[DescriptorOut])
def molecule_descriptors(molecule_id: str) -> list[DescriptorOut]:
    """Tous les descripteurs calculables de la molécule, avec leur explication.

    Ce sont les mêmes calculs que ceux dont se servent les plugins. Les
    afficher permet à l'utilisateur de voir sur quoi reposent les prédictions,
    et pas seulement leur résultat.
    """
    from app.predictions import descriptors  # import local : évite un cycle

    molecule = get_or_404(molecule_id)
    if not molecule.atoms():
        raise HTTPException(status_code=422, detail="La molécule est vide.")

    mol = to_rdkit(molecule)
    return [
        DescriptorOut(
            key=descripteur.key,
            label=descripteur.label,
            unit=descripteur.unit,
            description=descripteur.description,
            value=valeur,
        )
        for descripteur, valeur in descriptors.tous(mol)
    ]


@router.patch("/{molecule_id}/atoms/{atom_id}", response_model=MoleculeOut)
def set_element(molecule_id: str, atom_id: int, payload: SetElementIn) -> MoleculeOut:
    """Remplace l'élément d'un atome sans toucher à ses liaisons."""
    molecule = get_or_404(molecule_id)
    molecule.set_element(atom_id, payload.element)
    return to_schema(molecule_id, molecule)


@router.post("/{molecule_id}/rings", response_model=MoleculeOut, status_code=201)
def add_ring(molecule_id: str, payload: AddRingIn) -> MoleculeOut:
    """Pose un cycle entier d'un coup, accroché ou non à un atome existant.

    Poser un benzène atome par atome demanderait onze opérations et autant
    d'états intermédiaires. Ici c'est une seule, et elle est tout ou rien.
    """
    molecule = get_or_404(molecule_id)
    molecule.add_ring(payload.size, payload.aromatic, payload.attach_to)
    return to_schema(molecule_id, molecule)


@router.get("/{molecule_id}/layout", response_model=LayoutOut)
def molecule_layout(molecule_id: str) -> LayoutOut:
    """Une disposition 2D calculée pour la molécule (F2.4)."""
    molecule = get_or_404(molecule_id)
    if not molecule.atoms():
        return LayoutOut(positions=[])
    return LayoutOut(
        positions=[
            AtomPosition(atom_id=atom_id, x=x, y=y) for atom_id, x, y in layout_2d(molecule)
        ]
    )

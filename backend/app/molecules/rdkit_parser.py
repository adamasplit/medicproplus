"""Traduction d'un code SMILES en notre modèle via RDKit.

Ce module utilise RDKit pour lire la syntaxe chimique d'un
SMILES, puis extrait les atomes et les liaisons pour les remettre
dans notre modèle.
"""

from rdkit import Chem

from app.molecules.molecule import BondOrder, Molecule


def build_molecule_from_smiles(smiles: str) -> Molecule:
    """Génère une instance de Molecule à partir d'un texte SMILES.

    Lève une ValueError si RDKit rejette la syntaxe du SMILES.
    """
    rdkit_mol = Chem.MolFromSmiles(smiles)
    if rdkit_mol is None:
        raise ValueError(f"SMILES invalide")
    molecule = Molecule()
    Chem.Kekulize(rdkit_mol, clearAromaticFlags=True)
    id_map = {}
    for rd_atom in rdkit_mol.GetAtoms():
        element = rd_atom.GetSymbol()
        charge = rd_atom.GetFormalCharge()
        custom_id = molecule.add_atom(element, charge=charge)
        
        id_map[rd_atom.GetIdx()] = custom_id

    bond_order_mapping = {
        Chem.rdchem.BondType.SINGLE: BondOrder.SINGLE,
        Chem.rdchem.BondType.DOUBLE: BondOrder.DOUBLE,
        Chem.rdchem.BondType.TRIPLE: BondOrder.TRIPLE,
    }

    for rd_bond in rdkit_mol.GetBonds():
        rd_idx_a = rd_bond.GetBeginAtomIdx()
        rd_idx_b = rd_bond.GetEndAtomIdx()
        
        custom_a = id_map[rd_idx_a]
        custom_b = id_map[rd_idx_b]
        
        rd_type = rd_bond.GetBondType()
        order = bond_order_mapping.get(rd_type, BondOrder.SINGLE)
        
        molecule.add_bond(custom_a, custom_b, order=order)

    return molecule
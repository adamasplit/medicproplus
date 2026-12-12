"""
TESTS GENERES PAR CLAUDE(LLM).

Tests du modèle d'édition.

Ils échouent tant que les méthodes à compléter lèvent NotImplementedError.
Pour les lancer, depuis le dossier `backend/` :

    python -m pytest
"""

import pytest

from app.molecules.molecule import BondOrder, Molecule, MoleculeError


def test_molecule_vide():
    mol = Molecule()
    assert mol.atoms() == []
    assert mol.bonds() == []


def test_les_identifiants_sont_distincts():
    mol = Molecule()
    premier = mol.add_atom("C")
    second = mol.add_atom("C")
    assert premier != second
    assert mol.atom(premier).element == "C"
    assert len(mol.atoms()) == 2


def test_element_inconnu_refuse():
    mol = Molecule()
    with pytest.raises(MoleculeError):
        mol.add_atom("Xx")


def test_atome_inconnu_refuse():
    mol = Molecule()
    with pytest.raises(MoleculeError):
        mol.atom(42)


def test_carbone_isole():
    mol = Molecule()
    carbone = mol.add_atom("C")
    assert mol.used_valence(carbone) == 0
    assert mol.free_valence(carbone) == 4
    assert mol.implicit_hydrogens(carbone) == 4  # c'est le méthane


def test_liaison_simple_consomme_une_valence_de_chaque_cote():
    mol = Molecule()
    gauche = mol.add_atom("C")
    droite = mol.add_atom("C")
    mol.add_bond(gauche, droite)
    assert mol.free_valence(gauche) == 3
    assert mol.free_valence(droite) == 3


def test_liaison_double_consomme_deux_valences():
    mol = Molecule()
    gauche = mol.add_atom("C")
    droite = mol.add_atom("C")
    mol.add_bond(gauche, droite, BondOrder.DOUBLE)
    assert mol.used_valence(gauche) == 2
    assert mol.free_valence(gauche) == 2


def test_la_liaison_est_visible_des_deux_cotes():
    mol = Molecule()
    carbone = mol.add_atom("C")
    oxygene = mol.add_atom("O")
    liaison = mol.add_bond(carbone, oxygene)

    assert [bond.id for bond in mol.bonds_of(carbone)] == [liaison]
    assert [bond.id for bond in mol.bonds_of(oxygene)] == [liaison]
    assert [atome.id for atome in mol.neighbors(carbone)] == [oxygene]
    assert mol.bond_between(oxygene, carbone) is not None


def test_refus_de_se_lier_a_soi_meme():
    mol = Molecule()
    carbone = mol.add_atom("C")
    with pytest.raises(MoleculeError):
        mol.add_bond(carbone, carbone)


def test_refus_de_la_liaison_en_double():
    mol = Molecule()
    gauche = mol.add_atom("C")
    droite = mol.add_atom("C")
    mol.add_bond(gauche, droite)
    with pytest.raises(MoleculeError):
        mol.add_bond(droite, gauche)  # dans l'autre sens, c'est la même liaison
    assert len(mol.bonds()) == 1


def test_refus_de_depasser_la_valence():
    mol = Molecule()
    carbone = mol.add_atom("C")
    for _ in range(4):
        mol.add_atom_bonded_to(carbone, "H")
    assert mol.free_valence(carbone) == 0

    with pytest.raises(MoleculeError):
        mol.add_atom_bonded_to(carbone, "H")


def test_un_ajout_refuse_ne_laisse_pas_d_atome_orphelin():
    mol = Molecule()
    carbone = mol.add_atom("C")
    for _ in range(4):
        mol.add_atom_bonded_to(carbone, "H")
    avant = len(mol.atoms())

    with pytest.raises(MoleculeError):
        mol.add_atom_bonded_to(carbone, "O")

    assert len(mol.atoms()) == avant


def test_ajout_lie_cree_l_atome_et_la_liaison():
    mol = Molecule()
    carbone = mol.add_atom("C")
    oxygene = mol.add_atom_bonded_to(carbone, "O", BondOrder.DOUBLE)

    assert mol.atom(oxygene).element == "O"
    assert mol.used_valence(carbone) == 2
    assert mol.free_valence(oxygene) == 0
    assert [atome.id for atome in mol.neighbors(carbone)] == [oxygene]


def test_le_soufre_change_de_palier():
    mol = Molecule()
    soufre = mol.add_atom("S")
    assert mol.free_valence(soufre) == 2  # un thiol porte deux hydrogènes

    mol.add_atom_bonded_to(soufre, "O", BondOrder.DOUBLE)
    assert mol.free_valence(soufre) == 0  # palier 2 atteint

    mol.add_atom_bonded_to(soufre, "C")  # mais le soufre peut monter à 4
    assert mol.used_valence(soufre) == 3
    assert mol.free_valence(soufre) == 1


def test_ethanol_construit_a_la_main():
    """CH3-CH2-OH, sans passer par un format de fichier."""
    mol = Molecule()
    premier = mol.add_atom("C")
    second = mol.add_atom_bonded_to(premier, "C")
    oxygene = mol.add_atom_bonded_to(second, "O")

    assert mol.implicit_hydrogens(premier) == 3
    assert mol.implicit_hydrogens(second) == 2
    assert mol.implicit_hydrogens(oxygene) == 1
    assert len(mol.atoms()) == 3
    assert len(mol.bonds()) == 2


def test_supprimer_une_liaison_libere_la_valence():
    mol = Molecule()
    gauche = mol.add_atom("C")
    droite = mol.add_atom("C")
    liaison = mol.add_bond(gauche, droite, BondOrder.DOUBLE)
    assert mol.free_valence(gauche) == 2

    mol.remove_bond(liaison)
    assert mol.free_valence(gauche) == 4
    assert len(mol.atoms()) == 2
    assert mol.bonds() == []


def test_supprimer_un_atome_emporte_ses_liaisons():
    """Une liaison ne peut pas pendre dans le vide."""
    mol = Molecule()
    centre = mol.add_atom("C")
    premier = mol.add_atom_bonded_to(centre, "O")
    second = mol.add_atom_bonded_to(centre, "N")

    mol.remove_atom(centre)

    assert [atome.id for atome in mol.atoms()] == [premier, second]
    assert mol.bonds() == []
    assert mol.free_valence(premier) == 2  # l'oxygène a tout récupéré
    with pytest.raises(MoleculeError):
        mol.atom(centre)


def test_les_identifiants_ne_sont_pas_reutilises():
    mol = Molecule()
    premier = mol.add_atom("C")
    mol.remove_atom(premier)
    second = mol.add_atom("C")
    assert second != premier


def test_remplacer_une_liaison_par_une_autre():
    mol = Molecule()
    gauche = mol.add_atom("C")
    droite = mol.add_atom("C")
    liaison = mol.add_bond(gauche, droite)

    mol.set_bond_order(liaison, BondOrder.TRIPLE)
    assert mol.bond(liaison).order == BondOrder.TRIPLE
    assert mol.free_valence(gauche) == 1
    assert len(mol.bonds()) == 1  # on remplace, on n'ajoute pas


def test_remplacement_refuse_si_la_valence_ne_suit_pas():
    mol = Molecule()
    oxygene = mol.add_atom("O")
    carbone = mol.add_atom_bonded_to(oxygene, "C")
    liaison = mol.bond_between(oxygene, carbone).id

    with pytest.raises(MoleculeError):
        mol.set_bond_order(liaison, BondOrder.TRIPLE)  # l'oxygène ne monte pas à 3

    assert mol.bond(liaison).order == BondOrder.SINGLE  # rien n'a bougé

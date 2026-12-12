"""Tests de l'API d'édition.

    cd backend && python -m pytest

Aucun serveur à lancer : TestClient appelle l'application directement, en
mémoire. C'est aussi rapide qu'un test unitaire.
"""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def nouvelle_molecule() -> str:
    """Crée une molécule et renvoie son identifiant."""
    reponse = client.post("/api/molecules")
    assert reponse.status_code == 201
    return reponse.json()["id"]


def test_sante():
    reponse = client.get("/api/health")
    assert reponse.status_code == 200
    assert reponse.json() == {"status": "ok"}


def test_creation_d_une_molecule_vide():
    reponse = client.post("/api/molecules")
    assert reponse.status_code == 201
    etat = reponse.json()
    assert etat["atoms"] == []
    assert etat["bonds"] == []
    assert etat["formula"] == ""
    assert isinstance(etat["id"], str)


def test_les_molecules_ont_des_identifiants_distincts():
    assert nouvelle_molecule() != nouvelle_molecule()


def test_molecule_inconnue():
    reponse = client.get("/api/molecules/inexistante")
    assert reponse.status_code == 404


def test_ajout_d_un_atome_isole():
    molecule_id = nouvelle_molecule()
    reponse = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"})
    assert reponse.status_code == 201

    etat = reponse.json()
    assert len(etat["atoms"]) == 1
    carbone = etat["atoms"][0]
    assert carbone["element"] == "C"
    assert carbone["used_valence"] == 0
    assert carbone["implicit_hydrogens"] == 4
    assert etat["formula"] == "CH4"


def test_ajout_d_un_atome_lie():
    molecule_id = nouvelle_molecule()
    carbone = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]

    reponse = client.post(
        f"/api/molecules/{molecule_id}/atoms",
        json={"element": "O", "bonded_to": carbone["id"], "order": 2},
    )
    assert reponse.status_code == 201

    etat = reponse.json()
    assert len(etat["atoms"]) == 2
    assert len(etat["bonds"]) == 1
    assert etat["bonds"][0]["order"] == 2
    assert etat["formula"] == "CH2O"  # le formaldéhyde


def test_liaison_entre_deux_atomes_existants():
    molecule_id = nouvelle_molecule()
    premier = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]
    second = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][1]["id"]

    reponse = client.post(
        f"/api/molecules/{molecule_id}/bonds",
        json={"a": premier, "b": second, "order": 1},
    )
    assert reponse.status_code == 201
    assert reponse.json()["formula"] == "C2H6"  # l'éthane


def test_element_inconnu_refuse():
    molecule_id = nouvelle_molecule()
    reponse = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "Xx"})
    assert reponse.status_code == 422
    assert "Xx" in reponse.json()["detail"]


def test_valence_depassee_refusee():
    molecule_id = nouvelle_molecule()
    carbone = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]
    for _ in range(4):
        client.post(
            f"/api/molecules/{molecule_id}/atoms",
            json={"element": "H", "bonded_to": carbone},
        )

    reponse = client.post(
        f"/api/molecules/{molecule_id}/atoms",
        json={"element": "H", "bonded_to": carbone},
    )
    assert reponse.status_code == 422
    assert reponse.json()["atom_id"] == carbone

    # Et la molécule n'a pas bougé : toujours cinq atomes.
    etat = client.get(f"/api/molecules/{molecule_id}").json()
    assert len(etat["atoms"]) == 5


def test_ordre_de_liaison_invalide_refuse():
    """La validation vient de BondOrder, sans code à écrire dans la route."""
    molecule_id = nouvelle_molecule()
    carbone = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]

    reponse = client.post(
        f"/api/molecules/{molecule_id}/atoms",
        json={"element": "O", "bonded_to": carbone, "order": 7},
    )
    assert reponse.status_code == 422


def test_ethanol_de_bout_en_bout():
    molecule_id = nouvelle_molecule()
    premier = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]
    second = client.post(
        f"/api/molecules/{molecule_id}/atoms",
        json={"element": "C", "bonded_to": premier},
    ).json()["atoms"][1]["id"]
    client.post(
        f"/api/molecules/{molecule_id}/atoms",
        json={"element": "O", "bonded_to": second},
    )

    etat = client.get(f"/api/molecules/{molecule_id}").json()
    assert etat["formula"] == "C2H6O"
    assert len(etat["atoms"]) == 3
    assert len(etat["bonds"]) == 2
    assert [atome["implicit_hydrogens"] for atome in etat["atoms"]] == [3, 2, 1]


def test_suppression_d_un_atome():
    molecule_id = nouvelle_molecule()
    carbone = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]
    client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "O", "bonded_to": carbone})

    reponse = client.delete(f"/api/molecules/{molecule_id}/atoms/{carbone}")
    assert reponse.status_code == 200

    etat = reponse.json()
    assert len(etat["atoms"]) == 1
    assert etat["bonds"] == []
    assert etat["formula"] == "H2O"


def test_suppression_d_une_liaison():
    molecule_id = nouvelle_molecule()
    carbone = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]
    etat = client.post(
        f"/api/molecules/{molecule_id}/atoms", json={"element": "C", "bonded_to": carbone}
    ).json()
    liaison = etat["bonds"][0]["id"]

    reponse = client.delete(f"/api/molecules/{molecule_id}/bonds/{liaison}")
    assert reponse.status_code == 200
    assert reponse.json()["bonds"] == []
    assert len(reponse.json()["atoms"]) == 2


def test_remplacement_de_l_ordre_d_une_liaison():
    molecule_id = nouvelle_molecule()
    carbone = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]
    etat = client.post(
        f"/api/molecules/{molecule_id}/atoms", json={"element": "C", "bonded_to": carbone}
    ).json()
    liaison = etat["bonds"][0]["id"]

    reponse = client.patch(f"/api/molecules/{molecule_id}/bonds/{liaison}", json={"order": 3})
    assert reponse.status_code == 200
    assert reponse.json()["bonds"][0]["order"] == 3
    assert reponse.json()["formula"] == "C2H2"  # l'acétylène


def test_remplacement_refuse_par_la_valence():
    molecule_id = nouvelle_molecule()
    oxygene = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "O"}).json()["atoms"][0]["id"]
    etat = client.post(
        f"/api/molecules/{molecule_id}/atoms", json={"element": "C", "bonded_to": oxygene}
    ).json()
    liaison = etat["bonds"][0]["id"]

    reponse = client.patch(f"/api/molecules/{molecule_id}/bonds/{liaison}", json={"order": 3})
    assert reponse.status_code == 422
    assert reponse.json()["atom_id"] == oxygene


def test_remplacer_l_element_d_un_atome():
    molecule_id = nouvelle_molecule()
    carbone = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]

    reponse = client.patch(
        f"/api/molecules/{molecule_id}/atoms/{carbone}", json={"element": "N"}
    )
    assert reponse.status_code == 200
    assert reponse.json()["atoms"][0]["element"] == "N"
    assert reponse.json()["formula"] == "H3N"  # l'ammoniac


def test_remplacement_refuse_si_les_liaisons_ne_suivent_pas():
    """Un oxygène ne peut pas reprendre un carbone qui porte quatre liaisons."""
    molecule_id = nouvelle_molecule()
    carbone = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]
    for _ in range(4):
        client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "H", "bonded_to": carbone})

    reponse = client.patch(
        f"/api/molecules/{molecule_id}/atoms/{carbone}", json={"element": "O"}
    )
    assert reponse.status_code == 422
    assert reponse.json()["atom_id"] == carbone


def test_poser_un_benzene():
    molecule_id = nouvelle_molecule()
    reponse = client.post(f"/api/molecules/{molecule_id}/rings", json={"size": 6, "aromatic": True})
    assert reponse.status_code == 201

    etat = reponse.json()
    assert etat["formula"] == "C6H6"
    assert len(etat["bonds"]) == 6


def test_accrocher_un_cycle_a_un_atome():
    molecule_id = nouvelle_molecule()
    carbone = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]

    etat = client.post(
        f"/api/molecules/{molecule_id}/rings",
        json={"size": 6, "aromatic": True, "attach_to": carbone},
    ).json()
    assert etat["formula"] == "C7H8"  # le toluène
    assert len(etat["bonds"]) == 7


def test_le_cycle_est_tout_ou_rien():
    """Un cycle refusé ne laisse pas d'atomes orphelins derrière lui."""
    molecule_id = nouvelle_molecule()
    carbone = client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "C"}).json()["atoms"][0]["id"]
    for _ in range(4):
        client.post(f"/api/molecules/{molecule_id}/atoms", json={"element": "H", "bonded_to": carbone})
    avant = len(client.get(f"/api/molecules/{molecule_id}").json()["atoms"])

    reponse = client.post(
        f"/api/molecules/{molecule_id}/rings",
        json={"size": 6, "aromatic": True, "attach_to": carbone},
    )
    assert reponse.status_code == 422
    assert len(client.get(f"/api/molecules/{molecule_id}").json()["atoms"]) == avant


def test_disposition_2d_sans_superposition():
    """Un SMILES ne porte aucune coordonnée : RDKit en calcule une lisible."""
    molecule_id = client.post(
        "/api/molecules/import", json={"smiles": "CC(=O)Oc1ccccc1C(=O)O"}
    ).json()["id"]

    positions = client.get(f"/api/molecules/{molecule_id}/layout").json()["positions"]
    assert len(positions) == 13

    coordonnees = {(round(p["x"], 3), round(p["y"], 3)) for p in positions}
    assert len(coordonnees) == 13  # aucun atome sur un autre

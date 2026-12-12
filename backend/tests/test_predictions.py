"""Tests des plugins de prédiction et de l'export.

    cd backend && python -m pytest

Les plugins sont lus dans un dossier temporaire, désigné par la variable
d'environnement MEDICPL_PLUGINS_DIR. Les tests ne dépendent donc pas des
plugins réellement installés sur la machine.
"""

import joblib
import pytest
from fastapi.testclient import TestClient
from sklearn.linear_model import LinearRegression

from app.main import app

client = TestClient(app)

DESCRIPTEURS = [
    "cLogP",
    "TPSA",
    "MW",
    "HBD",
    "HBA",
    "RotatableBonds",
    "AromaticRings",
    "Heteroatoms",
    "RingCount",
]

FICHE = """
name = "{nom}"
version = "1.0.0"

[model]
file = "model.joblib"
kind = "sklearn.linear_model.LinearRegression"

[[properties]]
key = "logS"
label = "Solubilité aqueuse"
unit = "log(mol/L)"

[features]
version = "1"
descriptors = {descripteurs}

[training]
dataset = "jeu de test"
"""


def ecrire_plugin(dossier, nom="test_rf", descripteurs=None, avec_modele=True):
    """Crée un plugin complet dans un dossier temporaire."""
    descripteurs = DESCRIPTEURS if descripteurs is None else descripteurs
    dossier.mkdir(parents=True, exist_ok=True)
    (dossier / "plugin.toml").write_text(
        FICHE.format(nom=nom, descripteurs=repr(descripteurs).replace("'", '"')),
        encoding="utf-8",
    )
    if avec_modele:
        modele = LinearRegression()
        entrees = [[float(i + j) for j in range(len(descripteurs))] for i in range(5)]
        modele.fit(entrees, [1.0, 2.0, 3.0, 4.0, 5.0])
        joblib.dump(modele, dossier / "model.joblib")
    return dossier


@pytest.fixture
def plugins(tmp_path, monkeypatch):
    """Un dossier de plugins vide, dans lequel chaque test dépose ce qu'il veut."""
    monkeypatch.setenv("MEDICPL_PLUGINS_DIR", str(tmp_path))
    return tmp_path


def molecule_ethanol() -> str:
    """Crée CCO par l'import SMILES et renvoie son identifiant."""
    reponse = client.post("/api/molecules/import", json={"smiles": "CCO"})
    assert reponse.status_code == 201
    return reponse.json()["id"]


def test_aucun_plugin_installe(plugins):
    reponse = client.get("/api/plugins")
    assert reponse.status_code == 200
    assert reponse.json() == []


def test_plugin_valide_est_liste(plugins):
    ecrire_plugin(plugins / "solubilite")

    fiche = client.get("/api/plugins").json()[0]
    assert fiche["name"] == "test_rf"
    assert fiche["ready"] is True
    assert fiche["status"] == "prêt"
    assert fiche["properties"][0]["unit"] == "log(mol/L)"
    assert fiche["descriptors"] == DESCRIPTEURS


def test_plugin_sans_poids_reste_liste_avec_son_motif(plugins):
    """Un plugin cassé ne disparaît pas : l'interface doit pouvoir le dire (F4.1)."""
    ecrire_plugin(plugins / "casse", avec_modele=False)

    fiche = client.get("/api/plugins").json()[0]
    assert fiche["ready"] is False
    assert "poids introuvables" in fiche["status"]


def test_plugin_avec_descripteur_inconnu(plugins):
    ecrire_plugin(plugins / "exotique", descripteurs=["cLogP", "Phlogistique"])

    fiche = client.get("/api/plugins").json()[0]
    assert fiche["ready"] is False
    assert "Phlogistique" in fiche["status"]


def test_prediction_sur_une_molecule(plugins):
    ecrire_plugin(plugins / "solubilite")
    molecule_id = molecule_ethanol()

    reponse = client.post(f"/api/molecules/{molecule_id}/predictions", json={})
    assert reponse.status_code == 200

    rapport = reponse.json()
    assert rapport["molecule_id"] == molecule_id
    assert rapport["formula"] == "C2H6O"

    propriete = rapport["properties"][0]
    assert propriete["key"] == "logS"
    assert propriete["unit"] == "log(mol/L)"
    assert propriete["count"] == 1
    assert isinstance(propriete["mean"], float)
    assert propriete["methods"][0]["plugin"] == "test_rf"
    assert propriete["methods"][0]["error"] is None


def test_un_plugin_casse_n_empeche_pas_les_autres(plugins):
    ecrire_plugin(plugins / "bon", nom="bon")
    ecrire_plugin(plugins / "casse", nom="casse", avec_modele=False)
    molecule_id = molecule_ethanol()

    rapport = client.post(
        f"/api/molecules/{molecule_id}/predictions",
        json={"plugins": ["bon", "casse"]},
    ).json()

    propriete = rapport["properties"][0]
    par_plugin = {m["plugin"]: m for m in propriete["methods"]}
    assert par_plugin["bon"]["value"] is not None
    assert par_plugin["casse"]["value"] is None
    assert "poids introuvables" in par_plugin["casse"]["error"]
    # La moyenne ne tient compte que des méthodes qui ont répondu.
    assert propriete["count"] == 1
    assert propriete["mean"] == par_plugin["bon"]["value"]


def test_plugin_inconnu_refuse(plugins):
    ecrire_plugin(plugins / "solubilite")
    molecule_id = molecule_ethanol()

    reponse = client.post(
        f"/api/molecules/{molecule_id}/predictions", json={"plugins": ["fantome"]}
    )
    assert reponse.status_code == 422
    assert "fantome" in reponse.json()["detail"]


def test_prediction_sur_molecule_vide(plugins):
    ecrire_plugin(plugins / "solubilite")
    molecule_id = client.post("/api/molecules").json()["id"]

    reponse = client.post(f"/api/molecules/{molecule_id}/predictions", json={})
    assert reponse.status_code == 422


def test_export_smiles():
    molecule_id = molecule_ethanol()
    reponse = client.get(f"/api/molecules/{molecule_id}/export?format=smiles")
    assert reponse.status_code == 200
    assert reponse.json()["content"] == "CCO"
    assert reponse.json()["filename"].endswith(".smi")


def test_export_molblock():
    molecule_id = molecule_ethanol()
    contenu = client.get(f"/api/molecules/{molecule_id}/export?format=mol").json()["content"]
    assert "V2000" in contenu  # un bloc MOL, avec ses coordonnées
    assert contenu.count("\n") > 5


def test_export_format_inconnu():
    molecule_id = molecule_ethanol()
    reponse = client.get(f"/api/molecules/{molecule_id}/export?format=pdf")
    assert reponse.status_code == 422


def test_aller_retour_smiles():
    """Importer puis exporter doit rendre la même molécule."""
    depart = "CC(=O)Oc1ccccc1C(=O)O"
    molecule_id = client.post("/api/molecules/import", json={"smiles": depart}).json()["id"]
    arrivee = client.get(f"/api/molecules/{molecule_id}/export").json()["content"]
    assert arrivee == depart


def test_ordre_des_descripteurs_incoherent_est_detecte(plugins):
    """Le piège silencieux : un modèle qui attend un autre ordre de colonnes.

    Sans ce contrôle, le modèle répondrait une valeur parfaitement plausible
    et parfaitement fausse.
    """
    import numpy as np

    dossier = ecrire_plugin(plugins / "decale")
    modele = joblib.load(dossier / "model.joblib")
    modele.feature_names_in_ = np.array(list(reversed(DESCRIPTEURS)), dtype=object)
    joblib.dump(modele, dossier / "model.joblib")

    molecule_id = molecule_ethanol()
    rapport = client.post(f"/api/molecules/{molecule_id}/predictions", json={}).json()

    methode = rapport["properties"][0]["methods"][0]
    assert methode["value"] is None
    assert "ne correspondent pas" in methode["error"]


def test_moyenne_et_dispersion_entre_methodes(plugins):
    """Deux méthodes pour une même propriété : moyenne et étendue."""
    import numpy as np

    for nom, cible in (("methode_a", 1.0), ("methode_b", 3.0)):
        dossier = ecrire_plugin(plugins / nom, nom=nom)
        modele = joblib.load(dossier / "model.joblib")
        # Un modèle qui répond toujours la même valeur, pour un test lisible.
        modele.coef_ = np.zeros_like(modele.coef_)
        modele.intercept_ = cible
        joblib.dump(modele, dossier / "model.joblib")

    molecule_id = molecule_ethanol()
    rapport = client.post(f"/api/molecules/{molecule_id}/predictions", json={}).json()

    propriete = rapport["properties"][0]
    assert propriete["count"] == 2
    assert propriete["mean"] == pytest.approx(2.0)
    assert propriete["minimum"] == pytest.approx(1.0)
    assert propriete["maximum"] == pytest.approx(3.0)
    assert propriete["spread"] == pytest.approx(2.0)
    assert len(propriete["methods"]) == 2


def test_la_plage_de_reference_voyage_avec_la_propriete(plugins):
    """Sans plage déclarée, l'interface ne peut pas placer l'axe du radar."""
    dossier = ecrire_plugin(plugins / "avec_plage")
    fiche = (dossier / "plugin.toml").read_text(encoding="utf-8")
    ajout = [
        'unit = "log(mol/L)"',
        'description = "ce que mesure la propriété"',
        "range = [-6.0, 0.0]",
        'direction = "higher"',
    ]
    fiche = fiche.replace('unit = "log(mol/L)"', "\n".join(ajout))
    (dossier / "plugin.toml").write_text(fiche, encoding="utf-8")

    propriete = client.get("/api/plugins").json()[0]["properties"][0]
    assert propriete["low"] == -6.0
    assert propriete["high"] == 0.0
    assert propriete["direction"] == "higher"
    assert propriete["description"]


def test_descripteurs_de_la_molecule():
    molecule_id = molecule_ethanol()
    descripteurs = client.get(f"/api/molecules/{molecule_id}/descriptors").json()

    par_cle = {d["key"]: d for d in descripteurs}
    assert par_cle["MW"]["value"] == pytest.approx(46.07, abs=0.01)
    assert par_cle["MW"]["unit"] == "g/mol"
    assert par_cle["cLogP"]["description"]  # chaque nombre est expliqué


def test_rangement_par_categorie(plugins):
    """Le dossier parent donne la catégorie, la fiche peut la redéclarer."""
    ecrire_plugin(plugins / "solubilite" / "ridge", nom="ridge")
    dossier = ecrire_plugin(plugins / "toxicite" / "foret", nom="foret")
    fiche = (dossier / "plugin.toml").read_text(encoding="utf-8")
    (dossier / "plugin.toml").write_text(
        fiche.replace('version = "1.0.0"', 'version = "1.0.0"\ncategory = "Toxicité"'),
        encoding="utf-8",
    )

    par_nom = {fiche["name"]: fiche for fiche in client.get("/api/plugins").json()}
    assert par_nom["ridge"]["category"] == "solubilite"
    assert par_nom["foret"]["category"] == "Toxicité"
    assert par_nom["ridge"]["ready"]
    assert par_nom["foret"]["ready"]


def test_un_plugin_sans_categorie_reste_trouve(plugins):
    """Un plugin posé directement sous plugins/ continue de fonctionner."""
    ecrire_plugin(plugins / "isole", nom="isole")

    fiche = client.get("/api/plugins").json()[0]
    assert fiche["name"] == "isole"
    assert fiche["category"] == ""
    assert fiche["ready"]

"""Les molécules ouvertes, gardées en mémoire du serveur.

Décision de cette tranche : le backend détient la vérité. Le front envoie des
opérations et réaffiche la réponse, donc les règles de valence n'existent
qu'à un seul endroit, dans `molecule.py`.

Conséquences assumées pour l'instant : tout disparaît au redémarrage du
serveur, et deux instances de l'API ne partageraient rien. Une vraie base
arrivera quand l'historique des prédictions (F4.6) en aura besoin.
"""

from itertools import count

from app.molecules.molecule import Molecule


class MoleculeStore:
    """Un dictionnaire d'identifiants vers des molécules"""

    def __init__(self) -> None:
        self._molecules: dict[str, Molecule] = {}
        self._next_id = count(1)

    def create(self) -> tuple[str, Molecule]:
        """Crée une molécule vide, la range, et renvoie son identifiant avec elle.

        L'identifiant est une chaîne et pas un entier : il voyage dans une URL,
        et le jour où il deviendra un UUID ou une clé de base de données, le
        front n'aura rien à changer. Quelque chose comme f"m{next(...)}" suffit.
        """
        molecule_id = f"m{next(self._next_id)}"
        molecule = Molecule()
        self._molecules[molecule_id] = molecule
        return molecule_id, molecule

    def get(self, molecule_id: str) -> Molecule:
        """La molécule demandée.

        Lève `KeyError` si l'identifiant est inconnu : c'est la route qui
        décidera d'en faire un 404, parce que le code HTTP est une affaire
        d'API, pas de stockage.
        """
        return self._molecules[molecule_id]


    def add(self, molecule: Molecule) -> str:
        """Range une molécule déjà construite et renvoie son identifiant.

        Sert aux imports : la molécule vient d'ailleurs, mais elle entre dans
        le magasin par la même porte que les autres.
        """
        molecule_id = f"m{next(self._next_id)}"
        self._molecules[molecule_id] = molecule
        return molecule_id


# Instance unique, partagée par toutes les routes.
store = MoleculeStore()

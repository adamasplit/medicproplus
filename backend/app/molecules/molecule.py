"""Modèle d'édition d'une molécule : atomes, liaisons, valences.

Une molécule est un graphe non orienté : les atomes sont les sommets, les
liaisons les arêtes.

1. Chaque atome et chaque liaison reçoit un identifiant stable, jamais
   réutilisé. Supprimer un atome ne renumérote donc rien.
2. `Molecule` est seule propriétaire des données. `Atom` et `Bond` sont des
   données passives : un atome ne connaît ni ses liaisons ni sa molécule.
   Sinon la même information existerait à deux endroits, et les deux
   finiraient par diverger.

Les hydrogènes ne sont pas stockés : ils se déduisent de la valence libre.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum
from itertools import count


class BondOrder(IntEnum):
    """Ordre d'une liaison. (simple, double, triple)

    `IntEnum` et pas un entier nu : le nom documente le code, les valeurs
    impossibles sont refusées dès la construction, et la valeur reste un
    entier, donc `sum()` fonctionne toujours sur des ordres.

    Pas d'« aromatique » ici. Pendant l'édition, un cycle benzénique est
    stocké en liaisons alternées simple/double (forme de Kekulé).
    L'aromaticité sera perçue plus tard, à l'affichage et à l'export.
    """

    SINGLE = 1
    DOUBLE = 2
    TRIPLE = 3


# Valences permises par élément, de la plus petite à la plus grande.
# Un élément à plusieurs valences peut dépasser la première : le soufre vaut 2
# dans un thiol, 4 dans un sulfoxyde, 6 dans un sulfate. (Allez pas me demander je suis pas chimiste.)
VALENCES: dict[str, tuple[int, ...]] = {
    "H": (1,),
    "B": (3,),
    "C": (4,),
    "N": (3,),
    "O": (2,),
    "F": (1,),
    "Si": (4,),
    "P": (3, 5),
    "S": (2, 4, 6),
    "Cl": (1,),
    "Br": (1,),
    "I": (1,),
}


class MoleculeError(Exception):
    """Opération d'édition refusée.

    Porte une raison lisible et, quand c'est pertinent, l'atome en cause.
    L'API en fera un message situé plutôt qu'un échec silencieux (F1.3, F3.4).
    """

    def __init__(self, message: str, atom_id: int | None = None) -> None:
        super().__init__(message)
        self.atom_id = atom_id


@dataclass
class Atom:
    """Un sommet du graphe. L'élément est un symbole présent dans VALENCES."""

    id: int
    element: str
    charge: int = 0


@dataclass
class Bond:
    """Une arête du graphe, entre deux identifiants d'atomes.

    `a` et `b` sont rangés dans l'ordre où la liaison a été créée, mais la
    liaison reste non orientée : A-B et B-A sont la même chose.
    """

    id: int
    a: int
    b: int
    order: BondOrder = BondOrder.SINGLE

    def other(self, atom_id: int) -> int:
        """L'atome situé à l'autre bout de la liaison."""
        if atom_id == self.a:
            return self.b
        if atom_id == self.b:
            return self.a
        raise ValueError(f"l'atome {atom_id} n'est pas une extrémité de cette liaison")


class Molecule:
    """Une molécule en cours d'édition."""

    def __init__(self) -> None:
        self._atoms: dict[int, Atom] = {}
        self._bonds: dict[int, Bond] = {}
        # Index dérivé : pour chaque atome, les identifiants des liaisons qui
        # le touchent. Il n'apporte aucune information nouvelle, il évite de
        # parcourir toutes les liaisons à chaque question.
        self._bonds_of: dict[int, set[int]] = {}
        self._next_atom_id = count(1)
        self._next_bond_id = count(1)

    def atom(self, atom_id: int) -> Atom:
        """L'atome demandé, ou une MoleculeError s'il n'existe pas."""
        try:
            return self._atoms[atom_id]
        except KeyError:
            raise MoleculeError(f"atome {atom_id} inconnu", atom_id) from None

    def bond(self, bond_id: int) -> Bond:
        """La liaison demandée, ou une MoleculeError si elle n'existe pas."""
        try:
            return self._bonds[bond_id]
        except KeyError:
            raise MoleculeError(f"liaison {bond_id} inconnue") from None

    def atoms(self) -> list[Atom]:
        return list(self._atoms.values())

    def bonds(self) -> list[Bond]:
        return list(self._bonds.values())

    def bonds_of(self, atom_id: int) -> list[Bond]:
        """Les liaisons qui touchent cet atome."""
        self.atom(atom_id)
        return [self._bonds[bond_id] for bond_id in sorted(self._bonds_of[atom_id])]

    def neighbors(self, atom_id: int) -> list[Atom]:
        """Les atomes directement liés à celui-ci."""
        return [self.atom(bond.other(atom_id)) for bond in self.bonds_of(atom_id)]

    def bond_between(self, a: int, b: int) -> Bond | None:
        """La liaison entre ces deux atomes, si elle existe."""
        for bond in self.bonds_of(a):
            if bond.other(a) == b:
                return bond
        return None

    def __repr__(self) -> str:
        return f"<Molecule {len(self._atoms)} atomes, {len(self._bonds)} liaisons>"

    def __str__(self) -> str:
        """Représentation textuelle de la molécule, pour le débogage.

        Chaque atome est sur une ligne, suivi de ses voisins et des ordres de
        liaison. Les atomes sont triés par identifiant, les voisins aussi.
        """
        lines = []
        for atom in sorted(self._atoms.values(), key=lambda a: a.id):
            neighbors = sorted(
                (bond.other(atom.id), bond.order) for bond in self.bonds_of(atom.id)
            )
            neighbor_strs = [f"{n_id}({order.name})" for n_id, order in neighbors]
            line = f"{atom.id}: {atom.element} -> {', '.join(neighbor_strs)}"
            lines.append(line)
        return "\n".join(lines)

    def add_atom(self, element: str, charge: int = 0) -> int:
        """Ajoute un atome isolé et renvoie son identifiant.

        1. refuser un élément absent de VALENCES, avec une MoleculeError ;
        2. prendre l'identifiant suivant avec `next(self._next_atom_id)` ;
        3. ranger l'Atom dans `self._atoms` ;
        4. créer son entrée vide dans `self._bonds_of`, sinon `bonds_of()`
           plantera sur un atome qui n'a pas encore de liaison.
        """
        if element not in VALENCES:
            raise MoleculeError(f"Élément '{element}' inconnu.")
        atom_id = next(self._next_atom_id)
        self._atoms[atom_id] = Atom(id=atom_id, element=element, charge=charge)
        self._bonds_of[atom_id] = set()
        return atom_id

    def used_valence(self, atom_id: int) -> int:
        """Somme des ordres des liaisons de l'atome.

        Un carbone portant une double et une simple en utilise 3. Les
        BondOrder sont des entiers, donc `sum()` fonctionne directement.
        """
        return sum(bond.order for bond in self.bonds_of(atom_id))

    def free_valence(self, atom_id: int) -> int:
        """Combien de liaisons simples de plus l'atome porte sans changer de palier.

        Sert à compter les hydrogènes implicites et à signaler les anomalies
        de valence pendant l'édition (F3.4).

        1. calculer la valence utilisée ;
        2. prendre la valence de référence : la plus petite valeur de
           VALENCES[element] qui soit supérieure ou égale à cette somme. Pour
           un soufre nu c'est 2, pour un soufre qui porte déjà 3 liaisons
           c'est 4 ;
        3. renvoyer la différence, et 0 si l'atome dépasse déjà la plus
           grande valence permise.

        Les charges ne sont pas gérées : la règle dépend de la colonne du
        tableau périodique, un azote chargé + accepte 4 liaisons tandis qu'un
        carbone chargé n'en accepte que 3. Lève une MoleculeError si la charge
        n'est pas nulle, on s'en occupera plus tard.
        """
        atom = self.atom(atom_id)
        if atom.charge != 0:
            raise MoleculeError("Revenez plus tard en vrai")
        used = self.used_valence(atom_id)
        allowed_valences = VALENCES[atom.element]
        for valence in allowed_valences:
            if valence >= used:
                return valence - used
        return 0

    def implicit_hydrogens(self, atom_id: int) -> int:
        """Hydrogènes implicites de l'atome.

        Sur des atomes neutres, c'est exactement la valence libre. La méthode
        existe quand même : le jour où les charges arriveront, les deux
        notions se sépareront et le reste du code appellera déjà la bonne.
        """
        return self.free_valence(atom_id)

    def add_bond(self, a: int, b: int, order: BondOrder = BondOrder.SINGLE) -> int:
        """Relie deux atomes existants et renvoie l'identifiant de la liaison.

        Toutes les vérifications d'abord, la modification ensuite : si une
        vérification échoue, la molécule ne doit pas avoir bougé d'un pouce.

        1. les deux atomes existent (`self.atom()` s'en charge) ;
        2. `a != b`, un atome ne se lie pas à lui-même ;
        3. aucune liaison n'existe déjà entre eux, dans un sens comme dans
           l'autre (changer l'ordre d'une liaison existante sera une autre
           opération) ;
        4. les deux atomes peuvent encaisser `order` liaisons de plus. Attention,
           ce n'est pas `free_valence()` : il faut comparer `used_valence + order`
           à la **plus grande** valence permise de l'élément. C'est ce qui
           autorise un soufre à passer de 2 à 4 quand on lui ajoute un oxygène ;
        5. créer la Bond, la ranger dans `self._bonds`, et l'inscrire dans
           `self._bonds_of` des **deux** atomes.
        """
        atom_a = self.atom(a)
        atom_b = self.atom(b)
        if a== b:
            raise MoleculeError("Un atome ne peut pas se lier à lui-même", a)
        if self.bond_between(a, b) is not None:
            raise MoleculeError("La liaison existe déjà", a)
        max_valence_a = VALENCES[atom_a.element][-1]
        if self.used_valence(a) + order > max_valence_a:
            raise MoleculeError(f"La valence max est dépassée pour l'atome {atom_a.element}", a)
        max_valence_b = VALENCES[atom_b.element][-1]
        if self.used_valence(b) + order > max_valence_b:
            raise MoleculeError(f"La valence max est dépassée pour l'atome {atom_b.element}", b)
        bond_id = next(self._next_bond_id)
        self._bonds[bond_id] = Bond(id=bond_id, a=a, b=b, order=order)
        self._bonds_of[a].add(bond_id)
        self._bonds_of[b].add(bond_id)
        return bond_id

    def add_atom_bonded_to(
        self,
        atom_id: int,
        element: str,
        order: BondOrder = BondOrder.SINGLE,
        charge: int = 0,
    ) -> int:
        """Ajoute un atome déjà lié à un atome existant, et renvoie son identifiant.

        C'est le geste de l'éditeur : clic sur un atome, choix d'un élément.

        Le piège : si la liaison est refusée parce que l'atome d'ancrage est
        saturé, le nouvel atome ne doit pas rester dans la molécule. Vérifie
        donc ce qui peut l'être avant de créer quoi que ce soit, ou retire
        l'atome si `add_bond` lève. Un test vérifie ce point précis.
        """
        new_atom_id = self.add_atom(element, charge=charge)
        try:
            self.add_bond(atom_id, new_atom_id, order=order)
        except MoleculeError as err:
            del self._atoms[new_atom_id]
            del self._bonds_of[new_atom_id]
            raise err
        return new_atom_id

    def remove_bond(self, bond_id: int) -> None:
        """Retire une liaison. Les deux atomes restent, leur valence se libère."""
        bond = self.bond(bond_id)
        self._bonds_of[bond.a].discard(bond_id)
        self._bonds_of[bond.b].discard(bond_id)
        del self._bonds[bond_id]

    def remove_atom(self, atom_id: int) -> None:
        """Retire un atome et toutes les liaisons qui le touchent.

        Une liaison ne peut pas pendre dans le vide : retirer l'atome retire
        donc ses liaisons, et les voisins récupèrent la valence correspondante.

        L'identifiant n'est jamais réutilisé, le compteur ne revient pas en
        arrière. C'est ce qui permet à l'interface de garder les positions des
        autres atomes sans rien recalculer.
        """
        self.atom(atom_id)
        for bond in self.bonds_of(atom_id):
            self.remove_bond(bond.id)
        del self._bonds_of[atom_id]
        del self._atoms[atom_id]

    def set_bond_order(self, bond_id: int, order: BondOrder) -> None:
        """Change l'ordre d'une liaison existante.

        Passer de simple à triple consomme deux valences de plus de chaque
        côté : on vérifie avant de modifier, et on compare en retirant d'abord
        l'ordre actuel, sinon la liaison se compterait deux fois.
        """
        bond = self.bond(bond_id)
        if bond.order == order:
            return

        for atom_id in (bond.a, bond.b):
            atom = self.atom(atom_id)
            apres = self.used_valence(atom_id) - bond.order + order
            if apres > VALENCES[atom.element][-1]:
                raise MoleculeError(
                    f"La valence max est dépassée pour l'atome {atom.element}", atom_id
                )

        bond.order = order

    def set_element(self, atom_id: int, element: str) -> None:
        """Remplace l'élément d'un atome, en gardant ses liaisons.

        Le geste courant de l'éditeur : on a posé un carbone, on voulait un
        azote. Les liaisons existantes restent, donc le nouvel élément doit
        pouvoir les porter : un oxygène ne reprendra pas un atome qui porte
        déjà quatre liaisons.
        """
        atom = self.atom(atom_id)
        if element not in VALENCES:
            raise MoleculeError(f"Élément '{element}' inconnu.", atom_id)
        if element == atom.element:
            return

        utilisee = self.used_valence(atom_id)
        if utilisee > VALENCES[element][-1]:
            raise MoleculeError(
                f"{element} ne peut pas porter les {utilisee} valences déjà "
                f"engagées sur cet atome.",
                atom_id,
            )
        atom.element = element

    def add_ring(self, size: int, aromatic: bool, attach_to: int | None = None) -> list[int]:
        """Pose un cycle, éventuellement accroché à un atome existant.

        Les cycles aromatiques sont stockés en forme de Kekulé, c'est-à-dire
        en liaisons simples et doubles alternées : notre modèle d'édition ne
        connaît pas de liaison « aromatique », c'est RDKit qui la percevra au
        moment de l'export et de la prédiction.
        """
        if size < 3:
            raise MoleculeError("Un cycle compte au moins trois atomes.")
        if aromatic and size % 2 != 0:
            raise MoleculeError("Un cycle aromatique alterné demande un nombre pair d'atomes.")

        if attach_to is not None:
            self.atom(attach_to)

        cycle = [self.add_atom("C") for _ in range(size)]
        try:
            for rang in range(size):
                ordre = (
                    BondOrder.DOUBLE if aromatic and rang % 2 == 1 else BondOrder.SINGLE
                )
                self.add_bond(cycle[rang], cycle[(rang + 1) % size], order=ordre)
            if attach_to is not None:
                self.add_bond(attach_to, cycle[0])
        except MoleculeError:
            # Un cycle à moitié posé ne doit pas rester : on défait tout.
            for atom_id in cycle:
                if atom_id in self._atoms:
                    self.remove_atom(atom_id)
            raise
        return cycle

"""Contrat de l'API des plugins de prédiction."""

from typing import Any

from pydantic import BaseModel


class PropertyOut(BaseModel):
    """Une propriété déclarée par un plugin, avec de quoi l'expliquer.

    `low` et `high` donnent la plage souhaitable, celle qui sert d'échelle aux
    axes du radar. Sans elle, la propriété s'affiche en chiffre mais ne peut
    pas rejoindre le graphique, faute de référence.
    """

    key: str
    label: str
    unit: str
    description: str = ""
    low: float | None = None
    high: float | None = None
    direction: str = "in_range"
    decimals: int = 2
    kind: str = "number"
    classes: list[str] = []


class PluginOut(BaseModel):
    """Une fiche de plugin telle que l'interface l'affiche (F4.1).

    `status` vaut « prêt », ou le motif qui empêche le plugin de servir. Un
    plugin en erreur reste listé : le cacher reviendrait à faire disparaître
    un modèle sans le dire.
    """

    name: str
    version: str
    category: str = ""
    status: str
    ready: bool
    properties: list[PropertyOut]
    descriptors: list[str]
    feature_version: str
    training: dict[str, Any]


class PredictionRequest(BaseModel):
    """Les plugins à exécuter. Vide ou absent signifie « tous ceux qui sont prêts »."""

    plugins: list[str] | None = None


class MethodValue(BaseModel):
    """Ce qu'une méthode donnée a répondu pour une propriété.

    `label` n'est rempli que pour une propriété de type classe : c'est le nom
    lisible de la classe prédite, pas un nombre à moyenner.
    """

    plugin: str
    version: str
    value: float | None = None
    label: str | None = None
    confidence: int | None = None
    confidence_label: str | None = None
    confidence_details: dict[str, float] | None = None
    error: str | None = None


class Vote(BaseModel):
    """Combien de méthodes se sont prononcées pour une classe donnée."""

    label: str
    count: int


class PropertyReport(BaseModel):
    """Une propriété, vue par toutes les méthodes qui savent la prédire.

    La moyenne est la valeur mise en avant, mais l'étendue entre méthodes
    voyage avec elle : tant qu'aucun modèle ne fournit d'intervalle de
    confiance, le désaccord entre méthodes est la meilleure mesure
    d'incertitude disponible, et il occupera la même place à l'écran le jour
    où les vrais intervalles arriveront.
    """

    key: str
    label: str
    unit: str
    description: str = ""
    low: float | None = None
    high: float | None = None
    direction: str = "in_range"
    decimals: int = 2
    kind: str = "number"
    classes: list[str] = []

    mean: float | None = None
    minimum: float | None = None
    maximum: float | None = None
    spread: float | None = None
    count: int = 0
    # La confiance retenue est la plus basse des méthodes : une valeur n'est
    # pas plus sûre que le maillon le plus faible qui a servi à la produire.
    confidence: int | None = None
    confidence_label: str | None = None
    warning: str | None = None
    votes: list[Vote] = []
    methods: list[MethodValue] = []


class PredictionReport(BaseModel):
    """Le résultat complet d'une campagne de prédiction sur une molécule."""

    molecule_id: str
    formula: str
    properties: list[PropertyReport]

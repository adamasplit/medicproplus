"""Routes HTTP des plugins de prédiction."""

from collections import Counter
from statistics import fmean

from fastapi import APIRouter, HTTPException

from app.molecules.rdkit_export import to_rdkit
from app.molecules.routes import get_or_404, hill_formula
from app.predictions import registry
from app.predictions.schemas import (
    MethodValue,
    PluginOut,
    PredictionReport,
    PredictionRequest,
    PropertyOut,
    PropertyReport,
    Vote,
)

router = APIRouter(prefix="/api", tags=["predictions"])


def _propriete(propriete: registry.Property) -> PropertyOut:
    return PropertyOut(
        key=propriete.key,
        label=propriete.label,
        unit=propriete.unit,
        description=propriete.description,
        low=propriete.low,
        high=propriete.high,
        direction=propriete.direction,
        decimals=propriete.decimals,
        kind=propriete.kind,
        classes=propriete.classes,
    )


def _fiche(plugin: registry.Plugin) -> PluginOut:
    return PluginOut(
        name=plugin.name,
        version=plugin.version,
        category=plugin.category,
        status=plugin.status,
        ready=plugin.ready,
        properties=[_propriete(p) for p in plugin.properties],
        descriptors=plugin.feature_names,
        feature_version=plugin.feature_version,
        training=plugin.training,
    )


@router.get("/plugins", response_model=list[PluginOut])
def list_plugins() -> list[PluginOut]:
    """Les plugins installés, prêts ou non, avec les propriétés qu'ils couvrent."""
    return [_fiche(plugin) for plugin in registry.discover()]


@router.post("/molecules/{molecule_id}/predictions", response_model=PredictionReport)
def run_predictions(molecule_id: str, payload: PredictionRequest) -> PredictionReport:
    """Exécute les plugins demandés et agrège leurs réponses par propriété.

    Sans liste explicite, tous les plugins prêts sont lancés. Un plugin qui
    échoue produit une méthode en erreur et n'interrompt pas les autres : six
    méthodes dont une casse valent mieux qu'aucun résultat.
    """
    molecule = get_or_404(molecule_id)
    if not molecule.atoms():
        raise HTTPException(status_code=422, detail="La molécule est vide.")

    # Une MoleculeError remonte vers main.py, qui en fait un 422 : si la
    # molécule n'est pas interprétable, aucun plugin ne peut rien en dire.
    mol = to_rdkit(molecule)

    disponibles = registry.discover()
    demandes = payload.plugins
    if demandes is None:
        choisis = [plugin for plugin in disponibles if plugin.ready]
    else:
        connus = {plugin.name: plugin for plugin in disponibles}
        absents = [nom for nom in demandes if nom not in connus]
        if absents:
            # Demander un plugin qui n'existe pas est une erreur de l'appelant,
            # pas un résultat vide : on le dit plutôt que de renvoyer une liste
            # vide qu'il interpréterait comme « aucune prédiction ».
            raise HTTPException(
                status_code=422, detail=f"plugin inconnu : {', '.join(absents)}"
            )
        choisis = [connus[nom] for nom in demandes]

    # Les propriétés gardent l'ordre de leur première apparition, pour que les
    # axes du radar ne se réorganisent pas d'une exécution à l'autre.
    declarations: dict[str, registry.Property] = {}
    mesures: dict[str, list[MethodValue]] = {}
    unites: dict[str, set[str]] = {}

    for plugin in choisis:
        valeurs, motif = _executer(plugin, mol)
        for rang, propriete in enumerate(plugin.properties):
            connue = declarations.get(propriete.key)
            declarations[propriete.key] = _fusionner(connue, propriete) if connue else propriete
            unites.setdefault(propriete.key, set()).add(propriete.unit)
            resultat = None if motif else valeurs[rang]
            mesures.setdefault(propriete.key, []).append(
                MethodValue(
                    plugin=plugin.name,
                    version=plugin.version,
                    value=None if resultat is None else resultat.value,
                    confidence=None if resultat is None else resultat.confidence,
                    confidence_label=None if resultat is None else resultat.confidence_label,
                    confidence_details=None if resultat is None else resultat.confidence_details,
                    error=motif,
                )
            )

    return PredictionReport(
        molecule_id=molecule_id,
        formula=hill_formula(molecule),
        properties=[
            _agreger(declarations[cle], mesures[cle], unites[cle]) for cle in declarations
        ],
    )


def _fusionner(connue: registry.Property, autre: registry.Property) -> registry.Property:
    """Complète une déclaration avec ce que l'autre apporte en plus.

    Deux plugins peuvent décrire la même propriété avec des fiches inégales :
    l'un donne la plage et l'explication, l'autre se contente du minimum. On
    garde la plus informative des deux plutôt que la première rencontrée, pour
    qu'un plugin incomplet ne prive pas la propriété de son échelle.
    """
    return registry.Property(
        key=connue.key,
        label=connue.label or autre.label,
        unit=connue.unit or autre.unit,
        description=connue.description or autre.description,
        low=connue.low if connue.low is not None else autre.low,
        high=connue.high if connue.high is not None else autre.high,
        direction=(
            autre.direction
            if connue.direction == "in_range" and autre.direction != "in_range"
            else connue.direction
        ),
        decimals=connue.decimals,
        kind="class" if "class" in (connue.kind, autre.kind) else connue.kind,
        classes=connue.classes or autre.classes,
    )


def _etiquette(propriete: registry.Property, valeur: float) -> str:
    """Le nom lisible de la classe prédite, à partir de son indice."""
    index = int(round(valeur))
    if 0 <= index < len(propriete.classes):
        return propriete.classes[index]
    return str(index)


def _executer(
    plugin: registry.Plugin, mol
) -> tuple[list[registry.PredictionResult], str | None]:
    """Fait tourner un plugin. Renvoie ses valeurs, ou le motif de son échec."""
    if not plugin.ready:
        return [], plugin.status
    try:
        valeurs = plugin.predict(mol)
    except Exception as erreur:  # un plugin tiers ne doit pas tuer la requête
        return [], str(erreur) or type(erreur).__name__
    if len(valeurs) != len(plugin.properties):
        return [], (
            f"le modèle a renvoyé {len(valeurs)} valeur(s) pour "
            f"{len(plugin.properties)} propriété(s) déclarée(s)"
        )
    return valeurs, None


def _agreger(
    propriete: registry.Property, methodes: list[MethodValue], unites: set[str]
) -> PropertyReport:
    """Résume une propriété à partir de toutes les méthodes qui l'ont prédite."""
    valeurs = [m.value for m in methodes if m.value is not None]

    # Une valeur n'est pas plus sûre que la méthode la moins sûre qui l'a
    # produite : on retient donc le minimum, pas une moyenne qui diluerait un
    # modèle en difficulté derrière un modèle à l'aise.
    confiances = [m.confidence for m in methodes if m.confidence is not None]
    confiance = min(confiances) if confiances else None
    niveau = registry.niveau_confiance(confiance) if confiance is not None else None

    if propriete.kind == "class":
        # Une classe ne se moyenne pas : on compte les voix.
        etiquetees = [
            m.model_copy(update={"label": _etiquette(propriete, m.value)})
            if m.value is not None
            else m
            for m in methodes
        ]
        comptes = Counter(m.label for m in etiquetees if m.label is not None)
        return PropertyReport(
            key=propriete.key,
            label=propriete.label,
            unit=propriete.unit,
            description=propriete.description,
            direction=propriete.direction,
            decimals=propriete.decimals,
            kind=propriete.kind,
            classes=propriete.classes,
            count=len(valeurs),
            confidence=confiance,
            confidence_label=niveau,
            votes=[Vote(label=nom, count=n) for nom, n in comptes.most_common()],
            methods=etiquetees,
        )

    avertissement = None
    if len({u for u in unites if u}) > 1:
        # Deux plugins qui annoncent des unités différentes pour la même
        # propriété ne se moyennent pas. On affiche quand même le détail, mais
        # sans agrégation : une moyenne entre un log et des mg/L n'existe pas.
        avertissement = "unités incohérentes entre méthodes : " + ", ".join(sorted(unites))
        valeurs = []

    return PropertyReport(
        key=propriete.key,
        label=propriete.label,
        unit=propriete.unit,
        description=propriete.description,
        low=propriete.low,
        high=propriete.high,
        direction=propriete.direction,
        decimals=propriete.decimals,
        kind=propriete.kind,
        classes=propriete.classes,
        mean=fmean(valeurs) if valeurs else None,
        minimum=min(valeurs) if valeurs else None,
        maximum=max(valeurs) if valeurs else None,
        spread=(max(valeurs) - min(valeurs)) if valeurs else None,
        count=len(valeurs),
        confidence=confiance,
        confidence_label=niveau,
        warning=avertissement,
        methods=methodes,
    )

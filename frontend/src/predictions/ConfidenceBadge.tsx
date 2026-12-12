type Props = {
  confidence: number | null | undefined
  label: string | null | undefined
  details?: Record<string, number> | null
  /** Mot affiché devant le pourcentage, là où le contexte ne le dit pas déjà. */
  mot?: string
}

/** Les clés techniques du backend, en français lisible. */
const NOMS_DETAILS: Record<string, string> = {
  domaine_applicabilite: "domaine d'applicabilité",
  consensus_modele: 'accord entre les arbres du modèle',
  probabilite: 'probabilité brute',
}

// Un pourcentage sans unité n'explique rien. Cette phrase part dans l'infobulle
// de chaque pastille : c'est le minimum pour qu'un lecteur comprenne que 62 %
// ne désigne ni une proportion de la valeur, ni une part de méthodes d'accord.
const EXPLICATION =
  "Indice de confiance de la prédiction, et non la valeur prédite. Il croise " +
  "le domaine d'applicabilité, qui mesure si la molécule ressemble à celles " +
  "vues à l'entraînement, et l'accord interne du modèle. Seuils : 75 % et " +
  "plus « Élevée », de 45 à 75 « Modérée », en dessous « Faible ». Entre " +
  "plusieurs méthodes, c'est la plus basse qui est retenue."

/**
 * L'indice de confiance d'une prédiction.
 *
 * Le mot (« Élevée », « Modérée », « Faible ») est toujours affiché à côté du
 * pourcentage : la couleur seule ne porte jamais l'information, parce que la
 * paire vert/rouge est indistinguable pour le daltonisme le plus répandu.
 */
export default function ConfidenceBadge({ confidence, label, details, mot }: Props) {
  if (confidence === null || confidence === undefined) {
    return <span className="text-xs text-slate-400">confiance non fournie</span>
  }

  const couleur =
    confidence >= 75
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : confidence >= 45
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-red-50 text-red-800 border-red-200'

  const chiffres = details
    ? Object.entries(details)
        .map(([cle, valeur]) => `${NOMS_DETAILS[cle] ?? cle.replace(/_/g, ' ')} : ${valeur}`)
        .join(' · ')
    : null
  const infobulle = chiffres ? `${EXPLICATION}\n\n${chiffres}` : EXPLICATION

  return (
    <span
      title={infobulle}
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium ${couleur}`}
    >
      {mot && <span className="font-normal opacity-80">{mot}</span>}
      <span>{confidence} %</span>
      {label && <span className="font-normal opacity-80">{label}</span>}
    </span>
  )
}

import { useEffect, useState } from 'react'

import {
  fetchPlugins,
  runPredictions,
  type Plugin,
  type PredictionReport,
} from '../molecules/api'

type Props = {
  /** La molécule courante, ou null si aucun onglet n'est ouvert. */
  moleculeId: string | null
  /** Le rapport part vers l'espace de travail, qui ouvre le tableau de bord. */
  onReport: (report: PredictionReport) => void
  /** Les fiches servent aussi aux métadonnées du tableau de bord. */
  onPlugins: (plugins: Plugin[]) => void
}

const bouton = 'rounded border border-slate-400 px-2 py-1 text-sm disabled:opacity-40'

function accord(nombre: number, mot: string): string {
  return `${nombre} ${mot}${nombre > 1 ? 's' : ''}`
}

export default function PredictionsPanel({ moleculeId, onReport, onPlugins }: Props) {
  const [plugins, setPlugins] = useState<Plugin[]>([])
  const [choisis, setChoisis] = useState<string[]>([])
  const [erreurPlugins, setErreurPlugins] = useState<string | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Ce que l'utilisateur a ouvert ou fermé. Sans cette mémoire, l'attribut
  // `open` piloté par React rouvrirait la section à chaque rendu.
  const [ouvertes, setOuvertes] = useState<Record<string, boolean>>({})

  // Les plugins sont relus à chaque chargement de la page : en déposer un
  // nouveau dans le dossier suffit à le voir apparaître (F4.7).
  useEffect(() => {
    fetchPlugins()
      .then((liste) => {
        setPlugins(liste)
        onPlugins(liste)
        setChoisis(liste.filter((plugin) => plugin.ready).map((plugin) => plugin.name))
      })
      .catch((cause) =>
        setErreurPlugins(cause instanceof Error ? cause.message : String(cause)),
      )
    // Au montage seulement : la liste des plugins ne dépend pas de la molécule,
    // et onPlugins change d'identité à chaque rendu du parent.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Les plugins arrivent triés par chemin, donc déjà groupés : il suffit de
  // les replier par catégorie en conservant cet ordre.
  const categories = plugins.reduce<[string, Plugin[]][]>((groupes, plugin) => {
    const dernier = groupes[groupes.length - 1]
    if (dernier && dernier[0] === plugin.category) dernier[1].push(plugin)
    else groupes.push([plugin.category, [plugin]])
    return groupes
  }, [])

  const basculer = (nom: string) =>
    setChoisis((liste) =>
      liste.includes(nom) ? liste.filter((item) => item !== nom) : [...liste, nom],
    )

  /** Coche ou décoche d'un coup tous les modèles utilisables d'une catégorie. */
  const basculerCategorie = (liste: Plugin[], cocher: boolean) => {
    const noms = liste.filter((plugin) => plugin.ready).map((plugin) => plugin.name)
    setChoisis((actuels) =>
      cocher
        ? [...actuels, ...noms.filter((nom) => !actuels.includes(nom))]
        : actuels.filter((nom) => !noms.includes(nom)),
    )
  }

  const lancer = async () => {
    if (!moleculeId || choisis.length === 0) return
    setBusy(true)
    try {
      onReport(await runPredictions(moleculeId, choisis))
      setErreur(null)
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  if (plugins.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        {erreurPlugins ?? 'Aucun plugin installé. Déposez un dossier dans plugins/.'}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3 text-slate-900">
      {categories.map(([categorie, liste]) => {
        const coches = liste.filter((plugin) => choisis.includes(plugin.name))
        const utilisables = liste.filter((plugin) => plugin.ready)
        const souci = liste.some((plugin) => !plugin.ready)

        return (
          // Un <details> natif plutôt qu'un dépliant maison : le clavier et les
          // lecteurs d'écran le connaissent déjà. Ouvert d'emblée s'il y a un
          // modèle en panne, pour que le problème ne reste pas caché.
          <details
            key={categorie}
            open={ouvertes[categorie] ?? souci}
            onToggle={(event) => {
              // La valeur se lit tout de suite : React vide `currentTarget`
              // dès que le gestionnaire rend la main, et la mise à jour d'état
              // s'exécute plus tard.
              const ouvert = event.currentTarget.open
              setOuvertes((etat) => ({ ...etat, [categorie]: ouvert }))
            }}
            className="rounded border border-slate-300 bg-white"
          >
            <summary className="cursor-pointer px-2 py-1 text-sm">
              <span className="font-medium">{categorie || 'Sans catégorie'}</span>{' '}
              <span className="text-xs text-slate-500">
                {accord(liste.length, 'modèle')} · {coches.length} coché
                {coches.length > 1 ? 's' : ''}
                {souci && ' · une fiche en erreur'}
              </span>
            </summary>

            <div className="border-t border-slate-200 px-2 py-2">
              {utilisables.length > 1 && (
                <button
                  type="button"
                  className="mb-2 text-xs text-slate-500 underline"
                  onClick={() =>
                    basculerCategorie(liste, coches.length < utilisables.length)
                  }
                >
                  {coches.length < utilisables.length
                    ? 'tout cocher'
                    : 'tout décocher'}
                </button>
              )}

              <ul className="flex flex-col gap-2">
                {liste.map((plugin) => (
                  <li key={plugin.name} className="text-sm">
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={choisis.includes(plugin.name)}
                        disabled={!plugin.ready}
                        onChange={() => basculer(plugin.name)}
                      />
                      <span>
                        <span className="font-medium">{plugin.name}</span>{' '}
                        <span className="text-xs text-slate-500">v{plugin.version}</span>
                        <br />
                        <span className="text-xs text-slate-500">
                          {plugin.properties.map((propriete) => propriete.label).join(', ')}
                        </span>
                        {!plugin.ready && (
                          <>
                            <br />
                            <span className="text-xs text-red-700">{plugin.status}</span>
                          </>
                        )}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        )
      })}

      <button
        type="button"
        className={bouton}
        disabled={busy || !moleculeId || choisis.length === 0}
        onClick={() => void lancer()}
      >
        {busy ? 'calcul en cours...' : `lancer la prédiction (${accord(choisis.length, 'modèle')})`}
      </button>

      {erreur && (
        <p className="rounded border border-red-300 bg-red-50 px-2 py-1 text-sm text-red-700">
          {erreur}
        </p>
      )}
    </div>
  )
}

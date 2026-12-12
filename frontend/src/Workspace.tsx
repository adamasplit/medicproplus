import { useEffect, useState } from 'react'

import Panel from './Panel'
import MoleculeEditor from './molecules/MoleculeEditor'
import Dashboard from './predictions/Dashboard'
import PredictionsPanel from './predictions/PredictionsPanel'
import {
  createMolecule,
  importSmiles,
  type MoleculeState,
  type Plugin,
  type PredictionReport,
} from './molecules/api'

type Onglet = { id: string; titre: string }

const bouton = 'rounded border border-slate-400 px-2 py-1 text-sm disabled:opacity-40'

export default function Workspace() {
  const [onglets, setOnglets] = useState<Onglet[]>([])
  const [actif, setActif] = useState<string | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Un rapport par molécule : revenir sur un onglet retrouve ses résultats.
  const [rapports, setRapports] = useState<Record<string, PredictionReport>>({})
  const [plugins, setPlugins] = useState<Plugin[]>([])
  const [vue, setVue] = useState<'edition' | 'resultats'>('edition')

  /** Ouvre un onglet sur la molécule que renvoie l'opération. */
  const ouvrir = async (operation: () => Promise<MoleculeState>): Promise<boolean> => {
    setBusy(true)
    try {
      const state = await operation()
      setOnglets((liste) => [
        ...liste,
        { id: state.id, titre: state.formula || 'molécule vide' },
      ])
      setActif(state.id)
      setErreur(null)
      return true
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : String(cause))
      return false
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    // Un premier onglet au démarrage, pour ne pas ouvrir sur un écran vide.
    // oxlint-disable-next-line react/set-state-in-effect
    void ouvrir(createMolecule)
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Le champ SMILES de l'éditeur ouvre la molécule collée dans un onglet. */
  const importerSmiles = (texte: string) => ouvrir(() => importSmiles(texte))

  const fermer = (id: string) => {
    const reste = onglets.filter((onglet) => onglet.id !== id)
    setOnglets(reste)
    if (actif === id) setActif(reste[0]?.id ?? null)
  }

  // L'éditeur remonte son état après chaque opération : l'étiquette de
  // l'onglet suit la formule de la molécule.
  const majTitre = (state: MoleculeState) =>
    setOnglets((liste) =>
      liste.map((onglet) =>
        onglet.id === state.id
          ? { ...onglet, titre: state.formula || 'molécule vide' }
          : onglet,
      ),
    )

  const rapportActif = actif ? rapports[actif] : undefined

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {onglets.map((onglet) => (
          <div
            key={onglet.id}
            className={`flex items-center overflow-hidden rounded border ${
              onglet.id === actif
                ? 'border-slate-700 bg-slate-700 text-white'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            <button type="button" className="px-2 py-1 text-sm" onClick={() => setActif(onglet.id)}>
              {onglet.titre}
            </button>
            <button
              type="button"
              className="px-2 py-1 text-sm opacity-60 hover:opacity-100"
              title="fermer l'onglet"
              onClick={() => fermer(onglet.id)}
            >
              ×
            </button>
          </div>
        ))}

        <button
          type="button"
          className={bouton}
          disabled={busy}
          onClick={() => void ouvrir(createMolecule)}
        >
          + onglet
        </button>

        {rapportActif && vue === 'edition' && (
          <button
            type="button"
            className={bouton}
            onClick={() => setVue('resultats')}
          >
            voir les résultats
          </button>
        )}
      </div>

      {erreur && (
        <p className="rounded border border-red-300 bg-red-50 px-2 py-1 text-sm text-red-700">
          {erreur}
        </p>
      )}

      <div className="flex min-h-0 flex-1 gap-4" hidden={vue === 'resultats' && !!rapportActif}>
        <Panel title="Molécule" folder="src/molecules">
          {onglets.length === 0 && (
            <p className="text-sm text-slate-500">
              Aucun onglet ouvert. Utilise « + onglet » pour créer une molécule.
            </p>
          )}
          {/* Les onglets inactifs restent montés : leurs positions d'atomes
              survivent ainsi au va-et-vient entre molécules. */}
          {onglets.map((onglet) => (
            <div key={onglet.id} hidden={onglet.id !== actif}>
              <MoleculeEditor
                moleculeId={onglet.id}
                onChange={majTitre}
                onImportSmiles={importerSmiles}
              />
            </div>
          ))}
        </Panel>

        <div className="flex w-96 min-h-0 flex-col gap-4">
          <Panel title="Prédictions" folder="src/predictions">
            <PredictionsPanel
              moleculeId={actif}
              onPlugins={setPlugins}
              onReport={(rapport) => {
                setRapports((liste) => ({ ...liste, [rapport.molecule_id]: rapport }))
                setVue('resultats')
              }}
            />
          </Panel>
          <Panel title="Comparaison" folder="src/comparison">
            les méthodes côte à côte
          </Panel>
        </div>
      </div>

      {vue === 'resultats' && rapportActif && (
        <Dashboard
          report={rapportActif}
          plugins={plugins}
          onBack={() => setVue('edition')}
        />
      )}
    </div>
  )
}

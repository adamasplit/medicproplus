import { useEffect, useState } from 'react'

import {
  addAtom,
  addBond,
  addRing,
  fetchLayout,
  setElement as changerElement,
  exportMolecule,
  fetchMolecule,
  removeAtom,
  removeBond,
  setBondOrder,
  type MoleculeState,
} from './api'
import MoleculeCanvas from './MoleculeCanvas'
import Toolbar from './Toolbar'
import {
  VIEW,
  bornerDeplacement,
  clamp,
  depuisRdkit,
  placeMissing,
  placerCycle,
  type Hint,
  type Point,
  type Positions,
} from './layout'

const ORDERS = [
  { value: 1, label: 'simple' },
  { value: 2, label: 'double' },
  { value: 3, label: 'triple' },
]

const action = 'rounded border border-slate-300 bg-white px-2 py-1 text-sm disabled:opacity-40'

type Props = {
  /** La molécule affichée. L'éditeur ne la crée plus : c'est l'espace de
   *  travail qui ouvre et ferme les onglets. */
  moleculeId: string
  /** Remonte l'état après chaque opération, pour l'étiquette de l'onglet. */
  onChange?: (state: MoleculeState) => void
  /** Ouvre un SMILES collé dans le champ. Seul l'espace de travail sait créer
   *  un onglet, l'éditeur ne fait donc que transmettre le texte. */
  onImportSmiles?: (smiles: string) => Promise<boolean>
  /** Faux pour un onglet caché. Les onglets inactifs restent montés pour
   *  garder leurs positions d'atomes, mais ils ne doivent pas réagir au
   *  clavier : sans ce garde, une touche agirait sur toutes les molécules
   *  ouvertes à la fois. */
  actif?: boolean
}

/** Éléments atteignables par une seule touche. Cl et Br en sont exclus : deux
 *  lettres, et `b` sert déjà au benzène. */
const TOUCHE_ELEMENT: Record<string, string> = {
  c: 'C', n: 'N', o: 'O', s: 'S', p: 'P', f: 'F', i: 'I', h: 'H',
}

export default function MoleculeEditor({
  moleculeId,
  onChange,
  onImportSmiles,
  actif = true,
}: Props) {
  const [molecule, setMolecule] = useState<MoleculeState | null>(null)
  const [positions, setPositions] = useState<Positions>({})
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [element, setElement] = useState('C')
  const [order, setOrder] = useState(1)

  // Mode chaîne : chaque clic dans le vide pose un atome relié au précédent.
  const [chaine, setChaine] = useState(false)
  const [dernierAtome, setDernierAtome] = useState<number | null>(null)
  // Sélection multiple, tracée au lasso : elle se déplace et s'efface d'un bloc.
  const [groupe, setGroupe] = useState<number[]>([])
  const [selectedAtom, setSelectedAtom] = useState<number | null>(null)
  const [selectedBond, setSelectedBond] = useState<number | null>(null)

  // Le SMILES de la molécule affichée, et la saisie en cours de l'utilisateur.
  // Les deux sont séparés à dessein : sans `smilesSaisi`, la relecture qui suit
  // chaque modification écraserait le texte en train d'être collé.
  const [smilesServeur, setSmilesServeur] = useState('')
  const [smilesSaisi, setSmilesSaisi] = useState<string | null>(null)

  // Toute opération passe par ici : l'état affiché est celui que le serveur
  // vient de renvoyer, et les positions manquantes sont complétées au passage.
  async function run(
    operation: () => Promise<MoleculeState>,
    hint: Hint | null = null,
    selectNew = false,
  ): Promise<MoleculeState | null> {
    const avant = new Set(molecule?.atoms.map((atom) => atom.id) ?? [])
    setBusy(true)
    try {
      const state = await operation()
      setMolecule(state)
      onChange?.(state)
      setPositions((previous) => placeMissing(state, previous, hint))
      if (selectNew) {
        const nouveau = state.atoms.find((atom) => !avant.has(atom.id))
        if (nouveau) {
          setSelectedAtom(nouveau.id)
          setSelectedBond(null)
        }
      }
      setError(null)
      return state
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      return null
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    let abandonne = false
    setSelectedAtom(null)
    setSelectedBond(null)
    setDernierAtome(null)
    setGroupe([])

    void (async () => {
      try {
        const state = await fetchMolecule(moleculeId)
        // Un SMILES importé ne porte aucune coordonnée. Sans la disposition
        // calculée par RDKit, les atomes se répartissent sur un cercle, donc
        // se chevauchent dès qu'il y a un cycle.
        let base: Positions = {}
        if (state.atoms.length > 0) {
          try {
            base = depuisRdkit((await fetchLayout(moleculeId)).positions)
          } catch {
            // Pas de disposition calculée : placeMissing retombe sur le cercle.
          }
        }
        if (abandonne) return
        setMolecule(state)
        onChange?.(state)
        setPositions(placeMissing(state, base, null))
        setError(null)
      } catch (cause) {
        if (!abandonne) setError(cause instanceof Error ? cause.message : String(cause))
      }
    })()

    return () => {
      abandonne = true
    }
    // Au changement d'onglet seulement.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [moleculeId])

  /** Efface d'un coup tous les atomes du lasso, et leurs liaisons avec eux. */
  const supprimerGroupe = async () => {
    if (!molecule || groupe.length === 0) return
    const ids = [...groupe]
    setGroupe([])
    for (const atomId of ids) {
      // Le backend n'a pas de suppression en lot : on enchaîne, et on
      // s'arrête à la première erreur plutôt que de masquer la suite.
      if (!(await run(() => removeAtom(molecule.id, atomId)))) return
    }
  }

  /** Décale toute la sélection d'un même vecteur, sans la déformer. */
  const deplacerGroupe = (delta: Point) => {
    setPositions((previous) => {
      const points = groupe.map((atomId) => previous[atomId]).filter(Boolean)
      if (points.length === 0) return previous

      const pas = bornerDeplacement(points, delta)
      const suivant = { ...previous }
      for (const atomId of groupe) {
        const position = previous[atomId]
        if (position) suivant[atomId] = { x: position.x + pas.x, y: position.y + pas.y }
      }
      return suivant
    })
  }

  const supprimerSelection = () => {
    if (!molecule) return
    if (selectedAtom !== null) {
      const atomId = selectedAtom
      setSelectedAtom(null)
      void run(() => removeAtom(molecule.id, atomId))
    } else if (selectedBond !== null) {
      const bondId = selectedBond
      setSelectedBond(null)
      void run(() => removeBond(molecule.id, bondId))
    }
  }

  // Pas de tableau de dépendances : le gestionnaire est réenregistré à chaque
  // rendu, donc il voit toujours la sélection courante.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!actif || !molecule) return
      const cible = event.target as HTMLElement | null
      if (cible && ['INPUT', 'TEXTAREA', 'SELECT'].includes(cible.tagName)) return

      const commande = event.ctrlKey || event.metaKey

      // Ctrl+A : tout sélectionner. On intercepte avant le navigateur, qui
      // sélectionnerait sinon le texte de la page entière.
      if (commande && event.key.toLowerCase() === 'a') {
        event.preventDefault()
        setGroupe(molecule.atoms.map((atom) => atom.id))
        setSelectedAtom(null)
        setSelectedBond(null)
        return
      }

      if (commande) return

      if (event.key === 'Escape') {
        setSelectedAtom(null)
        setSelectedBond(null)
        setGroupe([])
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        if (groupe.length > 0) void supprimerGroupe()
        else supprimerSelection()
        return
      }

      // 1, 2, 3 : ordre de liaison. Appliqué tout de suite à la liaison
      // sélectionnée, sinon retenu pour les prochaines liaisons posées.
      if (['1', '2', '3'].includes(event.key)) {
        const nouvelOrdre = Number(event.key)
        setOrder(nouvelOrdre)
        if (selectedBond !== null && molecule) {
          void run(() => setBondOrder(molecule.id, selectedBond, nouvelOrdre))
        }
        return
      }

      const symbole = TOUCHE_ELEMENT[event.key.toLowerCase()]
      if (symbole) {
        setElement(symbole)
        return
      }
      if (event.key.toLowerCase() === 'b') void poserBenzene()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Le SMILES est relu à chaque fois que la molécule change d'état : le champ
  // ne doit jamais décrire une structure qui n'est plus celle affichée.
  // `molecule` est remplacé par un nouvel objet à chaque opération, c'est donc
  // la bonne dépendance.
  useEffect(() => {
    let abandonne = false
    if (!molecule || molecule.atoms.length === 0) {
      setSmilesServeur('')
      return
    }
    void exportMolecule(molecule.id, 'smiles')
      .then((resultat) => {
        if (!abandonne) setSmilesServeur(resultat.content)
      })
      .catch(() => {
        // Une structure que RDKit refuse n'a pas de SMILES. Le champ se vide
        // plutôt que d'afficher une erreur à chaque atome posé : l'éditeur
        // laisse volontairement construire des molécules incomplètes.
        if (!abandonne) setSmilesServeur('')
      })
    return () => {
      abandonne = true
    }
  }, [molecule])

  const exporter = async (format: 'smiles' | 'mol') => {
    if (!molecule) return
    try {
      const resultat = await exportMolecule(molecule.id, format)
      if (format === 'mol') {
        // Un bloc MOL garde une disposition : c'est le format à enregistrer.
        const url = URL.createObjectURL(
          new Blob([resultat.content], { type: 'chemical/x-mdl-molfile' }),
        )
        const lien = document.createElement('a')
        lien.href = url
        lien.download = resultat.filename
        lien.click()
        URL.revokeObjectURL(url)
        setMessage(`${resultat.filename} enregistré`)
        return
      }
      try {
        await navigator.clipboard.writeText(resultat.content)
        setMessage(`copié : ${resultat.content}`)
      } catch {
        // Le presse-papier est refusé hors contexte sécurisé : on affiche.
        setMessage(resultat.content)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  /** Ouvre le SMILES collé dans le champ, et rend la main à l'affichage. */
  const ouvrirSaisie = async () => {
    const texte = (smilesSaisi ?? '').trim()
    if (!texte || !onImportSmiles) return
    if (await onImportSmiles(texte)) setSmilesSaisi(null)
  }

  if (!molecule) {
    return <p className="text-sm text-slate-500">{error ?? 'Création de la molécule en cours...'}</p>
  }

  const courante = molecule

  /** Clic sur un atome : l'élément de la barre d'outils fait foi. */
  const cliquerAtome = (atomId: number, additif = false) => {
    // Ctrl+clic ajoute ou retire l'atome de la sélection multiple, et ne
    // remplace surtout pas son élément : c'est un geste de sélection.
    if (additif) {
      setSelectedAtom(null)
      setSelectedBond(null)
      setGroupe((liste) =>
        liste.includes(atomId) ? liste.filter((id) => id !== atomId) : [...liste, atomId],
      )
      return
    }

    setDernierAtome(atomId)
    setGroupe([])
    setSelectedBond(null)
    setSelectedAtom(atomId)

    const vise = courante.atoms.find((atom) => atom.id === atomId)
    if (vise && vise.element !== element) {
      // Cliquer un atome d'un autre élément le remplace, ses liaisons restent.
      void run(() => changerElement(courante.id, atomId, element))
    }
  }

  /** Clic dans le vide : un atome isolé, ou le maillon suivant de la chaîne. */
  const cliquerFond = async (point: Point) => {
    setGroupe([])
    const ancre = chaine ? dernierAtome : null
    const state = await run(
      () =>
        ancre === null
          ? addAtom(courante.id, { element })
          : addAtom(courante.id, { element, bonded_to: ancre, order }),
      { kind: 'point', x: point.x, y: point.y },
      true,
    )
    if (!state) return
    const connus = new Set(courante.atoms.map((atom) => atom.id))
    const nouveau = state.atoms.find((atom) => !connus.has(atom.id))
    if (nouveau) setDernierAtome(nouveau.id)
  }

  /** Pose un benzène, accroché à l'atome sélectionné s'il y en a un. */
  const poserBenzene = async () => {
    const ancre = selectedAtom
    const centre =
      ancre !== null && positions[ancre]
        ? clamp({ x: positions[ancre].x + 95, y: positions[ancre].y })
        : { x: VIEW.width / 2, y: VIEW.height / 2 }
    const connus = new Set(courante.atoms.map((atom) => atom.id))

    const state = await run(() => addRing(courante.id, { size: 6, aromatic: true, attach_to: ancre }))
    if (!state) return

    const nouveaux = state.atoms.filter((atom) => !connus.has(atom.id)).map((atom) => atom.id)
    setPositions((previous) => ({ ...previous, ...placerCycle(nouveaux, centre) }))
  }

  const atomeSelectionne = courante.atoms.find((atom) => atom.id === selectedAtom)
  const liaisonSelectionnee = courante.bonds.find((bond) => bond.id === selectedBond)

  return (
    <div className="flex flex-col gap-3 text-slate-900">
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-base">{courante.formula || 'molécule vide'}</span>
        <span className="text-xs text-slate-500">
          {courante.atoms.length} atomes, {courante.bonds.length} liaisons
        </span>
      </div>

      <Toolbar
        element={element}
        order={order}
        busy={busy}
        onElement={setElement}
        onOrder={setOrder}
        onExport={exporter}
        chaine={chaine}
        onChaine={() => {
          setChaine((avant) => !avant)
          setDernierAtome(null)
        }}
        onBenzene={() => void poserBenzene()}
      />

      {message && (
        <p className="rounded border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs">
          {message}
        </p>
      )}

      {error && (
        <p className="rounded border border-red-300 bg-red-50 px-2 py-1 text-sm text-red-700">
          {error}
        </p>
      )}

      {groupe.length > 0 && (
        <p className="flex items-center gap-3 rounded border border-slate-300 bg-slate-50 px-2 py-1 text-sm">
          <span>
            {groupe.length} atome{groupe.length > 1 ? 's' : ''} sélectionné
            {groupe.length > 1 ? 's' : ''} — glisse-en un pour déplacer l'ensemble
          </span>
          <button
            type="button"
            className="ml-auto rounded border border-slate-300 bg-white px-2 py-1 text-xs"
            onClick={() => setGroupe([])}
          >
            tout désélectionner
          </button>
          <button
            type="button"
            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-40"
            disabled={busy}
            onClick={() => void supprimerGroupe()}
          >
            supprimer la sélection
          </button>
        </p>
      )}

      <MoleculeCanvas
        molecule={courante}
        positions={positions}
        selectedAtom={selectedAtom}
        selectedBond={selectedBond}
        selectedAtoms={groupe}
        onSelectAtoms={(ids, additif) =>
          setGroupe((liste) =>
            additif ? [...liste, ...ids.filter((id) => !liste.includes(id))] : ids,
          )
        }
        onMoveMany={deplacerGroupe}
        onAtomClick={cliquerAtome}
        onAtomMove={(atomId, point: Point) =>
          setPositions((previous) => ({ ...previous, [atomId]: clamp(point) }))
        }
        onBondClick={(bondId, additif) => {
          // Ctrl+clic sur une liaison fait entrer ses deux extrémités dans la
          // sélection : c'est le geste naturel pour attraper un fragment.
          if (additif) {
            const liaison = courante.bonds.find((bond) => bond.id === bondId)
            if (!liaison) return
            const paire = [liaison.a, liaison.b]
            setSelectedAtom(null)
            setSelectedBond(null)
            setGroupe((liste) =>
              paire.every((id) => liste.includes(id))
                ? liste.filter((id) => !paire.includes(id))
                : [...liste, ...paire.filter((id) => !liste.includes(id))],
            )
            return
          }
          setSelectedAtom(null)
          setSelectedBond(bondId)
        }}
        onBackgroundClick={(point) => void cliquerFond(point)}
        onLinkToAtom={(fromId, toId) =>
          void run(() => addBond(courante.id, { a: fromId, b: toId, order }))
        }
        onLinkToPoint={(fromId, point) =>
          void run(
            () => addAtom(courante.id, { element, bonded_to: fromId, order }),
            { kind: 'point', ...point },
            true,
          )
        }
      />

      {/* Sous la molécule et non dans la barre du haut : on lit le SMILES en
          même temps qu'on modifie le graphe, et le rapprochement rend le lien
          entre les deux évident. */}
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void ouvrirSaisie()
        }}
      >
        <label
          className="text-xs uppercase tracking-wide text-slate-500"
          htmlFor={`smiles-${courante.id}`}
        >
          SMILES
        </label>
        <input
          id={`smiles-${courante.id}`}
          className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 font-mono text-sm"
          value={smilesSaisi ?? smilesServeur}
          placeholder={courante.atoms.length === 0 ? 'molécule vide' : 'structure incomplète'}
          spellCheck={false}
          autoComplete="off"
          title="Le SMILES de la molécule affichée, relu après chaque modification. Colle-en un autre et valide pour l'ouvrir dans un nouvel onglet."
          onChange={(event) => setSmilesSaisi(event.target.value)}
        />
        {smilesSaisi === null ? (
          <button
            type="button"
            className={action}
            disabled={busy || !smilesServeur}
            onClick={() => void exporter('smiles')}
          >
            copier
          </button>
        ) : (
          <>
            <button
              type="submit"
              className={action}
              disabled={busy || !smilesSaisi.trim() || !onImportSmiles}
              title="Ouvre ce SMILES dans un nouvel onglet, la molécule courante reste intacte"
            >
              ouvrir
            </button>
            <button type="button" className={action} onClick={() => setSmilesSaisi(null)}>
              annuler
            </button>
          </>
        )}
      </form>

      <div className="flex min-h-10 flex-wrap items-center gap-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
        {atomeSelectionne && (
          <>
            <span className="font-mono">
              atome {atomeSelectionne.id} · {atomeSelectionne.element}
            </span>
            <span className="text-slate-500">
              valence utilisée {atomeSelectionne.used_valence}, libre{' '}
              {atomeSelectionne.free_valence}, {atomeSelectionne.implicit_hydrogens} H implicites
            </span>
            <button className={`${action} ml-auto`} disabled={busy} onClick={supprimerSelection}>
              supprimer l'atome
            </button>
          </>
        )}

        {liaisonSelectionnee && (
          <>
            <span className="font-mono">
              liaison {liaisonSelectionnee.id} · {liaisonSelectionnee.a} — {liaisonSelectionnee.b}
            </span>
            <div className="flex overflow-hidden rounded border border-slate-300">
              {ORDERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(() => setBondOrder(courante.id, liaisonSelectionnee.id, item.value))
                  }
                  className={`border-r border-slate-300 px-2 py-1 text-sm last:border-r-0 ${
                    item.value === liaisonSelectionnee.order
                      ? 'bg-slate-700 text-white'
                      : 'bg-white hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button className={`${action} ml-auto`} disabled={busy} onClick={supprimerSelection}>
              supprimer la liaison
            </button>
          </>
        )}

        {!atomeSelectionne && !liaisonSelectionnee && (
          <span className="text-slate-500">
            Rien de sélectionné. Les atomes gris clair n'ont plus de valence libre.
          </span>
        )}
      </div>
    </div>
  )
}

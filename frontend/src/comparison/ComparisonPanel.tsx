// Comparaison de plusieurs molécules, une colonne par onglet ouvert.
//
// Le tableau de bord répond à « que vaut cette molécule ». Ici la question est
// « laquelle des molécules ouvertes est la meilleure », ce qui demande de
// mettre les mêmes propriétés en regard. Une propriété n'est comparable que si
// les deux colonnes portent la même unité : sinon la ligne s'affiche quand
// même, mais sans désigner de gagnante.

import type { PredictionReport, PropertyReport } from '../molecules/api'
import ConfidenceBadge from '../predictions/ConfidenceBadge'
import { aUneEchelle, formater, score } from '../predictions/scale'

export type Colonne = {
  id: string
  titre: string
  report: PredictionReport
}

type Props = {
  colonnes: Colonne[]
  onBack: () => void
  /** Ramène l'onglet au premier plan quand on clique son en-tête de colonne. */
  onActiver?: (moleculeId: string) => void
}

type Ligne = {
  /** La fiche de la propriété, prise sur la première molécule qui la porte. */
  fiche: PropertyReport
  /** Le résultat de chaque colonne, dans l'ordre des colonnes. */
  cellules: (PropertyReport | undefined)[]
  /** Index des colonnes les plus favorables, vide si la ligne ne se classe pas. */
  meilleures: number[]
  /** Pourquoi la ligne ne se classe pas, le cas échéant. */
  obstacle: string | null
}

/**
 * Range les propriétés de tous les rapports en lignes comparables.
 *
 * L'ordre suit celui du premier rapport, puis les propriétés que seules les
 * molécules suivantes possèdent : une molécule à laquelle il manque un modèle
 * ne doit pas réorganiser le tableau.
 */
function construireLignes(colonnes: Colonne[]): Ligne[] {
  const cles: string[] = []
  for (const colonne of colonnes) {
    for (const propriete of colonne.report.properties) {
      if (!cles.includes(propriete.key)) cles.push(propriete.key)
    }
  }

  return cles.map((cle) => {
    const cellules = colonnes.map((colonne) =>
      colonne.report.properties.find((propriete) => propriete.key === cle),
    )
    const presentes = cellules.filter(Boolean) as PropertyReport[]
    const fiche = presentes[0]

    return {
      fiche,
      cellules,
      ...classer(fiche, cellules, presentes),
    }
  })
}

/** Désigne la ou les colonnes les plus favorables d'une ligne. */
function classer(
  fiche: PropertyReport,
  cellules: (PropertyReport | undefined)[],
  presentes: PropertyReport[],
): { meilleures: number[]; obstacle: string | null } {
  const vide = { meilleures: [], obstacle: null }

  if (presentes.length < 2) return vide
  if (fiche.kind === 'class') {
    // Une classe prédite n'a pas d'ordre : « toxique » et « non toxique » se
    // lisent, mais on ne décrète pas ici laquelle est souhaitable.
    return { meilleures: [], obstacle: null }
  }

  // Deux unités différentes sous la même clé : comparer les nombres reviendrait
  // à comparer des mg/kg à des log. Le backend interdit déjà ce mélange dans
  // un rapport, mais rien ne le garantit entre deux rapports distincts.
  const unites = new Set(presentes.map((propriete) => propriete.unit))
  if (unites.size > 1) {
    return { meilleures: [], obstacle: 'unités incohérentes entre les molécules' }
  }

  // Sans plage déclarée on se rabat sur la valeur brute, ce que le sens de
  // lecture suffit à ordonner. Un optimum au milieu, lui, n'a pas de sens sans
  // plage : il n'y a alors aucune façon honnête de classer.
  const echelle = aUneEchelle(fiche)
  if (!echelle && fiche.direction === 'in_range') {
    return {
      meilleures: [],
      obstacle: "plage souhaitable non déclarée, l'optimum est inconnu",
    }
  }

  const notes = cellules.map((propriete) => {
    if (!propriete || propriete.mean === null) return null
    if (echelle) return score(propriete, propriete.mean)
    return propriete.direction === 'lower' ? -propriete.mean : propriete.mean
  })

  const valides = notes.filter((note): note is number => note !== null)
  if (valides.length < 2) return vide

  const maximum = Math.max(...valides)
  // Égalité à l'affichage : deux valeurs que la molécule ne distingue pas à la
  // précision affichée ne méritent pas qu'on en élise une.
  const marge = Math.abs(maximum) * 1e-9 + 1e-12
  const meilleures = notes.flatMap((note, index) =>
    note !== null && note >= maximum - marge ? [index] : [],
  )

  // Si toutes les valeurs comparables sont à égalité, personne ne gagne : on se
  // compte par rapport aux colonnes renseignées, pas au nombre de colonnes.
  return { meilleures: meilleures.length === valides.length ? [] : meilleures, obstacle: null }
}

/** Le contenu d'une case : la valeur retenue et la confiance qui l'accompagne. */
function Cellule({
  propriete,
  meilleure,
}: {
  propriete: PropertyReport | undefined
  meilleure: boolean
}) {
  if (!propriete) {
    return (
      <span className="text-xs text-slate-400" title="aucun modèle coché ne prédit cette propriété">
        non prédite
      </span>
    )
  }

  const estClasse = propriete.kind === 'class'
  const majoritaire = propriete.votes[0]

  return (
    <div className="flex flex-col items-start gap-1">
      <span className="flex items-baseline gap-1">
        {estClasse ? (
          <span className="text-sm text-slate-900">{majoritaire ? majoritaire.label : '—'}</span>
        ) : (
          <span className="font-mono text-base text-slate-900">
            {formater(propriete, propriete.mean)}
          </span>
        )}
        {/* Le mot accompagne toujours le repère : une pastille colorée seule
            serait invisible pour un lecteur daltonien. */}
        {meilleure && (
          <span className="rounded border border-emerald-200 bg-emerald-50 px-1 text-[11px] text-emerald-800">
            ★ plus favorable
          </span>
        )}
      </span>

      <ConfidenceBadge
        mot="confiance"
        confidence={propriete.confidence}
        label={propriete.confidence_label}
      />

      <span className="text-[11px] text-slate-500">
        {propriete.count} méthode{propriete.count > 1 ? 's' : ''}
        {propriete.spread !== null && propriete.spread > 0 &&
          ` · écart ${formater(propriete, propriete.spread)}`}
      </span>

      {propriete.warning && (
        <span className="rounded bg-amber-50 px-1 text-[11px] text-amber-800">
          {propriete.warning}
        </span>
      )}
    </div>
  )
}

export default function ComparisonPanel({ colonnes, onBack, onActiver }: Props) {
  const lignes = construireLignes(colonnes)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto rounded border border-slate-300 bg-white p-3 sm:p-4">
      <header className="flex flex-wrap items-baseline gap-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Comparaison de {colonnes.length} molécule{colonnes.length > 1 ? 's' : ''}
        </h2>
        <span className="text-sm text-slate-500">
          {lignes.length} propriété{lignes.length > 1 ? 's' : ''} en regard
        </span>
        <button
          type="button"
          className="ml-auto rounded border border-slate-300 px-2 py-1 text-sm"
          onClick={onBack}
        >
          retour à l'édition
        </button>
      </header>

      {colonnes.length < 2 && (
        <p className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-sm text-slate-600">
          Une seule molécule a des résultats. Lance la prédiction sur les autres onglets pour
          les mettre en regard.
        </p>
      )}

      {/* Le tableau déborde sur un écran de téléphone : il défile
          horizontalement, et la colonne des propriétés reste collée à gauche
          pour qu'on sache toujours quelle ligne on lit. */}
      <div className="-mx-3 overflow-x-auto sm:mx-0">
        <table className="w-full min-w-max border-collapse text-left">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 border-b border-slate-300 bg-white px-3 py-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                Propriété
              </th>
              {colonnes.map((colonne) => (
                <th
                  key={colonne.id}
                  className="min-w-40 border-b border-l border-slate-200 px-3 py-2 align-bottom"
                >
                  <button
                    type="button"
                    className="text-left font-mono text-sm text-slate-900 underline decoration-slate-300"
                    title="revenir à cette molécule dans l'éditeur"
                    onClick={() => onActiver?.(colonne.id)}
                  >
                    {colonne.report.formula || colonne.titre}
                  </button>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {lignes.map((ligne) => (
              <tr key={ligne.fiche.key} className="align-top">
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-b border-slate-200 bg-white px-3 py-3 font-normal"
                >
                  <span className="block text-sm text-slate-900">{ligne.fiche.label}</span>
                  {ligne.fiche.unit && (
                    <span className="block text-xs text-slate-500">{ligne.fiche.unit}</span>
                  )}
                  {ligne.obstacle && (
                    <span className="mt-1 block text-[11px] text-amber-800">
                      non classée : {ligne.obstacle}
                    </span>
                  )}
                </th>
                {ligne.cellules.map((propriete, index) => (
                  <td
                    key={colonnes[index].id}
                    className="border-b border-l border-slate-200 px-3 py-3"
                  >
                    <Cellule
                      propriete={propriete}
                      meilleure={ligne.meilleures.includes(index)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {lignes.length === 0 && (
        <p className="text-sm text-slate-500">
          Aucune propriété à comparer. Lance d'abord une prédiction sur les onglets.
        </p>
      )}

      <p className="text-xs text-slate-500">
        ★ marque la valeur la plus favorable de la ligne, selon le sens de lecture déclaré par
        le plugin. Une ligne sans ★ n'a pas de classement possible : classe prédite, unités
        différentes, ou une seule molécule l'ayant prédite.
      </p>
    </div>
  )
}

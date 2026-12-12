import { useEffect, useState } from 'react'

import {
  fetchDescriptors,
  type MoleculeDescriptor,
  type Plugin,
  type PredictionReport,
  type PropertyReport,
} from '../molecules/api'
import ConfidenceBadge from './ConfidenceBadge'
import MetadataPanel from './MetadataPanel'
import PropertyRadar from './PropertyRadar'
import { aUneEchelle, borner, formater, horsPlage, score, valeurAuScore } from './scale'

type Props = {
  report: PredictionReport
  plugins: Plugin[]
  onBack: () => void
}

/** Une propriété : la valeur retenue, sa position dans la plage, l'écart entre méthodes. */
function PropertyCard({
  propriete,
  actif,
  onDetails,
}: {
  propriete: PropertyReport
  actif: boolean
  onDetails: () => void
}) {
  const estClasse = propriete.kind === 'class'
  const echelle = !estClasse && aUneEchelle(propriete)
  const majoritaire = propriete.votes[0]
  const accord = propriete.votes.reduce((somme, vote) => somme + vote.count, 0)
  const position = propriete.mean === null ? null : score(propriete, propriete.mean)
  const bas = propriete.minimum === null ? null : score(propriete, propriete.minimum)
  const haut = propriete.maximum === null ? null : score(propriete, propriete.maximum)
  const debut = bas !== null && haut !== null ? borner(Math.min(bas, haut)) : null
  const fin = bas !== null && haut !== null ? borner(Math.max(bas, haut)) : null
  const dehors = propriete.mean !== null && horsPlage(propriete, propriete.mean)

  // Les deux bouts de la jauge portent les valeurs qui leur correspondent,
  // sauf pour une propriété dont l'optimum est au milieu : là, aucune valeur
  // unique ne tombe sur l'extrémité, et les mots restent plus honnêtes.
  const valeurBasse = valeurAuScore(propriete, 0)
  const valeurMilieu = valeurAuScore(propriete, 0.5)
  const valeurHaute = valeurAuScore(propriete, 1)

  // L'unité est déjà sur la valeur mise en avant : la répéter trois fois sous
  // la règle la rendrait trop large pour la vignette.
  const chiffre = (valeur: number | null) =>
    valeur === null ? null : formater(propriete, valeur)

  // L'intervalle en toutes lettres : sans lui, la bande colorée ne dit pas
  // entre quelles valeurs les méthodes se répartissent.
  const intervalle =
    propriete.minimum !== null && propriete.maximum !== null && (propriete.spread ?? 0) > 0
      ? `de ${formater(propriete, propriete.minimum)} à ${formater(propriete, propriete.maximum)} ${propriete.unit}`.trim()
      : null

  const infobulle = [
    `moyenne ${formater(propriete, propriete.mean)} ${propriete.unit}`.trim(),
    intervalle ? `${intervalle} selon la méthode` : null,
    `${propriete.count} méthode${propriete.count > 1 ? 's' : ''}`,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <article
      className={`rounded border bg-white p-3 ${actif ? 'border-slate-700' : 'border-slate-300'}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium text-slate-900">{propriete.label}</h3>
        <button type="button" className="text-xs text-slate-500 underline" onClick={onDetails}>
          détails
        </button>
      </div>

      {propriete.confidence !== null && (
        <p className="mt-1">
          <ConfidenceBadge
            mot="confiance"
            confidence={propriete.confidence}
            label={propriete.confidence_label}
          />
        </p>
      )}

      {estClasse ? (
        <p className="mt-1 text-2xl text-slate-900">{majoritaire ? majoritaire.label : '—'}</p>
      ) : (
        <p className="mt-1">
          <span className="font-mono text-2xl text-slate-900">
            {formater(propriete, propriete.mean)}
          </span>{' '}
          <span className="text-sm text-slate-500">{propriete.unit}</span>
        </p>
      )}

      {echelle && position !== null && (
        <>
          <div className="relative mt-3 h-3 rounded bg-slate-100" title={infobulle}>
            {[0, 25, 50, 75, 100].map((graduation) => (
              <span
                key={graduation}
                className="absolute -top-1 h-5 w-px bg-slate-400"
                style={{ left: `calc(${graduation}% - ${graduation === 100 ? 1 : 0}px)` }}
              />
            ))}
            {debut !== null && fin !== null && fin - debut > 0.002 && (
              <span
                title={intervalle ? `${intervalle} selon la méthode` : undefined}
                className="absolute h-3 rounded"
                style={{
                  left: `${debut * 100}%`,
                  width: `${(fin - debut) * 100}%`,
                  background: 'var(--series-1)',
                  opacity: 0.35,
                }}
              />
            )}
            <span
              title={`moyenne ${formater(propriete, propriete.mean)} ${propriete.unit}`.trim()}
              className="absolute -top-1 h-5 w-[3px] rounded"
              style={{ left: `${borner(position) * 100}%`, background: 'var(--series-1)' }}
            />
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-slate-500">
            <span>{chiffre(valeurBasse) ?? 'moins favorable'}</span>
            <span>{chiffre(valeurMilieu)}</span>
            <span>{chiffre(valeurHaute) ?? 'plus favorable'}</span>
          </div>

          {intervalle && (
            <p className="mt-1 text-xs text-slate-500">
              <span
                className="mr-1 inline-block h-2 w-3 rounded align-middle"
                style={{ background: 'var(--series-1)', opacity: 0.35 }}
              />
              {intervalle} selon la méthode
            </p>
          )}
        </>
      )}

      {estClasse && propriete.votes.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-xs text-slate-500">
          {propriete.votes.map((vote) => (
            <li key={vote.label}>
              {vote.label} : {vote.count} méthode{vote.count > 1 ? 's' : ''} sur {accord}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-2 text-xs text-slate-500">
        {estClasse
          ? `${propriete.count} méthode${propriete.count > 1 ? 's' : ''} ayant répondu`
          : propriete.count > 0
          ? `moyenne de ${propriete.count} méthode${propriete.count > 1 ? 's' : ''}`
          : 'aucune méthode n’a répondu'}
        {propriete.spread !== null &&
          ` · écart ${formater(propriete, propriete.spread)} ${propriete.unit}`}
        {!estClasse && dehors && ' · hors de la plage souhaitable'}
      </p>

      {propriete.warning && (
        <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
          {propriete.warning}
        </p>
      )}
    </article>
  )
}

export default function Dashboard({ report, plugins, onBack }: Props) {
  const [descripteurs, setDescripteurs] = useState<MoleculeDescriptor[]>([])
  const [selection, setSelection] = useState<string | null>(null)

  useEffect(() => {
    fetchDescriptors(report.molecule_id)
      .then(setDescripteurs)
      .catch(() => setDescripteurs([]))
  }, [report.molecule_id])

  // Le radar n'a de sens qu'entre trois et six axes, et seulement pour les
  // propriétés dont la plage de référence est déclarée. En dehors de ces
  // cas, les vignettes portent déjà la même information avec leur jauge.
  const surRadar = report.properties.filter(
    (propriete) =>
      propriete.kind !== 'class' && aUneEchelle(propriete) && propriete.mean !== null,
  )
  const radarPossible = surRadar.length >= 3 && surRadar.length <= 6

  const selectionnee = report.properties.find((propriete) => propriete.key === selection)
  const methodes = new Set(
    report.properties.flatMap((propriete) => propriete.methods.map((m) => m.plugin)),
  )

  return (
    <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:flex-row lg:gap-4">
      <div className="flex flex-col gap-4 rounded border border-slate-300 bg-white p-3 sm:p-4 lg:min-h-0 lg:flex-1 lg:overflow-auto">
        <header className="flex flex-wrap items-baseline gap-3">
          <span className="font-mono text-2xl text-slate-900">{report.formula}</span>
          <span className="text-sm text-slate-500">
            {report.properties.length} propriété{report.properties.length > 1 ? 's' : ''} ·{' '}
            {methodes.size} méthode{methodes.size > 1 ? 's' : ''}
          </span>
          <button
            type="button"
            className="ml-auto rounded border border-slate-300 px-2 py-1 text-sm"
            onClick={onBack}
          >
            retour à l'édition
          </button>
        </header>

        {radarPossible && (
          <PropertyRadar
            properties={surRadar}
            selected={selection}
            onSelect={(cle) => setSelection(cle)}
          />
        )}

        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {report.properties.map((propriete) => (
            <PropertyCard
              key={propriete.key}
              propriete={propriete}
              actif={propriete.key === selection}
              onDetails={() => setSelection(propriete.key)}
            />
          ))}
        </section>

        {report.properties.length === 0 && (
          <p className="text-sm text-slate-500">
            Aucune méthode n'a produit de résultat. Vérifie l'état des plugins.
          </p>
        )}

        <details className="rounded border border-slate-200 p-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-900">
            Descripteurs calculés sur la molécule ({descripteurs.length})
          </summary>
          <p className="mt-2 text-xs text-slate-500">
            Ce sont les grandeurs que les modèles reçoivent en entrée. Les afficher permet de
            voir sur quoi reposent les prédictions, et pas seulement leur résultat.
          </p>
          <ul className="mt-2 flex flex-col gap-2">
            {descripteurs.map((descripteur) => (
              <li key={descripteur.key} className="border-t border-slate-200 pt-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-slate-900">{descripteur.label}</span>
                  <span className="font-mono text-sm text-slate-900">
                    {descripteur.value.toFixed(2)}{' '}
                    <span className="text-xs text-slate-500">{descripteur.unit}</span>
                  </span>
                </div>
                <p className="text-xs text-slate-500">{descripteur.description}</p>
              </li>
            ))}
          </ul>
        </details>
      </div>

      {selectionnee && (
        <MetadataPanel
          property={selectionnee}
          plugins={plugins}
          onClose={() => setSelection(null)}
        />
      )}
    </div>
  )
}

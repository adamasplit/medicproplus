import type { ReactNode } from 'react'

import type { Plugin, PropertyReport } from '../molecules/api'
import ConfidenceBadge from './ConfidenceBadge'
import { expliquerSens, formater } from './scale'

type Props = {
  property: PropertyReport
  plugins: Plugin[]
  onClose: () => void
}

function Ligne({ nom, children }: { nom: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-slate-500">{nom}</dt>
      <dd className="text-slate-900">{children}</dd>
    </>
  )
}

/**
 * Tout ce qui se cache derrière un chiffre affiché.
 *
 * Le principe : aucune valeur ne doit rester inexpliquée. Définition de la
 * propriété, plage de référence, méthodes qui ont répondu, modèle et jeu
 * d'entraînement de chacune.
 */
export default function MetadataPanel({ property, plugins, onClose }: Props) {
  const fiches = plugins.filter((plugin) =>
    property.methods.some((methode) => methode.plugin === plugin.name),
  )

  return (
    <aside className="flex w-full shrink-0 flex-col gap-4 overflow-auto rounded border border-slate-300 bg-white p-3 text-sm sm:p-4 lg:w-96">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-900">{property.label}</h3>
        <button
          type="button"
          className="rounded border border-slate-300 px-2 py-1 text-xs"
          onClick={onClose}
        >
          fermer
        </button>
      </div>

      {property.description && (
        <section>
          <h4 className="text-xs uppercase text-slate-500">Ce que mesure cette propriété</h4>
          <p className="mt-1 text-slate-700">{property.description}</p>
        </section>
      )}

      <section>
        <h4 className="text-xs uppercase text-slate-500">Comment la lire</h4>
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <Ligne nom="unité">{property.unit || '—'}</Ligne>
          <Ligne nom="sens">{expliquerSens(property.direction)}</Ligne>
          <Ligne nom="plage souhaitable">
            {property.low === null || property.high === null
              ? 'non déclarée par le plugin'
              : `${formater(property, property.low)} à ${formater(property, property.high)} ${property.unit}`}
          </Ligne>
        </dl>
      </section>

      <section>
        <h4 className="text-xs uppercase text-slate-500">Valeur retenue</h4>
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <Ligne nom="moyenne">
            <span className="font-mono">{formater(property, property.mean)}</span> {property.unit}
          </Ligne>
          <Ligne nom="méthodes">{property.count}</Ligne>
          {property.spread !== null && (
            <Ligne nom="écart entre méthodes">
              <span className="font-mono">{formater(property, property.spread)}</span>{' '}
              {property.unit}
            </Ligne>
          )}
        </dl>
        {property.confidence !== null ? (
          <p className="mt-2 text-xs text-slate-500">
            Confiance retenue :{' '}
            <ConfidenceBadge
              confidence={property.confidence}
              label={property.confidence_label}
            />{' '}
            — c'est la plus basse des méthodes, car une valeur ne vaut pas mieux que le maillon
            le plus faible qui l'a produite.
          </p>
        ) : (
          <p className="mt-2 text-xs text-slate-500">
            Aucune de ces méthodes ne fournit d'indice de confiance. L'écart entre méthodes
            reste alors la seule mesure d'incertitude disponible.
          </p>
        )}
      </section>

      <section>
        <h4 className="text-xs uppercase text-slate-500">Détail par méthode</h4>
        <table className="mt-1 w-full text-left">
          <thead className="text-xs uppercase text-slate-500">
            <tr>
              <th className="py-1">méthode</th>
              <th>valeur</th>
              <th>confiance</th>
            </tr>
          </thead>
          <tbody>
            {property.methods.map((methode) => (
              <tr key={methode.plugin} className="border-t border-slate-200">
                <td className="py-1">
                  {methode.plugin}
                  <span className="ml-1 text-xs text-slate-500">v{methode.version}</span>
                </td>
                <td>
                  {methode.value === null ? (
                    <span className="text-xs text-slate-500">{methode.error}</span>
                  ) : methode.label !== null ? (
                    <span>{methode.label}</span>
                  ) : (
                    <span className="font-mono">{formater(property, methode.value)}</span>
                  )}
                </td>
                <td>
                  <ConfidenceBadge
                    confidence={methode.confidence}
                    label={methode.confidence_label}
                    details={methode.confidence_details}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {fiches.map((fiche) => (
        <section key={fiche.name}>
          <h4 className="text-xs uppercase text-slate-500">Modèle {fiche.name}</h4>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            {fiche.category && <Ligne nom="catégorie">{fiche.category}</Ligne>}
            <Ligne nom="version">{fiche.version}</Ligne>
            <Ligne nom="encodage">version {fiche.feature_version || '—'}</Ligne>
            <Ligne nom="descripteurs">
              <span className="font-mono text-xs">{fiche.descriptors.join(', ')}</span>
            </Ligne>
            {Object.entries(fiche.training).map(([cle, valeur]) => (
              <Ligne key={cle} nom={cle.replace(/_/g, ' ')}>
                {String(valeur)}
              </Ligne>
            ))}
          </dl>
        </section>
      ))}
    </aside>
  )
}

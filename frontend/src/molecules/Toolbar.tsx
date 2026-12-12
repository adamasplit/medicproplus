import { Fragment, type ReactNode } from 'react'

const ELEMENTS = ['C', 'N', 'O', 'S', 'P', 'F', 'Cl', 'Br', 'I', 'H']

const ORDERS = [
  { value: 1, label: 'simple' },
  { value: 2, label: 'double' },
  { value: 3, label: 'triple' },
]

type Props = {
  element: string
  order: number
  busy: boolean
  onElement: (element: string) => void
  onOrder: (order: number) => void
  onExport: (format: 'smiles' | 'mol') => void
  chaine: boolean
  onChaine: () => void
  onBenzene: () => void
}

function Segment({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-w-8 border-r border-slate-300 px-2 py-1 text-sm last:border-r-0 ${
        active ? 'bg-slate-700 text-white' : 'bg-white text-slate-700 hover:bg-slate-100'
      }`}
    >
      {children}
    </button>
  )
}

/** Les raccourcis, dans l'ordre où on les découvre en dessinant. */
const RACCOURCIS: [string, string][] = [
  ['Ctrl + clic', 'ajoute ou retire un atome de la sélection, sans changer son élément'],
  ['Ctrl + clic liaison', 'sélectionne les deux atomes de la liaison'],
  ['Ctrl + glisser', 'entoure des atomes et les ajoute à la sélection en cours'],
  ['Ctrl + A', 'sélectionne toute la molécule'],
  ['Suppr', "efface la sélection, ou l'atome et la liaison sélectionnés"],
  ['Échap', 'annule la sélection'],
  ['1 / 2 / 3', 'ordre de liaison : simple, double, triple (appliqué à la liaison choisie)'],
  ['C N O S P F I H', "change l'élément actif de la barre d'outils"],
  ['B', 'pose un benzène, accroché à l\'atome sélectionné'],
]

export default function Toolbar({
  element,
  order,
  busy,
  onElement,
  onOrder,
  onExport,
  chaine,
  onChaine,
  onBenzene,
}: Props) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex overflow-hidden rounded border border-slate-300">
          {ELEMENTS.map((symbole) => (
            <Segment
              key={symbole}
              active={symbole === element}
              onClick={() => onElement(symbole)}
            >
              {symbole}
            </Segment>
          ))}
        </div>

        <div className="flex overflow-hidden rounded border border-slate-300">
          {ORDERS.map((item) => (
            <Segment key={item.value} active={item.value === order} onClick={() => onOrder(item.value)}>
              {item.label}
            </Segment>
          ))}
        </div>

        <button
          type="button"
          onClick={onChaine}
          className={`rounded border px-2 py-1 text-sm ${
            chaine
              ? 'border-slate-700 bg-slate-700 text-white'
              : 'border-slate-300 bg-white text-slate-700'
          }`}
        >
          chaîne
        </button>

        <button
          type="button"
          className="rounded border border-slate-300 px-2 py-1 text-sm disabled:opacity-40"
          disabled={busy}
          onClick={onBenzene}
        >
          benzène
        </button>

        <div className="ml-auto flex gap-2">
          <button
            type="button"
            className="rounded border border-slate-300 px-2 py-1 text-sm disabled:opacity-40"
            disabled={busy}
            onClick={() => onExport('smiles')}
          >
            copier le SMILES
          </button>
          <button
            type="button"
            className="rounded border border-slate-300 px-2 py-1 text-sm disabled:opacity-40"
            disabled={busy}
            onClick={() => onExport('mol')}
          >
            enregistrer .mol
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Clique dans le vide pour poser un atome, sur un atome d'un autre élément pour le
        remplacer. Tire la pastille verte pour en accrocher un nouveau, ou pour relier deux
        atomes existants. Glisse un atome pour le déplacer,{' '}
        <kbd className="rounded border border-slate-300 px-1">Suppr</kbd> pour l'effacer.
        Glisse sur le fond pour entourer plusieurs atomes et les déplacer ensemble.
        {chaine
          ? ' Mode chaîne actif : chaque clic relie le nouvel atome au précédent.'
          : ' Le mode chaîne enchaîne les atomes au fil des clics.'}
      </p>

      {/* Replié par défaut : les raccourcis ne doivent pas repousser la
          molécule vers le bas, mais rester trouvables sans documentation. */}
      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer">Raccourcis clavier et souris</summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {RACCOURCIS.map(([touche, effet]) => (
            <Fragment key={touche}>
              <dt>
                <kbd className="rounded border border-slate-300 bg-white px-1">{touche}</kbd>
              </dt>
              <dd>{effet}</dd>
            </Fragment>
          ))}
        </dl>
      </details>
    </div>
  )
}

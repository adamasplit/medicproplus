import type { PropertyReport } from '../molecules/api'
import { borner, formater, score, valeurAuScore } from './scale'

type Props = {
  /** Entre trois et six propriétés, toutes munies d'une plage déclarée. */
  properties: PropertyReport[]
  onSelect?: (key: string) => void
  selected?: string | null
}

// Le cadre est plus large que haut : les étiquettes latérales portent trois
// lignes de texte, et un cadre carré les tronquait.
const VUE = { largeur: 580, hauteur: 400 }
const CENTRE_X = VUE.largeur / 2
const CENTRE_Y = VUE.hauteur / 2
const RAYON = 108
const RAYON_ETIQUETTE = 1.22
const ANNEAUX = [0.25, 0.5, 0.75, 1]
const TAILLE_REPERE = 4

function point(index: number, total: number, rayon: number) {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / total
  return {
    x: CENTRE_X + RAYON * rayon * Math.cos(angle),
    y: CENTRE_Y + RAYON * rayon * Math.sin(angle),
    angle,
  }
}

/** La graduation se place entre deux axes, là où aucune ligne ne la traverse. */
function graduation(total: number, rayon: number) {
  const angle = -Math.PI / 2 + Math.PI / total
  return {
    x: CENTRE_X + RAYON * rayon * Math.cos(angle),
    y: CENTRE_Y + RAYON * rayon * Math.sin(angle),
  }
}

function polygone(points: { x: number; y: number }[]): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
}

export default function PropertyRadar({ properties, onSelect, selected }: Props) {
  const total = properties.length

  const sommets = properties.map((propriete, index) => {
    const moyenne = propriete.mean === null ? null : borner(score(propriete, propriete.mean) ?? 0)
    const bas =
      propriete.minimum === null ? null : borner(score(propriete, propriete.minimum) ?? 0)
    const haut =
      propriete.maximum === null ? null : borner(score(propriete, propriete.maximum) ?? 0)
    return {
      propriete,
      index,
      moyenne,
      // Le sens de lecture peut inverser l'ordre : on range après coup.
      bas: bas !== null && haut !== null ? Math.min(bas, haut) : null,
      haut: bas !== null && haut !== null ? Math.max(bas, haut) : null,
    }
  })

  const mesures = sommets.filter((sommet) => sommet.moyenne !== null)

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${VUE.largeur} ${VUE.hauteur}`}
        className="h-[360px] w-full"
        role="img"
        aria-label={`Profil de la molécule sur ${total} propriétés, chaque axe allant du moins favorable au centre au plus favorable au bord.`}
      >
        {/* Grille : des anneaux volontairement discrets, qui ne doivent pas
            concurrencer la donnée. */}
        {ANNEAUX.map((anneau) => (
          <polygon
            key={anneau}
            points={polygone(properties.map((_, index) => point(index, total, anneau)))}
            fill={anneau === 1 ? 'var(--chart-band)' : 'none'}
            stroke="var(--chart-grid)"
            strokeWidth={1}
          />
        ))}

        {/* Graduation radiale : la même pour tous les axes, puisque chacun est
            ramené à sa plage souhaitable. Le halo blanc garde les chiffres
            lisibles par-dessus la grille. */}
        {[0, ...ANNEAUX].map((anneau) => {
          const repere = graduation(total, anneau)
          return (
            // Un fond plein, et pas un simple halo : la graduation croise la
            // courbe dès que la molécule est bonne sur ces deux axes.
            <g key={`graduation-${anneau}`} pointerEvents="none">
              <rect
                x={repere.x + 2}
                y={repere.y - 6}
                width={30}
                height={12}
                rx={2}
                fill="var(--surface-1)"
                fillOpacity={0.92}
              />
              <text
                x={repere.x + 5}
                y={repere.y}
                fontSize={9}
                fill="var(--text-secondary)"
                dominantBaseline="middle"
              >
                {anneau * 100} %
              </text>
            </g>
          )
        })}

        {properties.map((_, index) => {
          const bord = point(index, total, 1)
          return (
            <line
              key={index}
              x1={CENTRE_X}
              y1={CENTRE_Y}
              x2={bord.x}
              y2={bord.y}
              stroke="var(--chart-grid)"
              strokeWidth={1}
            />
          )
        })}

        {/* Un repère perpendiculaire à chaque niveau, sur chaque axe : sans
            eux, la graduation n'existerait que le long du rayon chiffré, et
            les autres axes se liraient à l'estime. */}
        {properties.map((_, index) =>
          ANNEAUX.map((anneau) => {
            const niveau = point(index, total, anneau)
            const ecartX = -Math.sin(niveau.angle) * TAILLE_REPERE
            const ecartY = Math.cos(niveau.angle) * TAILLE_REPERE
            return (
              <line
                key={`repere-${index}-${anneau}`}
                x1={niveau.x - ecartX}
                y1={niveau.y - ecartY}
                x2={niveau.x + ecartX}
                y2={niveau.y + ecartY}
                stroke="var(--text-secondary)"
                strokeOpacity={0.5}
                strokeWidth={1}
              />
            )
          }),
        )}

        {/* Surface du profil moyen. */}
        {mesures.length >= 3 && (
          <polygon
            points={polygone(
              mesures.map((sommet) => point(sommet.index, total, sommet.moyenne as number)),
            )}
            fill="var(--series-1)"
            fillOpacity={0.12}
            stroke="var(--series-1)"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        )}

        {/* Dispersion entre méthodes : un segment le long de chaque axe, du
            minimum au maximum. Tant qu'aucun modèle ne fournit d'intervalle de
            confiance, c'est la seule incertitude dont on dispose. */}
        {sommets.map((sommet) =>
          sommet.bas !== null && sommet.haut !== null && sommet.haut - sommet.bas > 0.01 ? (
            <line
              key={`dispersion-${sommet.propriete.key}`}
              x1={point(sommet.index, total, sommet.bas).x}
              y1={point(sommet.index, total, sommet.bas).y}
              x2={point(sommet.index, total, sommet.haut).x}
              y2={point(sommet.index, total, sommet.haut).y}
              stroke="var(--series-1)"
              strokeOpacity={0.45}
              strokeWidth={6}
              strokeLinecap="round"
            />
          ) : null,
        )}

        {/* Marqueurs et étiquettes. */}
        {sommets.map((sommet) => {
          if (sommet.moyenne === null) return null
          const position = point(sommet.index, total, sommet.moyenne)
          const etiquette = point(sommet.index, total, RAYON_ETIQUETTE)
          const ancrage =
            Math.abs(etiquette.x - CENTRE_X) < 12
              ? 'middle'
              : etiquette.x > CENTRE_X
                ? 'start'
                : 'end'
          const actif = sommet.propriete.key === selected

          return (
            <g
              key={sommet.propriete.key}
              className="cursor-pointer"
              onClick={() => onSelect?.(sommet.propriete.key)}
            >
              <title>
                {`${sommet.propriete.label} : ${formater(sommet.propriete, sommet.propriete.mean)} ${sommet.propriete.unit}`}
              </title>
              <circle
                cx={position.x}
                cy={position.y}
                r={actif ? 6 : 4.5}
                fill="var(--series-1)"
                stroke="var(--surface-1)"
                strokeWidth={2}
              />
              <text
                x={etiquette.x}
                y={etiquette.y - 4}
                textAnchor={ancrage}
                fontSize={11}
                fill="var(--text-secondary)"
              >
                {sommet.propriete.label}
              </text>
              <text
                x={etiquette.x}
                y={etiquette.y + 9}
                textAnchor={ancrage}
                fontSize={11}
                fontWeight={600}
                fill="var(--text-primary)"
              >
                {formater(sommet.propriete, sommet.propriete.mean)} {sommet.propriete.unit}
              </text>
              <text
                x={etiquette.x}
                y={etiquette.y + 21}
                textAnchor={ancrage}
                fontSize={9}
                fill="var(--text-secondary)"
              >
                {formater(sommet.propriete, valeurAuScore(sommet.propriete, 0))}
                {' → '}
                {formater(sommet.propriete, valeurAuScore(sommet.propriete, 1))}
              </text>
            </g>
          )
        })}
      </svg>

      <figcaption className="text-xs text-slate-500">
        Chaque axe va du moins favorable, au centre, au plus favorable, au bord de la zone
        grisée, avec sous chaque étiquette les deux valeurs correspondantes. La graduation
        radiale donne la position dans la plage souhaitée. Le trait épais sur l'axe montre
        l'écart entre les méthodes.
      </figcaption>
    </figure>
  )
}

import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

import type { MoleculeState } from './api'
import { VIEW, type Point, type Positions } from './layout'

type Props = {
  molecule: MoleculeState
  positions: Positions
  selectedAtom: number | null
  selectedBond: number | null
  /** Sélection multiple, construite au lasso : ces atomes se déplacent ensemble. */
  selectedAtoms: number[]
  /** `additif` vaut vrai quand Ctrl (ou Cmd) est enfoncé : la sélection
   *  existante est alors conservée au lieu d'être remplacée. */
  onSelectAtoms: (atomIds: number[], additif: boolean) => void
  onMoveMany: (delta: Point) => void
  onAtomClick: (atomId: number, additif: boolean) => void
  onAtomMove: (atomId: number, point: Point) => void
  onBondClick: (bondId: number, additif: boolean) => void
  onBackgroundClick: (point: Point) => void
  /** Pastille verte tirée jusque sur un autre atome : on les relie. */
  onLinkToAtom: (fromId: number, toId: number) => void
  /** Pastille verte lâchée dans le vide : on crée un atome déjà lié. */
  onLinkToPoint: (fromId: number, point: Point) => void
}

const RADIUS = 17
const HANDLE = 7
const DRAG_THRESHOLD = 3

/** Coordonnées écran vers coordonnées du SVG, quelle que soit la taille affichée. */
function toSvgPoint(
  svg: SVGSVGElement | null,
  event: { clientX: number; clientY: number },
): Point | null {
  const matrix = svg?.getScreenCTM()
  if (!svg || !matrix) return null
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  return { x: point.x, y: point.y }
}

/** Le label d'un atome : « C », « CH3 », « OH ». */
function label(element: string, hydrogens: number): string {
  if (hydrogens === 0) return element
  return `${element}H${hydrogens > 1 ? hydrogens : ''}`
}

export default function MoleculeCanvas({
  molecule,
  positions,
  selectedAtom,
  selectedBond,
  selectedAtoms,
  onSelectAtoms,
  onMoveMany,
  onAtomClick,
  onAtomMove,
  onBondClick,
  onBackgroundClick,
  onLinkToAtom,
  onLinkToPoint,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  // Déplacement d'un atome. `moved` distingue le clic du glissement : sans ça,
  // sélectionner un atome et le bouger seraient le même geste.
  const drag = useRef<{
    atomId: number
    start: Point
    dernier: Point
    moved: boolean
    additif: boolean
  } | null>(null)
  // Lasso : un glissement sur le fond sélectionne, un simple clic pose un atome.
  const lasso = useRef<{ depart: Point; additif: boolean } | null>(null)
  const [cadre, setCadre] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const [link, setLink] = useState<{ from: number; to: Point } | null>(null)

  const atomAt = (point: Point): number | null => {
    for (const atom of molecule.atoms) {
      const position = positions[atom.id]
      if (!position) continue
      if (Math.hypot(position.x - point.x, position.y - point.y) <= RADIUS + 6) return atom.id
    }
    return null
  }

  const startDrag = (event: ReactPointerEvent<SVGGElement>, atomId: number) => {
    const point = toSvgPoint(svgRef.current, event)
    if (!point) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      atomId,
      start: point,
      dernier: point,
      moved: false,
      additif: event.ctrlKey || event.metaKey,
    }
  }

  const startLink = (event: ReactPointerEvent<SVGCircleElement>, atomId: number) => {
    const point = toSvgPoint(svgRef.current, event)
    if (!point) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    setLink({ from: atomId, to: point })
  }

  const handleMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const point = toSvgPoint(svgRef.current, event)
    if (!point) return

    if (link) {
      setLink({ from: link.from, to: point })
      return
    }

    if (lasso.current) {
      const depart = lasso.current.depart
      setCadre({
        x: Math.min(depart.x, point.x),
        y: Math.min(depart.y, point.y),
        w: Math.abs(point.x - depart.x),
        h: Math.abs(point.y - depart.y),
      })
      return
    }

    const current = drag.current
    if (!current) return
    const distance = Math.hypot(point.x - current.start.x, point.y - current.start.y)
    if (distance > DRAG_THRESHOLD) current.moved = true
    if (current.moved) {
      // Un atome pris dans la sélection entraîne toute la sélection avec lui.
      if (selectedAtoms.length > 1 && selectedAtoms.includes(current.atomId)) {
        onMoveMany({ x: point.x - current.dernier.x, y: point.y - current.dernier.y })
      } else {
        onAtomMove(current.atomId, point)
      }
      current.dernier = point
    }
  }

  const handleUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (lasso.current) {
      const { depart, additif } = lasso.current
      const point = toSvgPoint(svgRef.current, event) ?? depart
      lasso.current = null
      setCadre(null)

      const distance = Math.hypot(point.x - depart.x, point.y - depart.y)
      if (distance <= DRAG_THRESHOLD) {
        onBackgroundClick(depart)
        return
      }

      const x1 = Math.min(depart.x, point.x)
      const x2 = Math.max(depart.x, point.x)
      const y1 = Math.min(depart.y, point.y)
      const y2 = Math.max(depart.y, point.y)
      onSelectAtoms(
        molecule.atoms
          .filter((atom) => {
            const position = positions[atom.id]
            return (
              position &&
              position.x >= x1 &&
              position.x <= x2 &&
              position.y >= y1 &&
              position.y <= y2
            )
          })
          .map((atom) => atom.id),
        additif,
      )
      return
    }

    if (link) {
      const point = toSvgPoint(svgRef.current, event) ?? link.to
      const cible = atomAt(point)
      const depart = link.from
      setLink(null)
      if (cible === null) onLinkToPoint(depart, point)
      else if (cible !== depart) onLinkToAtom(depart, cible)
      return
    }

    const current = drag.current
    drag.current = null
    if (current && !current.moved) onAtomClick(current.atomId, current.additif)
  }

  const dropTarget = link ? atomAt(link.to) : null
  const source = link ? positions[link.from] : null

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
      className="h-56 w-full touch-none select-none rounded border border-slate-300 bg-white sm:h-72 lg:h-[380px]"
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerLeave={handleUp}
    >
      <rect
        x={0}
        y={0}
        width={VIEW.width}
        height={VIEW.height}
        fill="transparent"
        onPointerDown={(event) => {
          const point = toSvgPoint(svgRef.current, event)
          if (!point) return
          event.currentTarget.setPointerCapture(event.pointerId)
          lasso.current = { depart: point, additif: event.ctrlKey || event.metaKey }
        }}
      />

      {cadre && (
        <rect
          x={cadre.x}
          y={cadre.y}
          width={cadre.w}
          height={cadre.h}
          fill="var(--series-1)"
          fillOpacity={0.08}
          stroke="var(--series-1)"
          strokeWidth={1}
          strokeDasharray="4 3"
          pointerEvents="none"
        />
      )}

      {molecule.bonds.map((bond) => {
        const from = positions[bond.a]
        const to = positions[bond.b]
        if (!from || !to) return null

        const dx = to.x - from.x
        const dy = to.y - from.y
        const length = Math.hypot(dx, dy) || 1
        // Perpendiculaire à la liaison, pour écarter les traits d'une double.
        const shiftX = (-dy / length) * 4
        const shiftY = (dx / length) * 4
        const offsets = bond.order === 1 ? [0] : bond.order === 2 ? [-1, 1] : [-1, 0, 1]
        const selected =
          bond.id === selectedBond ||
          (selectedAtoms.includes(bond.a) && selectedAtoms.includes(bond.b))

        return (
          <g
            key={bond.id}
            className="cursor-pointer"
            onClick={(event) => {
              event.stopPropagation()
              onBondClick(bond.id, event.ctrlKey || event.metaKey)
            }}
          >
            {/* trait large et invisible : la liaison reste facile à viser */}
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="transparent" strokeWidth={14} />
            {offsets.map((offset) => (
              <line
                key={offset}
                x1={from.x + shiftX * offset}
                y1={from.y + shiftY * offset}
                x2={to.x + shiftX * offset}
                y2={to.y + shiftY * offset}
                stroke={selected ? '#2563eb' : '#334155'}
                strokeWidth={selected ? 3 : 2}
              />
            ))}
          </g>
        )
      })}

      {link && source && (
        <line
          x1={source.x}
          y1={source.y}
          x2={link.to.x}
          y2={link.to.y}
          stroke="#16a34a"
          strokeWidth={2}
          strokeDasharray="5 4"
          pointerEvents="none"
        />
      )}

      {molecule.atoms.map((atom) => {
        const position = positions[atom.id]
        if (!position) return null

        const selected = atom.id === selectedAtom
        const cible = atom.id === dropTarget && atom.id !== link?.from
        const saturated = atom.free_valence === 0
        const showHandle = !link && (hovered === atom.id || selected)

        return (
          <g
            key={atom.id}
            className="cursor-pointer"
            onPointerDown={(event) => startDrag(event, atom.id)}
            onPointerEnter={() => setHovered(atom.id)}
            onPointerLeave={() => setHovered((current) => (current === atom.id ? null : current))}
          >
            {selectedAtoms.includes(atom.id) && (
              <circle
                cx={position.x}
                cy={position.y}
                r={RADIUS + 5}
                fill="none"
                stroke="var(--series-1)"
                strokeWidth={1.5}
                strokeDasharray="3 3"
              />
            )}
            <circle
              cx={position.x}
              cy={position.y}
              r={RADIUS}
              fill={cible ? '#dcfce7' : 'white'}
              stroke={cible ? '#16a34a' : selected ? '#2563eb' : saturated ? '#94a3b8' : '#334155'}
              strokeWidth={selected || cible ? 3 : 1.5}
            />
            <text
              x={position.x}
              y={position.y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={13}
              fill="#0f172a"
              pointerEvents="none"
            >
              {label(atom.element, atom.implicit_hydrogens)}
            </text>

            {showHandle && (
              <>
                <circle
                  cx={position.x + 13}
                  cy={position.y - 13}
                  r={HANDLE}
                  fill="#16a34a"
                  className="cursor-crosshair"
                  onPointerDown={(event) => startLink(event, atom.id)}
                />
                <text
                  x={position.x + 13}
                  y={position.y - 13}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={11}
                  fill="white"
                  pointerEvents="none"
                >
                  +
                </text>
              </>
            )}
          </g>
        )
      })}
    </svg>
  )
}

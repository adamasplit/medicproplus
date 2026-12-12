// Les positions des atomes n'existent que dans le navigateur. Le backend ne
// stocke aucune coordonnée : une molécule est un graphe, sa mise en page est
// une affaire d'affichage. Comme les identifiants d'atomes sont stables, les
// positions survivent à toutes les mises à jour venues du serveur.

import type { MoleculeState } from './api'

export type Point = { x: number; y: number }
export type Positions = Record<number, Point>

export const VIEW = { width: 800, height: 420 }

const BOND_LENGTH = 62
const MARGE_LAYOUT = 48
const ECHELLE_MAX = 42
const MARGIN = 24

/** Où poser le prochain atome créé, quand on le sait d'avance. */
export type Hint =
  | { kind: 'point'; x: number; y: number } // clic dans le vide
  | { kind: 'near'; parentId: number } // clic sur un atome existant

export function clamp(point: Point): Point {
  return {
    x: Math.min(Math.max(point.x, MARGIN), VIEW.width - MARGIN),
    y: Math.min(Math.max(point.y, MARGIN), VIEW.height - MARGIN),
  }
}

function countBonds(state: MoleculeState, atomId: number): number {
  return state.bonds.filter((bond) => bond.a === atomId || bond.b === atomId).length
}

/** Une place libre autour de l'atome d'ancrage, à la façon d'un hexagone. */
function aroundParent(parent: Point, bondCount: number): Point {
  const angle = (bondCount - 1) * (Math.PI / 3) - Math.PI / 6
  return clamp({
    x: parent.x + BOND_LENGTH * Math.cos(angle),
    y: parent.y + BOND_LENGTH * Math.sin(angle),
  })
}

/** Position de repli, en cercle, pour les atomes arrivés sans qu'on les pose. */
function onCircle(index: number, total: number): Point {
  const angle = (2 * Math.PI * index) / Math.max(total, 1)
  return {
    x: VIEW.width / 2 + 150 * Math.cos(angle),
    y: VIEW.height / 2 + 120 * Math.sin(angle),
  }
}

/**
 * Complète les positions manquantes après une réponse du serveur.
 *
 * L'indication ne sert qu'au premier atome nouveau : une opération n'en crée
 * jamais plus d'un. Les suivants, s'il y en a (molécule rechargée), tombent
 * sur le cercle de repli.
 */
export function placeMissing(
  state: MoleculeState,
  positions: Positions,
  hint: Hint | null,
): Positions {
  const next: Positions = { ...positions }
  let hintUsed = false

  state.atoms.forEach((atom, index) => {
    if (next[atom.id]) return

    if (hint && !hintUsed) {
      hintUsed = true
      if (hint.kind === 'point') {
        next[atom.id] = clamp({ x: hint.x, y: hint.y })
        return
      }
      const parent = next[hint.parentId]
      if (parent) {
        next[atom.id] = aroundParent(parent, countBonds(state, hint.parentId))
        return
      }
    }

    next[atom.id] = onCircle(index, state.atoms.length)
  })

  return next
}

/**
 * Ramène une disposition calculée par RDKit à la taille de la vue.
 *
 * RDKit travaille dans ses propres unités, avec l'axe des ordonnées vers le
 * haut, alors qu'un SVG le prend vers le bas. On cadre donc la molécule dans
 * la vue en conservant les proportions : sans ça, les cycles seraient écrasés
 * et les angles de liaison faux.
 */
export function depuisRdkit(positions: { atom_id: number; x: number; y: number }[]): Positions {
  if (positions.length === 0) return {}
  if (positions.length === 1) {
    return { [positions[0].atom_id]: { x: VIEW.width / 2, y: VIEW.height / 2 } }
  }

  const xs = positions.map((p) => p.x)
  const ys = positions.map((p) => p.y)
  const largeur = Math.max(...xs) - Math.min(...xs)
  const hauteur = Math.max(...ys) - Math.min(...ys)

  const utile = { x: VIEW.width - 2 * MARGE_LAYOUT, y: VIEW.height - 2 * MARGE_LAYOUT }
  // Une molécule linéaire a une hauteur nulle : on borne l'échelle pour ne pas
  // diviser par zéro, et pour qu'une petite molécule ne soit pas étirée.
  const echelle = Math.min(
    largeur > 0.01 ? utile.x / largeur : ECHELLE_MAX,
    hauteur > 0.01 ? utile.y / hauteur : ECHELLE_MAX,
    ECHELLE_MAX,
  )

  const centreX = (Math.max(...xs) + Math.min(...xs)) / 2
  const centreY = (Math.max(...ys) + Math.min(...ys)) / 2

  const resultat: Positions = {}
  for (const position of positions) {
    resultat[position.atom_id] = clamp({
      x: VIEW.width / 2 + (position.x - centreX) * echelle,
      y: VIEW.height / 2 - (position.y - centreY) * echelle,
    })
  }
  return resultat
}

/** Place les atomes d'un cycle en polygone régulier autour d'un centre. */
export function placerCycle(ids: number[], centre: Point): Positions {
  const rayon = 46
  const resultat: Positions = {}
  ids.forEach((id, rang) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * rang) / ids.length
    resultat[id] = clamp({
      x: centre.x + rayon * Math.cos(angle),
      y: centre.y + rayon * Math.sin(angle),
    })
  })
  return resultat
}

/**
 * Borne un déplacement de groupe pour que l'ensemble reste dans la vue.
 *
 * C'est le vecteur qui est borné, pas chaque atome : en bornant atome par
 * atome, ceux qui touchent le bord s'arrêteraient pendant que les autres
 * continuent, et la molécule s'écraserait contre la paroi.
 */
export function bornerDeplacement(points: Point[], delta: Point): Point {
  if (points.length === 0) return delta
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  return {
    x: Math.min(Math.max(delta.x, MARGIN - Math.min(...xs)), VIEW.width - MARGIN - Math.max(...xs)),
    y: Math.min(
      Math.max(delta.y, MARGIN - Math.min(...ys)),
      VIEW.height - MARGIN - Math.max(...ys),
    ),
  }
}

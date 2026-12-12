// Mise à l'échelle des propriétés pour l'affichage.
//
// Les propriétés n'ont pas la même unité : un log de solubilité, des mg/kg
// de DL50, des nanomolaires d'activité. Pour les poser sur des axes communs,
// chaque plugin déclare dans sa fiche la plage souhaitable de la propriété et
// le sens de lecture. Rien n'est décidé ici en silence : la plage voyage avec
// la valeur et reste consultable dans les métadonnées.

import type { PropertyReport } from '../molecules/api'

export type Echelle = Pick<PropertyReport, 'low' | 'high' | 'direction' | 'unit' | 'decimals'>

/** Une propriété ne peut rejoindre un axe que si sa plage est déclarée. */
export function aUneEchelle(propriete: Echelle): boolean {
  return propriete.low !== null && propriete.high !== null && propriete.high !== propriete.low
}

/**
 * Position d'une valeur sur son axe, de 0 au centre à 1 au bord.
 *
 * Convention retenue : **vers l'extérieur signifie toujours meilleur**, quel
 * que soit le sens de la propriété. Sans cette règle, un polygone mélangerait
 * des axes où grand est bon et d'autres où grand est mauvais, et sa forme ne
 * voudrait plus rien dire. Les valeurs brutes restent affichées à côté.
 */
export function score(propriete: Echelle, valeur: number): number | null {
  if (!aUneEchelle(propriete)) return null
  const bas = propriete.low as number
  const haut = propriete.high as number
  const etendue = haut - bas

  if (propriete.direction === 'lower') return (haut - valeur) / etendue
  if (propriete.direction === 'in_range') {
    const centre = (bas + haut) / 2
    return 1 - (2 * Math.abs(valeur - centre)) / etendue
  }
  return (valeur - bas) / etendue
}

export function borner(valeur: number): number {
  return Math.min(Math.max(valeur, 0), 1)
}

/** Vrai si la valeur tombe hors de la plage déclarée. */
export function horsPlage(propriete: Echelle, valeur: number): boolean {
  const position = score(propriete, valeur)
  return position !== null && (position < 0 || position > 1)
}

export function formater(propriete: Echelle, valeur: number | null): string {
  if (valeur === null) return '—'
  return valeur.toFixed(propriete.decimals ?? 2)
}

const SENS: Record<string, string> = {
  higher: 'une valeur élevée est préférable',
  lower: 'une valeur basse est préférable',
  in_range: 'une valeur au milieu de la plage est préférable',
}

export function expliquerSens(direction: string): string {
  return SENS[direction] ?? SENS.in_range
}

/**
 * La valeur brute qui correspond à une extrémité de l'axe.
 *
 * Un axe va de 0 (le moins favorable) à 1 (le plus favorable) ; selon le sens
 * de la propriété, ces deux bouts ne tombent pas sur la même borne de la
 * plage. Pour une propriété dont l'optimum est au milieu, les extrémités ne
 * correspondent à aucune valeur unique : la fonction renvoie alors null et
 * l'interface s'en tient aux mots.
 */
export function valeurAuScore(propriete: Echelle, score: number): number | null {
  if (!aUneEchelle(propriete)) return null
  const bas = propriete.low as number
  const haut = propriete.high as number
  if (propriete.direction === 'higher') return bas + score * (haut - bas)
  if (propriete.direction === 'lower') return haut - score * (haut - bas)
  return null
}

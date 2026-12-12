// Contrat avec le backend. Il reflète backend/app/molecules/schemas.py :
// toute modification là-bas doit être répercutée ici.

export type Atom = {
  id: number
  element: string
  charge: number
  used_valence: number
  free_valence: number
  implicit_hydrogens: number
}

export type Bond = {
  id: number
  a: number
  b: number
  order: number
}

export type MoleculeState = {
  id: string
  atoms: Atom[]
  bonds: Bond[]
  formula: string
}

export type AddAtomPayload = {
  element: string
  charge?: number
  bonded_to?: number | null
  order?: number
}

export type AddBondPayload = {
  a: number
  b: number
  order: number
}

// Le backend renvoie {detail: "..."} quand une règle de chimie refuse
// l'opération, et {detail: [...]} quand la requête elle-même est mal formée
// (validation pydantic). Les deux doivent finir en message lisible.
async function readError(response: Response): Promise<string> {
  try {
    const body = await response.json()
    if (typeof body.detail === 'string') return body.detail
    if (Array.isArray(body.detail)) {
      return body.detail.map((item: { msg?: string }) => item.msg ?? '').join(', ')
    }
  } catch {
    // réponse vide ou non JSON, on retombe sur le code HTTP
  }
  return `${response.status} ${response.statusText}`
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  })
  if (!response.ok) throw new Error(await readError(response))
  return (await response.json()) as T
}

export const createMolecule = () => request<MoleculeState>('/api/molecules', { method: 'POST' })

export const fetchMolecule = (id: string) => request<MoleculeState>(`/api/molecules/${id}`)

export const addAtom = (id: string, payload: AddAtomPayload) =>
  request<MoleculeState>(`/api/molecules/${id}/atoms`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })

export const addBond = (id: string, payload: AddBondPayload) =>
  request<MoleculeState>(`/api/molecules/${id}/bonds`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })

export const removeAtom = (id: string, atomId: number) =>
  request<MoleculeState>(`/api/molecules/${id}/atoms/${atomId}`, { method: 'DELETE' })

export const removeBond = (id: string, bondId: number) =>
  request<MoleculeState>(`/api/molecules/${id}/bonds/${bondId}`, { method: 'DELETE' })

export const setBondOrder = (id: string, bondId: number, order: number) =>
  request<MoleculeState>(`/api/molecules/${id}/bonds/${bondId}`, {
    method: 'PATCH',
    body: JSON.stringify({ order }),
  })

// --- plugins de prédiction et export ---

export type PluginProperty = {
  key: string
  label: string
  unit: string
  description: string
  low: number | null
  high: number | null
  direction: string
  decimals: number
  kind: string
  classes: string[]
}

export type Plugin = {
  name: string
  version: string
  /** La grande catégorie de propriété, donnée par le rangement dans plugins/. */
  category: string
  status: string
  ready: boolean
  properties: PluginProperty[]
  descriptors: string[]
  feature_version: string
  training: Record<string, unknown>
}

/** Ce qu'une méthode a répondu pour une propriété. */
export type MethodValue = {
  plugin: string
  version: string
  value: number | null
  /** Rempli pour une propriété de type classe : le nom de la classe prédite. */
  label: string | null
  confidence: number | null
  confidence_label: string | null
  confidence_details: Record<string, number> | null
  error: string | null
}

export type Vote = { label: string; count: number }

/** Une propriété, vue par toutes les méthodes qui savent la prédire. */
export type PropertyReport = {
  key: string
  label: string
  unit: string
  description: string
  low: number | null
  high: number | null
  direction: string
  decimals: number
  /** « number » ou « class » : une classe ne se moyenne pas, elle se vote. */
  kind: string
  classes: string[]
  mean: number | null
  minimum: number | null
  maximum: number | null
  spread: number | null
  count: number
  /** La plus basse des confiances : une valeur ne vaut pas mieux que la
   *  méthode la moins sûre qui a servi à la produire. */
  confidence: number | null
  confidence_label: string | null
  warning: string | null
  votes: Vote[]
  methods: MethodValue[]
}

export type PredictionReport = {
  molecule_id: string
  formula: string
  properties: PropertyReport[]
}

/** Un descripteur calculé sur la molécule, avec son explication. */
export type MoleculeDescriptor = {
  key: string
  label: string
  unit: string
  description: string
  value: number
}

export type ExportResult = { format: string; filename: string; content: string }

export const importSmiles = (smiles: string) =>
  request<MoleculeState>('/api/molecules/import', {
    method: 'POST',
    body: JSON.stringify({ smiles }),
  })

export const exportMolecule = (id: string, format: 'smiles' | 'mol') =>
  request<ExportResult>(`/api/molecules/${id}/export?format=${format}`)

export const fetchPlugins = () => request<Plugin[]>('/api/plugins')

export const fetchDescriptors = (id: string) =>
  request<MoleculeDescriptor[]>(`/api/molecules/${id}/descriptors`)

export const runPredictions = (id: string, plugins?: string[]) =>
  request<PredictionReport>(`/api/molecules/${id}/predictions`, {
    method: 'POST',
    body: JSON.stringify(plugins ? { plugins } : {}),
  })

// --- disposition et outils d'édition ---

export type AtomPosition = { atom_id: number; x: number; y: number }

export const fetchLayout = (id: string) =>
  request<{ positions: AtomPosition[] }>(`/api/molecules/${id}/layout`)

export const setElement = (id: string, atomId: number, element: string) =>
  request<MoleculeState>(`/api/molecules/${id}/atoms/${atomId}`, {
    method: 'PATCH',
    body: JSON.stringify({ element }),
  })

export const addRing = (
  id: string,
  payload: { size?: number; aromatic?: boolean; attach_to?: number | null },
) =>
  request<MoleculeState>(`/api/molecules/${id}/rings`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })

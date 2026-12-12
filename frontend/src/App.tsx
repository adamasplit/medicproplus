import Workspace from './Workspace'

export default function App() {
  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-900">
      <header className="flex items-baseline gap-3 border-b border-slate-300 bg-white px-4 py-3">
        <h1 className="text-lg font-semibold">MedicPropLus</h1>
        <span className="text-sm text-slate-500">
          éditeur de molécules et prédiction de propriétés
        </span>
      </header>

      <main className="flex min-h-0 flex-1 flex-col p-4">
        <Workspace />
      </main>
    </div>
  )
}

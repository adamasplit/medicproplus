import Workspace from './Workspace'

export default function App() {
  return (
    // h-dvh et non h-screen : sur mobile, 100vh compte la barre d'adresse du
    // navigateur, et le bas de la page passe alors sous l'écran.
    <div className="flex h-dvh flex-col bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-baseline gap-x-3 border-b border-slate-300 bg-white px-3 py-2 sm:px-4 sm:py-3">
        <h1 className="text-lg font-semibold">MedicPropLus</h1>
        <span className="text-sm text-slate-500">
          éditeur de molécules et prédiction de propriétés
        </span>
      </header>

      {/* La mise en page est en colonne sous lg : la page défile alors en
          entier, au lieu de comprimer chaque panneau dans un écran de
          téléphone. À partir de lg, les panneaux défilent chacun de leur côté. */}
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2 sm:p-3 lg:overflow-hidden lg:p-4">
        <Workspace />
      </main>
    </div>
  )
}

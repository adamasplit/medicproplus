"""Point d'entrée de l'API.

En développement, depuis `backend/` :

    uvicorn app.main:app --reload --port 8000

Le front appelle `/api/...` et Vite transmet vers ce port, il n'y a donc pas
de CORS à configurer en développement.

En production, ce même serveur sert aussi l'interface construite, et il n'y a
donc qu'un seul service à déployer :

    cd frontend && npm run build
    cd backend && uvicorn app.main:app --host 0.0.0.0 --port 8000

Garder une origine unique dans les deux cas est un choix et pas une commodité.
Le front appelle `/api/...` en chemin relatif : rien ne change donc entre les
deux modes, aucune URL d'API ne circule dans le code du front, et il n'y a
jamais de CORS à ouvrir. C'est aussi une surface d'attaque en moins, puisque
l'API n'a pas besoin d'accepter des requêtes venues d'une autre origine.
"""

import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.molecules.molecule import MoleculeError
from app.molecules.routes import router as molecules_router
from app.predictions.routes import router as predictions_router

app = FastAPI(title="MedicPropLus")
app.include_router(molecules_router)
app.include_router(predictions_router)


@app.exception_handler(MoleculeError)
async def handle_molecule_error(request: Request, error: MoleculeError) -> JSONResponse:
    """Une règle de chimie refusée n'est pas une panne du serveur.

    D'où le 422 plutôt qu'un 500 : le front sait qu'il doit afficher le
    message à l'utilisateur et non signaler un bug. L'atome en cause voyage
    avec le message, pour que l'interface puisse le désigner (F1.3, F3.4).
    """
    return JSONResponse(
        status_code=422,
        content={"detail": str(error), "atom_id": error.atom_id},
    )


@app.get("/api/health")
def health() -> dict[str, str]:
    """Sert à vérifier que le serveur répond, sans toucher aux molécules."""
    return {"status": "ok"}


def frontend_dir() -> Path:
    """Le dossier de l'interface construite par `npm run build`.

    Surchargeable par `MEDICPL_FRONTEND_DIR`, comme `MEDICPL_PLUGINS_DIR` l'est
    pour les plugins : un déploiement peut ranger les fichiers ailleurs que
    dans l'arborescence des sources.
    """
    surcharge = os.environ.get("MEDICPL_FRONTEND_DIR")
    if surcharge:
        return Path(surcharge)
    return Path(__file__).resolve().parents[2] / "frontend" / "dist"


# Monté en dernier, et volontairement : la racine attrape tout ce qui n'est pas
# déjà une route, elle doit donc passer après `/api/...`, `/docs` et
# `/openapi.json`, qui sont enregistrés plus haut et gagnent donc la
# correspondance.
#
# Le montage est conditionnel parce qu'en développement le dossier n'existe
# pas : `StaticFiles` refuserait de démarrer sur un dossier absent, et l'API
# doit pouvoir tourner seule pendant que Vite sert l'interface.
#
# `html=True` fait répondre `index.html` à la racine. L'interface n'a pas de
# routage côté client, il n'y a donc pas d'autre chemin à rattraper.
_interface = frontend_dir()
if (_interface / "index.html").is_file():
    app.mount("/", StaticFiles(directory=_interface, html=True), name="frontend")

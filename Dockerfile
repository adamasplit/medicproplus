# Image de déploiement pour un Space Docker Hugging Face.
#
# Le projet tient en un seul service : le backend FastAPI sert l'API sous
# `/api/...` et l'interface construite sur le reste des chemins. Il n'y a donc
# qu'un port à exposer, et aucun CORS à ouvrir.

# ---------- étape 1 : construire l'interface ----------
# Node ne sert qu'à produire `dist/`. Le garder dans une étape séparée évite
# d'embarquer node_modules, soit quelques centaines de mégaoctets inutiles,
# dans l'image finale.
FROM node:22-slim AS interface

WORKDIR /build
# Les manifestes d'abord : tant qu'ils ne changent pas, Docker réutilise la
# couche d'installation et la reconstruction ne refait pas `npm ci`.
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---------- étape 2 : le service ----------
FROM python:3.13-slim

# Hugging Face exécute le conteneur avec l'UID 1000. L'utilisateur est créé
# avant toute copie, et chaque COPY précise `--chown=user` : sans ça les
# fichiers appartiennent à root et l'application ne peut pas les lire.
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1

# `$HOME/app` joue le rôle de la racine du dépôt. C'est important :
# `frontend_dir()` remonte de deux niveaux depuis `backend/app/main.py` et
# `plugins_dir()` de trois depuis `backend/app/predictions/registry.py`. La
# forme de l'arborescence doit donc être conservée telle quelle.
WORKDIR $HOME/app

COPY --chown=user backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir --user -r backend/requirements.txt

COPY --chown=user backend/ ./backend/
COPY --chown=user plugins/ ./plugins/
COPY --chown=user --from=interface /build/dist ./frontend/dist

# 7860 est le port attendu par défaut d'un Space Docker Hugging Face, et
# `app_port` dans l'en-tête du README doit rester cohérent avec cette valeur.
# Render, lui, impose le port par la variable PORT : la commande lit donc la
# variable quand elle existe, ce qui rend la même image utilisable des deux
# côtés. La forme shell est nécessaire pour que $PORT soit interprété.
ENV PORT=7860
EXPOSE 7860

WORKDIR $HOME/app/backend
CMD ["sh", "-c", "python -m uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}"]

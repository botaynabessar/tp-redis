# TP Redis : API Express + MongoDB avec cache Redis

API Express qui stocke les produits de [dummyjson.com](https://dummyjson.com/products) dans MongoDB et met en cache dans Redis les réponses des URL commençant par `/products`.

## Endpoints

| Méthode | URL | Rôle |
|---|---|---|
| GET | `/seed/products` | Ajoute dans MongoDB tous les produits de dummyjson.com qui n'y sont pas encore |
| GET | `/products?limit=10&skip=20` | Renvoie les produits depuis MongoDB, avec cache Redis |

Chaque réponse de `/products` contient en plus :
- `cache` : `"HIT"` si la réponse vient de Redis, `"MISS"` si elle vient de MongoDB ;
- `duration` : durée de traitement de la requête, en millisecondes.

## Fonctionnement du cache

1. La clé Redis est l'URL complète : `cache:/products?limit=10&skip=20`.
2. Si la clé existe, la réponse est lue dans Redis (**HIT**).
3. Sinon, la route interroge MongoDB, enregistre la réponse dans Redis pour `CACHE_TTL` secondes (60 par défaut) et la renvoie (**MISS**).
4. Quand `/seed/products` ajoute de nouveaux produits, le cache `/products*` est vidé.

## Installation

Prérequis : Node.js 18 ou plus, MongoDB et Redis.

```bash
git clone https://github.com/botaynabessar/tp-redis.git
cd tp-redis
npm install

# Lancer MongoDB et Redis (si Docker est installé)
docker compose up -d

npm start
```

L'API écoute sur `http://localhost:3000`.

### Variables d'environnement (facultatives)

| Variable | Défaut |
|---|---|
| `PORT` | `3000` |
| `MONGO_URI` | `mongodb://localhost:27017` |
| `MONGO_DB` | `tp_redis` |
| `REDIS_URL` | `redis://localhost:6379` |
| `CACHE_TTL` | `60` (secondes) |

## Test

```bash
curl http://localhost:3000/seed/products
curl "http://localhost:3000/products?limit=2&skip=0"   # "cache": "MISS"
curl "http://localhost:3000/products?limit=2&skip=0"   # "cache": "HIT", durée plus courte
```

Exemple de réponse :

```json
{
  "products": [ { "id": 1, "title": "Essence Mascara Lash Princess", "...": "..." } ],
  "total": 194,
  "skip": 0,
  "limit": 2,
  "cache": "HIT",
  "duration": 0.58
}
```

Voir les clés en cache : `redis-cli KEYS "cache:*"`

## Packages utilisés

`express`, `mongodb`, `redis`

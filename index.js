const express = require("express");
const { MongoClient } = require("mongodb");
const { createClient } = require("redis");

const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI || "mongodb://localhost:27017";
const MONGO_DB = process.env.MONGO_DB || "tp_redis";
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
const CACHE_TTL = parseInt(process.env.CACHE_TTL || "60", 10); // en secondes

const app = express();
const mongoClient = new MongoClient(MONGO_URI);
const redisClient = createClient({ url: REDIS_URL });
redisClient.on("error", (err) => console.error("Erreur Redis :", err.message));

let products; // collection MongoDB

// Durée de la requête en millisecondes depuis son arrivée
const duration = (req) =>
  Number((Number(process.hrtime.bigint() - req.startTime) / 1e6).toFixed(2));

// Chronomètre : note l'heure d'arrivée de chaque requête
app.use((req, res, next) => {
  req.startTime = process.hrtime.bigint();
  next();
});

// Middleware de cache Redis pour toutes les URL qui commencent par /products
async function cacheMiddleware(req, res, next) {
  const key = `cache:${req.originalUrl}`; // ex : cache:/products?limit=5&skip=10

  try {
    const cached = await redisClient.get(key);
    if (cached) {
      // HIT : la réponse vient de Redis
      return res.json({ ...JSON.parse(cached), cache: "HIT", duration: duration(req) });
    }
  } catch (err) {
    console.error("Lecture du cache impossible :", err.message);
  }

  // MISS : on laisse la route interroger MongoDB, puis on met le résultat en cache
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode === 200) {
      redisClient
        .set(key, JSON.stringify(body), { EX: CACHE_TTL })
        .catch((err) => console.error("Écriture du cache impossible :", err.message));
    }
    return originalJson({ ...body, cache: "MISS", duration: duration(req) });
  };
  next();
}

// Supprime toutes les entrées de cache des URL /products
async function clearProductsCache() {
  for await (const keys of redisClient.scanIterator({ MATCH: "cache:/products*" })) {
    const list = Array.isArray(keys) ? keys : [keys];
    if (list.length) await redisClient.del(list);
  }
}

// GET /seed/products : ajoute les produits de dummyjson.com qui ne sont pas encore dans MongoDB
app.get("/seed/products", async (req, res) => {
  try {
    const response = await fetch("https://dummyjson.com/products?limit=0");
    if (!response.ok) throw new Error(`dummyjson a répondu ${response.status}`);
    const data = await response.json();

    // upsert sur l'id : un produit déjà présent n'est pas inséré une 2e fois
    const result = await products.bulkWrite(
      data.products.map((p) => ({
        updateOne: { filter: { id: p.id }, update: { $setOnInsert: p }, upsert: true },
      }))
    );

    if (result.upsertedCount > 0) await clearProductsCache();

    res.json({
      message: "Seed terminé",
      totalRecus: data.products.length,
      ajoutes: result.upsertedCount,
      dejaPresents: data.products.length - result.upsertedCount,
      duration: duration(req),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /products?limit=10&skip=20 : produits lus dans MongoDB (avec cache Redis)
app.get("/products", cacheMiddleware, async (req, res) => {
  const limit = Math.max(parseInt(req.query.limit, 10) || 30, 0);
  const skip = Math.max(parseInt(req.query.skip, 10) || 0, 0);

  try {
    const [items, total] = await Promise.all([
      products.find({}, { projection: { _id: 0 } }).sort({ id: 1 }).skip(skip).limit(limit).toArray(),
      products.countDocuments(),
    ]);
    res.json({ products: items, total, skip, limit });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function start() {
  await mongoClient.connect();
  products = mongoClient.db(MONGO_DB).collection("products");
  await products.createIndex({ id: 1 }, { unique: true });
  await redisClient.connect();
  app.listen(PORT, () => console.log(`API démarrée sur http://localhost:${PORT}`));
}

start().catch((err) => {
  console.error("Démarrage impossible :", err.message);
  process.exit(1);
});

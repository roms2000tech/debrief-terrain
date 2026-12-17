// Serveur local pour tester sur ton ordinateur : node server.js puis http://localhost:3000
// En ligne (Vercel), ce fichier n'est pas utilisé.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import handler from "./api/extract.js";
import transcrire from "./api/transcribe.js";
import verifierCode from "./api/code.js";
import corriger from "./api/corriger.js";
import push from "./api/push.js";
import maj from "./api/maj.js";
import decouper from "./api/decouper.js";

// Charge .env.local si présent (ANTHROPIC_API_KEY=...)
if (fs.existsSync(".env.local")) {
  for (const ligne of fs.readFileSync(".env.local", "utf8").split("\n")) {
    const m = ligne.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };

http.createServer(async (req, res) => {
  if (req.url.startsWith("/api/")) {
    let brut = "";
    for await (const morceau of req) brut += morceau;
    try { req.body = JSON.parse(brut || "{}"); } catch { req.body = {}; }
    // Petits ajouts pour imiter l'API de Vercel
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };
    if (req.url.startsWith("/api/code")) return verifierCode(req, res);
    if (req.url.startsWith("/api/corriger")) return corriger(req, res);
    if (req.url.startsWith("/api/push")) return push(req, res);
    if (req.url.startsWith("/api/maj")) return maj(req, res);
    if (req.url.startsWith("/api/decouper")) return decouper(req, res);
    return req.url.startsWith("/api/transcribe") ? transcrire(req, res) : handler(req, res);
  }
  const url = decodeURIComponent(req.url.split("?")[0]);
  let fichier = path.join("public", url === "/" ? "index.html" : url);
  if (!fichier.startsWith("public") || !fs.existsSync(fichier)) fichier = "public/index.html";
  res.setHeader("Content-Type", TYPES[path.extname(fichier)] || "application/octet-stream");
  fs.createReadStream(fichier).pipe(res);
}).listen(process.env.PORT || 3000, () => {
  console.log("Prêt sur http://localhost:" + (process.env.PORT || 3000), process.env.ANTHROPIC_API_KEY ? "(IA active)" : "(mode démo, pas de clé)");
});

// Notifications iPhone (Web Push). Sur Vercel : /api/push.
// GET  : renvoie la clé publique, pour que le téléphone s'abonne.
// POST : envoie une notification aux abonnements reçus (appelé par le script Google à 8 h,
//        ou par l'appli pour la notification d'essai). Protégé par le code d'accès.
// Les clés VAPID sont dérivées d'un secret déjà présent dans Vercel : rien à configurer.
// Pour des clés à part : variable VAPID_SECRET (texte au hasard). Changer le secret oblige
// à réactiver les notifications sur le téléphone.
import crypto from "node:crypto";
import webpush from "web-push";
import { codeOk } from "./_acces.js";

const b64url = (buf) => Buffer.from(buf).toString("base64url");

function cles() {
  const secret = process.env.VAPID_SECRET || process.env.ANTHROPIC_API_KEY || process.env.CODE_ACCES || "debrief-terrain";
  const prive = crypto.createHash("sha256").update("vapid|" + secret).digest();
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.setPrivateKey(prive);
  return { publique: b64url(ecdh.getPublicKey()), privee: b64url(prive) };
}

export default async function handler(req, res) {
  const { publique, privee } = cles();
  if (req.method === "GET") return res.status(200).json({ cle: publique });
  if (req.method !== "POST") return res.status(405).json({ erreur: "GET ou POST" });
  if (!codeOk(req)) return res.status(401).json({ erreur: "Code d'accès incorrect" });

  const { abonnements = [], titre = "Débrief Terrain", texte = "", url = "/" } = req.body || {};
  webpush.setVapidDetails("https://debrief-terrain-bw4e.vercel.app", publique, privee);
  const charge = JSON.stringify({ titre: String(titre).slice(0, 120), texte: String(texte).slice(0, 300), url: String(url).slice(0, 200) });
  const expires = [];
  let envoyes = 0;
  for (const ab of abonnements.slice(0, 20)) {
    try {
      await webpush.sendNotification(ab, charge, { TTL: 6 * 3600, urgency: "high" });
      envoyes++;
    } catch (err) {
      // 404 / 410 : le téléphone s'est désabonné (appli supprimée, notifications coupées)
      if (err.statusCode === 404 || err.statusCode === 410) expires.push(ab.endpoint);
      else console.warn("push", err.statusCode || err.message, err.body || "");
    }
  }
  res.status(200).json({ envoyes, expires });
}

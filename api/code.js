// Vérifie le code d'accès saisi sur l'écran de verrouillage.
import { codeOk } from "./_acces.js";

export default function handler(req, res) {
  return codeOk(req) ? res.status(200).json({ ok: true }) : res.status(401).json({ erreur: "Code incorrect" });
}

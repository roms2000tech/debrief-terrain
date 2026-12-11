// Transcription de l'audio enregistré sur le téléphone (indispensable sur iPhone,
// où la dictée du navigateur ne marche pas depuis l'écran d'accueil).
// Service utilisé selon la clé présente dans Vercel :
//   GROQ_API_KEY    -> Whisper large v3 turbo chez Groq (très rapide, ~0,07 centime/minute, offre gratuite)
//   MISTRAL_API_KEY -> Voxtral chez Mistral (France, serveurs en Europe, ~0,35 centime/minute)
import { codeOk } from "./_acces.js";

const SERVICES = {
  groq: { cle: "GROQ_API_KEY", url: "https://api.groq.com/openai/v1/audio/transcriptions", modele: "whisper-large-v3-turbo" },
  mistral: { cle: "MISTRAL_API_KEY", url: "https://api.mistral.ai/v1/audio/transcriptions", modele: "voxtral-mini-transcribe-3" },
};
const choisir = () => Object.values(SERVICES).find((s) => process.env[s.cle]);

export default async function handler(req, res) {
  const service = choisir();
  // GET : l'appli demande si la transcription est disponible
  if (req.method === "GET") return res.status(200).json({ disponible: !!service });
  if (req.method !== "POST") return res.status(405).json({ erreur: "POST uniquement" });
  if (!codeOk(req)) return res.status(401).json({ erreur: "Code d'accès incorrect" });
  if (!service) return res.status(501).json({ erreur: "Transcription non configurée (ajoute GROQ_API_KEY dans Vercel)" });

  const { audio, type = "audio/mp4" } = req.body || {};
  if (!audio) return res.status(400).json({ erreur: "Audio manquant" });

  const extension = type.includes("webm") ? "webm" : type.includes("ogg") ? "ogg" : type.includes("wav") ? "wav" : "m4a";
  const form = new FormData();
  form.append("model", service.modele);
  form.append("language", "fr");
  form.append("file", new Blob([Buffer.from(audio, "base64")], { type }), "debrief." + extension);

  try {
    const r = await fetch(service.url, {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env[service.cle] },
      body: form,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error(service.modele, r.status, data);
      const msg = r.status === 401 ? "Clé de transcription invalide" : r.status === 402 ? "Crédit ou paiement manquant chez le service de transcription" : r.status === 429 ? "Trop de demandes, réessaie dans une minute" : "Erreur de transcription (" + r.status + ")";
      return res.status(502).json({ erreur: msg });
    }
    return res.status(200).json({ texte: (data.text || "").trim() });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ erreur: "Service de transcription injoignable" });
  }
}

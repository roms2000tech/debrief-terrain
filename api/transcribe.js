// Transcription de l'audio enregistré sur le téléphone (utile sur iPhone,
// où la dictée du navigateur ne marche pas depuis l'écran d'accueil).
// Service : Voxtral de Mistral (entreprise française, serveurs en Europe).
export default async function handler(req, res) {
  // GET : l'appli demande si la transcription est disponible
  if (req.method === "GET") return res.status(200).json({ disponible: !!process.env.MISTRAL_API_KEY });
  if (req.method !== "POST") return res.status(405).json({ erreur: "POST uniquement" });
  if (!process.env.MISTRAL_API_KEY) return res.status(501).json({ erreur: "Transcription non configurée (clé MISTRAL_API_KEY manquante)" });

  const { audio, type = "audio/mp4" } = req.body || {};
  if (!audio) return res.status(400).json({ erreur: "Audio manquant" });

  const extension = type.includes("webm") ? "webm" : type.includes("ogg") ? "ogg" : type.includes("wav") ? "wav" : "m4a";
  const form = new FormData();
  form.append("model", "voxtral-mini-transcribe-3");
  form.append("language", "fr");
  form.append("file", new Blob([Buffer.from(audio, "base64")], { type }), "debrief." + extension);

  try {
    const r = await fetch("https://api.mistral.ai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.MISTRAL_API_KEY },
      body: form,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error("Mistral", r.status, data);
      const msg = r.status === 401 ? "Clé Mistral invalide" : r.status === 402 ? "Crédit Mistral épuisé" : "Erreur de transcription (" + r.status + ")";
      return res.status(502).json({ erreur: msg });
    }
    return res.status(200).json({ texte: (data.text || "").trim(), secondes: data.usage?.prompt_audio_seconds });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ erreur: "Service de transcription injoignable" });
  }
}

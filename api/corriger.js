// Fonction serveur : corrige l'orthographe des champs tapés à la main dans la fiche.
// Ne change pas le sens, ne rajoute rien. Sur Vercel : /api/corriger.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { codeOk } from "./_acces.js";

const SYSTEM = `Tu corriges des champs d'une fiche de prospection commerciale, tapés vite sur un téléphone.
Corrige uniquement : orthographe, accents, majuscules (noms propres, début de phrase), ponctuation, fautes de frappe évidentes.
Ne reformule pas, ne raccourcis pas, n'ajoute aucune information, garde le style télégraphique et les abréviations métier.
Garde les noms propres tels quels sauf faute de frappe évidente. Si un champ est déjà correct, renvoie-le à l'identique.`;

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ erreur: "POST uniquement" });
  if (!codeOk(req)) return res.status(401).json({ erreur: "Code d'accès incorrect" });

  const champs = Object.fromEntries(
    Object.entries((req.body || {}).champs || {}).filter(([k, v]) => /^[a-z_]{1,40}$/.test(k) && typeof v === "string" && v.trim()).slice(0, 25)
  );
  if (!Object.keys(champs).length) return res.status(200).json({ champs: {} });
  // Pas de clé : on renvoie tel quel.
  if (!process.env.ANTHROPIC_API_KEY) return res.status(200).json({ champs, demo: true });

  const Schema = z.object(Object.fromEntries(Object.keys(champs).map((k) => [k, z.string()])));
  try {
    const client = new Anthropic();
    const reponse = await client.beta.messages.parse({
      model: process.env.MODELE_CORRECTION || process.env.MODELE_IA || "claude-haiku-5-5",
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(Schema) },
      messages: [{ role: "user", content: "Champs à corriger (JSON) :\n" + JSON.stringify(champs, null, 1) }],
    });
    if (reponse.stop_reason === "refusal" || !reponse.parsed_output) return res.status(200).json({ champs });
    return res.status(200).json({ champs: reponse.parsed_output });
  } catch (err) {
    console.error(err);
    // En cas d'erreur, la fiche est enregistrée sans correction
    return res.status(200).json({ champs, erreur: "correction indisponible" });
  }
}

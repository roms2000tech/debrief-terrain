// Fonction serveur : repère si un débrief parle de plusieurs prospects
// (ex : notes de fin de journée sur 5 visites) et le découpe, un morceau par prospect.
// Chaque morceau est ensuite analysé comme un débrief normal par /api/extract.
// Sur Vercel : /api/decouper.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { codeOk } from "./_acces.js";

export const Decoupage = z.object({
  prospects: z.array(z.object({
    nom: z.string().describe("Nom du commerce ou de la personne, tel qu'il apparaît. Chaîne vide si inconnu."),
    texte: z.string().describe("Tout le passage qui concerne ce prospect, recopié mot pour mot, sans rien enlever ni reformuler"),
  })).describe("Un élément par prospect distinct visité ou évoqué. Un seul élément si le texte ne parle que d'un prospect."),
});

const SYSTEM = `Un commercial terrain français colle ou dicte ses notes. Parfois une seule visite, parfois plusieurs visites à la suite (plusieurs commerces).
Découpe le texte : un morceau par prospect distinct.
Règles :
- Recopie chaque passage MOT POUR MOT, sans corriger ni résumer. Chaque phrase du texte doit se retrouver dans un morceau.
- Une info générale (date, quartier, « ce matin ») qui vaut pour tous : ajoute-la au début de chaque morceau.
- Plusieurs personnes du même commerce = un seul prospect.
- Dans le doute, un seul prospect.`;

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ erreur: "POST uniquement" });
  if (!codeOk(req)) return res.status(401).json({ erreur: "Code d'accès incorrect" });
  const { texte = "" } = req.body || {};
  if (!texte.trim()) return res.status(400).json({ erreur: "Texte vide" });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(200).json({ prospects: [{ nom: "", texte }] });

  try {
    const client = new Anthropic();
    const reponse = await client.beta.messages.parse({
      model: process.env.MODELE_IA || "claude-haiku-5-5",
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(Decoupage) },
      messages: [{ role: "user", content: `"""${texte}"""` }],
    });
    const p = reponse.parsed_output?.prospects?.filter((x) => x.texte.trim()) || [];
    if (reponse.stop_reason !== "end_turn" || !p.length) return res.status(200).json({ prospects: [{ nom: "", texte }] });
    return res.status(200).json({ prospects: p, usage: reponse.usage });
  } catch (err) {
    console.error(err);
    // En cas de souci, on retombe sur une seule fiche
    return res.status(200).json({ prospects: [{ nom: "", texte }] });
  }
}

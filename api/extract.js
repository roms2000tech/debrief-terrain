// Fonction serveur : reçoit le texte du débrief (+ photo éventuelle),
// demande à Claude de remplir la fiche, renvoie un JSON.
// Sur Vercel, ce fichier devient automatiquement l'adresse /api/extract.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";

// La fiche que l'IA doit remplir. Chaîne vide quand l'info n'a pas été dite.
export const Fiche = z.object({
  etablissement: z.string().describe("Nom du commerce ou de l'entreprise"),
  decideur: z.string().describe("Nom de la personne rencontrée ou du décideur"),
  role: z.string().describe("Fonction du décideur (gérant, responsable...)"),
  telephone: z.string(),
  email: z.string(),
  adresse: z.string(),
  besoin: z.string().describe("Besoin ou douleur exprimée par le prospect"),
  objection: z.string().describe("Objection ou frein principal"),
  offre: z.string().describe("Offre ou produit présenté"),
  interet: z.enum(["froid", "tiède", "chaud", "inconnu"]),
  prochaine_etape: z.string().describe("Ce qui a été convenu pour la suite"),
  date_relance: z.string().describe("Date de relance au format AAAA-MM-JJ, ou chaîne vide"),
  resume: z.string().describe("Résumé de la visite en une ou deux phrases"),
  brouillon_relance: z.string().describe("Message court de relance (SMS ou email), vouvoiement, prêt à envoyer"),
});

const SYSTEM = `Tu aides un commercial terrain français. Il vient de sortir d'une visite en porte-à-porte et dicte un débrief rapide, parfois mal transcrit par la reconnaissance vocale.
Ta tâche : remplir la fiche prospect à partir du débrief et, s'il y en a une, de la photo (carte de visite, devanture, vitrine).
Règles :
- N'invente rien. Si une information n'est pas dans le débrief ni sur la photo, laisse le champ vide ("") ou "inconnu" pour l'intérêt.
- Corrige les erreurs évidentes de transcription (noms de villes, nombres dictés en lettres, numéros de téléphone).
- Numéro de téléphone au format français 06 12 34 56 78.
- date_relance : convertis les expressions relatives ("jeudi prochain", "dans 15 jours", "début du mois") en date AAAA-MM-JJ à partir de la date du jour fournie. Si aucune relance n'est évoquée mais que l'intérêt est tiède ou chaud, propose J+7. Sinon laisse vide.
- brouillon_relance : 2 à 4 phrases, vouvoiement, rappelle le contexte de la visite et la prochaine étape. Signe avec le prénom du commercial s'il est fourni. Laisse vide si l'intérêt est froid sans relance prévue.`;

// Exemple renvoyé quand aucune clé API n'est configurée, pour tester l'interface.
function ficheDemo(texte) {
  const dans7j = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  return {
    etablissement: "Boulangerie Martin (démo)",
    decideur: "Sophie Martin",
    role: "Gérante",
    telephone: "06 12 34 56 78",
    email: "",
    adresse: "12 rue de la République",
    besoin: "Trop de temps perdu sur la gestion des commandes",
    objection: "Trouve ça cher, veut en parler à son associé",
    offre: "Abonnement logiciel de caisse",
    interet: "tiède",
    prochaine_etape: "Rappeler après discussion avec l'associé",
    date_relance: dans7j,
    resume: "MODE DÉMO, aucune IA appelée. Texte reçu : " + (texte || "(vide)").slice(0, 120),
    brouillon_relance:
      "Bonjour Madame Martin, merci pour votre accueil la semaine dernière. Avez-vous pu en parler avec votre associé ? Je peux repasser vous montrer la solution quand cela vous arrange.",
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ erreur: "POST uniquement" });

  const { texte = "", photo = null, aujourdhui, prenom = "" } = req.body || {};
  if (!texte.trim() && !photo) return res.status(400).json({ erreur: "Débrief vide" });

  // Pas de clé : mode démo.
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(200).json({ fiche: ficheDemo(texte), demo: true });
  }

  const jour = aujourdhui || new Date().toISOString().slice(0, 10);
  const jourSemaine = new Date(jour + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long" });

  const contenu = [];
  if (photo) {
    // photo = "data:image/jpeg;base64,...."
    const [entete, data] = photo.split(",");
    const media_type = entete.match(/data:(.*?);/)?.[1] || "image/jpeg";
    contenu.push({ type: "image", source: { type: "base64", media_type, data } });
  }
  contenu.push({
    type: "text",
    text: `Date du jour : ${jourSemaine} ${jour}\nPrénom du commercial : ${prenom || "non renseigné"}\n\nDébrief dicté :\n"""${texte}"""`,
  });

  try {
    const client = new Anthropic();
    const reponse = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // si le modèle refuse, l'API relance sur un autre modèle
      system: SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(Fiche) },
      messages: [{ role: "user", content: contenu }],
    });

    if (reponse.stop_reason === "refusal" || !reponse.parsed_output) {
      return res.status(502).json({ erreur: "L'IA n'a pas pu remplir la fiche. Remplis-la à la main." });
    }
    return res.status(200).json({ fiche: reponse.parsed_output, usage: reponse.usage });
  } catch (err) {
    console.error(err);
    if (err instanceof Anthropic.AuthenticationError) {
      return res.status(500).json({ erreur: "Clé API invalide côté serveur" });
    }
    if (err instanceof Anthropic.RateLimitError) {
      return res.status(429).json({ erreur: "Trop de demandes, réessaie dans une minute" });
    }
    return res.status(500).json({ erreur: "Erreur IA : " + (err.message || "inconnue") });
  }
}

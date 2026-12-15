// Fonction serveur : reçoit le texte du débrief (+ photo éventuelle),
// demande à Claude de remplir la fiche, renvoie un JSON.
// Sur Vercel, ce fichier devient automatiquement l'adresse /api/extract.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { codeOk } from "./_acces.js";

export const TYPES_ENTREPRISE = ["Indépendant / auto-entrepreneur", "TPE (moins de 10 salariés)", "PME (10 à 249 salariés)", "ETI (250 à 4 999 salariés)", "Grand compte", "Franchise / réseau", "Association", "Collectivité / public", "inconnu"];
const choix = (quoi) => z.array(z.string()).describe("Si " + quoi + " manque dans le débrief : 3 à 5 réponses plausibles et propres à CE prospect (son activité, ce qui a été dit, la photo), sinon liste vide. Jamais de réponses génériques valables pour n'importe quel commerce.");

// La fiche que l'IA doit remplir. Chaîne vide quand l'info n'a pas été dite.
export const Fiche = z.object({
  // 1. Résultat
  resultat: z.enum(["RDV obtenu", "À rappeler", "Pas intéressé", "Absent", "Non précisé"]),
  // 2. Établissement
  etablissement: z.string().describe("Nom du commerce ou de l'entreprise"),
  activite: z.string().describe("Secteur ou type d'activité"),
  adresse: z.string(),
  taille: z.enum(TYPES_ENTREPRISE).describe("Type d'entreprise d'après la taille évoquée"),
  meilleur_moment: z.string().describe("Meilleur jour pour repasser, au format AAAA-MM-JJ, ou chaîne vide"),
  // 3. Contact
  decideur: z.string().describe("Nom de la personne rencontrée"),
  role: z.string().describe("Fonction de la personne rencontrée"),
  est_decideur: z.enum(["oui", "non", "inconnu"]).describe("La personne rencontrée décide-t-elle de l'achat ?"),
  autre_decideur: z.string().describe("Qui décide ou co-décide, si ce n'est pas la personne rencontrée"),
  telephone: z.string(),
  email: z.string(),
  // 4. Situation actuelle
  fournisseur_actuel: z.string().describe("Solution ou fournisseur utilisé aujourd'hui"),
  fin_contrat: z.string().describe("Échéance ou fin d'engagement avec le fournisseur actuel"),
  satisfaction: z.string().describe("Ce que le prospect pense de sa solution actuelle"),
  // 5. Besoin et qualification
  besoin: z.string().describe("Problème ou douleur exprimée"),
  gain_attendu: z.string().describe("Ce que le prospect y gagnerait : temps, argent, tranquillité..."),
  urgence: z.enum(["haute", "moyenne", "faible", "inconnue"]),
  budget: z.string().describe("Budget évoqué ou réaction au prix"),
  delai_decision: z.string().describe("Quand le prospect compte décider"),
  // 6. Échange
  offre: z.string().describe("Offre ou produit présenté"),
  objection: z.string().describe("Objections ou freins"),
  reponse_objection: z.string().describe("Ce que le commercial a répondu aux objections"),
  signaux_achat: z.string().describe("Questions ou réactions qui montrent un intérêt réel"),
  // 7. Suite
  interet: z.enum(["froid", "tiède", "chaud", "inconnu"]),
  prochaine_etape: z.string().describe("Ce qui a été convenu pour la suite"),
  date_relance: z.string().describe("Date de relance au format AAAA-MM-JJ, ou chaîne vide"),
  date_rdv: z.string().describe("Si un rendez-vous a été obtenu : sa date AAAA-MM-JJ, sinon chaîne vide"),
  heure_rdv: z.string().describe("Heure du rendez-vous HH:MM si dite, sinon chaîne vide"),
  brouillon_relance: z.string().describe("Message court de relance SMS si on a le téléphone, sinon email, vouvoiement, prêt à envoyer"),
  resume: z.string().describe("Résumé de la visite en une ou deux phrases"),
  contexte: z.string().describe("Débrief dicté : synthèse complète et fidèle de TOUT ce qui a été dit. Débrief tapé : chaîne vide."),
  // Propositions pour les questions à choix posées au commercial quand une info essentielle manque
  suggestions: z.object({
    etablissement: choix("le nom de l'établissement"),
    activite: choix("l'activité"),
    decideur: choix("le nom du contact"),
    role: choix("la fonction du contact"),
    besoin: choix("le problème exprimé"),
    prochaine_etape: choix("la prochaine étape"),
  }),
});

const SYSTEM = `Tu aides un commercial terrain français. Il vient de sortir d'une visite en porte-à-porte et dicte un débrief rapide, parfois mal transcrit par la reconnaissance vocale.
Ta tâche : remplir la fiche prospect à partir du débrief et, s'il y en a une, de la photo (carte de visite, devanture, vitrine).
Règles :
- N'invente rien. Si une information n'est pas dans le débrief ni sur la photo, laisse le champ vide ("") ou "inconnu" pour l'intérêt.
- Corrige les erreurs évidentes de transcription (noms de villes, nombres dictés en lettres, numéros de téléphone).
- Numéro de téléphone au format français 06 12 34 56 78.
- Carte de visite en photo : recopie exactement le nom de l'entreprise, le nom et la fonction de la personne, le téléphone, l'email et l'adresse. Une photo seule, sans débrief, suffit à remplir ces champs (résultat "Non précisé" si rien n'est dit sur la visite).
- date_rdv / heure_rdv : uniquement si un rendez-vous a été pris (convertis "jeudi 14 h" en date et heure). Dans ce cas, date_relance = veille du rendez-vous (confirmation).
- date_relance : convertis les expressions relatives ("jeudi prochain", "dans 15 jours", "début du mois") en date AAAA-MM-JJ à partir de la date du jour fournie. Si aucune relance n'est évoquée mais que l'intérêt est tiède ou chaud, propose J+7. Sinon laisse vide.
- resultat : "Absent" si personne n'a été rencontré, "RDV obtenu" si un rendez-vous ferme est fixé.
- est_decideur : "oui" seulement si le débrief le dit ou le laisse clairement entendre (gérant, patron, propriétaire).
- meilleur_moment : convertis "mardi", "la semaine prochaine" en date AAAA-MM-JJ à partir de la date du jour.
- contexte : si le débrief a été DICTÉ, écris une synthèse claire qui garde absolument toutes les informations dites (noms, chiffres, dates, détails personnels, anecdotes, ambiance, concurrents, prix, remarques), sans rien enlever ni interpréter, en phrases courtes et en corrigeant la transcription. C'est la mémoire du prospect pour le recontacter dans 2 mois. Si le débrief a été TAPÉ ou COLLÉ, renvoie "" (le texte d'origine est gardé tel quel).
- suggestions : propose des réponses seulement pour les champs restés vides, courtes (2 à 6 mots), utiles comme choix de QCM, et adaptées au métier du prospect. Exemples : pour une sellerie ou un centre équestre, fonction = "Gérant de la sellerie", "Moniteur d'équitation", "Propriétaire des écuries" ; activité = "Sellerie équestre", "Centre équestre", "Écurie de propriétaires". Pour le nom de l'établissement : les variantes probables de ce que le commercial a dit (orthographes possibles, nom commercial complet), jamais un autre type de commerce.
- brouillon_relance : SMS court si on a le téléphone, sinon email un peu plus long, 2 à 4 phrases, vouvoiement, rappelle le contexte de la visite et la prochaine étape. Signe avec le prénom du commercial s'il est fourni. Laisse vide si l'intérêt est froid sans relance prévue.`;

// Exemple renvoyé quand aucune clé API n'est configurée, pour tester l'interface.
function ficheDemo(texte) {
  const dans7j = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  return {
    resultat: "À rappeler",
    etablissement: "Boulangerie Martin (démo)", activite: "Boulangerie pâtisserie", adresse: "12 rue de la République",
    taille: "TPE (moins de 10 salariés)", meilleur_moment: "",
    decideur: "Sophie Martin", role: "Gérante", est_decideur: "non", autre_decideur: "Son associé, Paul",
    telephone: "", email: "",
    fournisseur_actuel: "Caisse enregistreuse classique", fin_contrat: "", satisfaction: "Lente, pas de suivi des stocks",
    besoin: "Trop de temps perdu sur la gestion des commandes", gain_attendu: "Gagner 3 h par semaine", urgence: "moyenne",
    budget: "", delai_decision: "Avant mars",
    offre: "Abonnement logiciel de caisse", objection: "Trouve ça cher, veut en parler à son associé",
    reponse_objection: "Proposé un mois d'essai", signaux_achat: "A demandé si la formation était incluse",
    interet: "tiède", prochaine_etape: "Rappeler après discussion avec l'associé", date_relance: dans7j, date_rdv: "", heure_rdv: "",
    brouillon_relance: "Bonjour Madame Martin, merci pour votre accueil. Avez-vous pu en parler avec Paul ? Je peux repasser mardi après-midi pour vous montrer la caisse.",
    suggestions: { etablissement: [], activite: [], decideur: [], role: [], besoin: [], prochaine_etape: [] },
    contexte: texte,
    resume: "MODE DÉMO, aucune IA appelée. Texte reçu : " + (texte || "(vide)").slice(0, 120),
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ erreur: "POST uniquement" });
  if (!codeOk(req)) return res.status(401).json({ erreur: "Code d'accès incorrect" });

  const { texte = "", photo = null, aujourdhui, prenom = "", dicte = false } = req.body || {};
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
    text: `Date du jour : ${jourSemaine} ${jour}\nPrénom du commercial : ${prenom || "non renseigné"}\n\nDébrief ${dicte ? "DICTÉ au micro" : "TAPÉ ou COLLÉ par le commercial"} :\n"""${texte}"""`,
  });

  try {
    const client = new Anthropic();
    // Haiku 5.5 : le moins cher (~0,03 centime par débrief). MODELE_IA dans Vercel pour changer.
    const modele = process.env.MODELE_IA || "claude-haiku-5-5";
    // Repli serveur en cas de refus : pas disponible sur Haiku
    const repli = modele.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };
    const reponse = await client.beta.messages.parse({
      model: modele,
      max_tokens: 16000,
      ...repli,
      system: SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(Fiche) },
      messages: [{ role: "user", content: contenu }],
    });

    if (reponse.stop_reason === "refusal" || !reponse.parsed_output) {
      return res.status(502).json({ erreur: "L'IA n'a pas pu remplir la fiche. Remplis-la à la main." });
    }
    const fiche = reponse.parsed_output;
    // Texte tapé ou collé : le contexte est le texte d'origine, mot pour mot
    if (!dicte || !String(fiche.contexte || "").trim()) fiche.contexte = texte;
    return res.status(200).json({ fiche, usage: reponse.usage });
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

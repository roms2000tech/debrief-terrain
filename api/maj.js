// Fonction serveur : mise à jour d'un prospect existant à la voix ou au texte.
// Reçoit ce que le commercial a dit ("J'ai relancé Okaro, il veut un devis, je rappelle jeudi")
// et la liste de ses prospects. Renvoie le prospect concerné et les changements à appliquer.
// Rien n'est modifié ici : l'appli montre les changements et attend la validation.
// Sur Vercel : /api/maj.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { codeOk } from "./_acces.js";

const champ = (quoi) => z.string().describe(quoi + ". Chaîne vide si ce n'est pas changé.");

export const Maj = z.object({
  prospect_id: z.string().describe("id du prospect concerné, pris dans la liste fournie. Chaîne vide si aucun ne correspond."),
  certitude: z.enum(["haute", "moyenne", "faible"]).describe("Certitude que c'est le bon prospect"),
  action: z.enum(["relance_faite", "devis_envoye", "rdv_obtenu", "rdv_reporte", "rdv_fait", "signe", "perdu", "modification"])
    .describe("relance_faite : il a appelé/écrit/repassé ; devis_envoye ; rdv_obtenu : un nouveau RDV est fixé ; rdv_reporte ; rdv_fait : le RDV a eu lieu sans autre issue ; signe : client signé ; perdu : pas intéressé ; modification : simple correction d'infos"),
  champs: z.object({
    etablissement: champ("Nouveau nom de l'établissement"),
    activite: champ("Activité"),
    adresse: champ("Adresse"),
    decideur: champ("Nom du contact"),
    role: champ("Fonction du contact"),
    telephone: champ("Téléphone au format 06 12 34 56 78"),
    email: champ("Email"),
    besoin: champ("Besoin ou problème exprimé (texte complet, pas seulement l'ajout)"),
    fournisseur_actuel: champ("Fournisseur ou solution actuelle"),
    budget: champ("Budget évoqué"),
    delai_decision: champ("Délai de décision"),
    offre: champ("Offre présentée"),
    objection: champ("Objections (texte complet)"),
    interet: z.enum(["", "froid", "tiède", "chaud", "inconnu"]).describe("Nouvel intérêt, chaîne vide si inchangé"),
    prochaine_etape: champ("Nouvelle prochaine étape"),
    date_relance: champ("Nouvelle date de relance AAAA-MM-JJ"),
    date_rdv: champ("Date du RDV AAAA-MM-JJ"),
    heure_rdv: champ("Heure du RDV HH:MM"),
    brouillon_relance: champ("Nouveau message de relance prêt à envoyer (SMS court si téléphone, sinon email), vouvoiement, seulement si une relance est prévue"),
  }),
  contexte_ajout: z.string().describe("Texte à ajouter au contexte du prospect"),
  resume: z.string().describe("Une ligne qui dit ce qui s'est passé, ex : « Relancé par téléphone, veut un devis, rappel jeudi »"),
});

const SYSTEM = `Tu aides un commercial terrain français à mettre à jour ses fiches prospects sans les ouvrir.
Il dit ou tape ce qui s'est passé avec un prospect (relance, appel, rendez-vous, correction d'infos).
1. Trouve le prospect dans la liste fournie (nom approximatif, mal transcrit, ville, contact, activité). Si un prospect est imposé, c'est lui.
2. Choisis l'action et remplis uniquement les champs qui changent. Ne touche pas aux autres (chaîne vide).
Règles :
- N'invente rien. Dates relatives ("jeudi", "dans 15 jours", "début janvier") converties en AAAA-MM-JJ à partir de la date du jour.
- Relance faite sans nouvelle date mais avec une suite à faire : propose une date_relance cohérente (J+7 par défaut).
- Besoin, objection : si une info s'ajoute, renvoie le texte complet (ancien + nouveau).
- contexte_ajout : si le texte a été TAPÉ ou COLLÉ, renvoie-le mot pour mot. S'il a été DICTÉ, une synthèse fidèle qui garde toutes les informations.
- resume : une ligne courte, factuelle.`;

const LIGNES_MAX = 400;

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ erreur: "POST uniquement" });
  if (!codeOk(req)) return res.status(401).json({ erreur: "Code d'accès incorrect" });

  const { texte = "", prospects = [], cible = null, aujourdhui, dicte = false, prenom = "" } = req.body || {};
  if (!texte.trim()) return res.status(400).json({ erreur: "Dis ou tape ce qui a changé" });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(501).json({ erreur: "IA non configurée" });

  const jour = aujourdhui || new Date().toISOString().slice(0, 10);
  const jourSemaine = new Date(jour + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long" });
  const liste = cible
    ? `Prospect imposé (fiche actuelle) :\n${JSON.stringify(cible)}`
    : `Prospects (id | nom | marque | activité | adresse | contact | téléphone | résultat | prochaine étape) :\n` +
      prospects.slice(0, LIGNES_MAX).map((p) => [p.id, p.etablissement, p.marque, p.activite, p.adresse, p.decideur, p.telephone, p.resultat, p.prochaine_etape].map((v) => String(v || "").replace(/\|/g, "/").slice(0, 60)).join(" | ")).join("\n");

  try {
    const client = new Anthropic();
    const reponse = await client.beta.messages.parse({
      model: process.env.MODELE_IA || "claude-haiku-5-5",
      max_tokens: 8000,
      system: SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(Maj) },
      messages: [{
        role: "user",
        content: `Date du jour : ${jourSemaine} ${jour}\nPrénom du commercial : ${prenom || "non renseigné"}\n\n${liste}\n\nCe que le commercial a ${dicte ? "DICTÉ" : "TAPÉ ou COLLÉ"} :\n"""${texte}"""`,
      }],
    });
    if (reponse.stop_reason === "refusal" || !reponse.parsed_output) {
      return res.status(502).json({ erreur: "L'IA n'a pas compris. Réessaie en citant le nom du prospect." });
    }
    const maj = reponse.parsed_output;
    if (cible) maj.prospect_id = cible.id;
    if (!dicte) maj.contexte_ajout = texte;
    return res.status(200).json({ maj, usage: reponse.usage });
  } catch (err) {
    console.error(err);
    if (err instanceof Anthropic.RateLimitError) return res.status(429).json({ erreur: "Trop de demandes, réessaie dans une minute" });
    return res.status(500).json({ erreur: "Erreur IA : " + (err.message || "inconnue") });
  }
}

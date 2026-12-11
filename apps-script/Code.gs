// À coller dans Google Sheets : Extensions > Apps Script.
// Reçoit les fiches validées dans l'appli et ajoute une ligne par fiche.
const COLONNES = ["cree_le", "resultat", "etablissement", "activite", "adresse", "taille", "meilleur_moment", "decideur", "role", "est_decideur", "autre_decideur", "telephone", "email", "canal_prefere", "fournisseur_actuel", "fin_contrat", "satisfaction", "besoin", "gain_attendu", "urgence", "budget", "delai_decision", "offre", "objection", "reponse_objection", "signaux_achat", "interet", "prochaine_etape", "date_relance", "brouillon_relance", "resume", "debrief"];
const ENTETES = ["Créée le", "Résultat", "Établissement", "Activité", "Adresse", "Taille", "Meilleur moment", "Contact", "Fonction", "Décideur ?", "Qui décide", "Téléphone", "Email", "Canal préféré", "Fournisseur actuel", "Fin de contrat", "Satisfaction", "Besoin", "Gain attendu", "Urgence", "Budget", "Délai de décision", "Offre", "Objections", "Réponse", "Signaux d'achat", "Intérêt", "Prochaine étape", "Date de relance", "Message de relance", "Résumé", "Débrief dicté"];

function doPost(e) {
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  if (feuille.getLastRow() === 0) feuille.appendRow(ENTETES);
  const fiche = JSON.parse(e.postData.contents);
  // Le ' devant le téléphone garde le 0 initial
  feuille.appendRow(COLONNES.map((c) => (c === "telephone" && fiche[c] ? "'" + fiche[c] : fiche[c] || "")));
  return ContentService.createTextOutput("ok");
}

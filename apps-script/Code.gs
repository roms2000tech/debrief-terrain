// À coller dans Google Sheets : Extensions > Apps Script.
// Reçoit les fiches validées dans l'appli et ajoute une ligne par fiche.
const COLONNES = ["cree_le", "etablissement", "decideur", "role", "telephone", "email", "adresse", "besoin", "objection", "offre", "interet", "prochaine_etape", "date_relance", "resume", "brouillon_relance", "debrief"];
const ENTETES = ["Créée le", "Établissement", "Décideur", "Fonction", "Téléphone", "Email", "Adresse", "Besoin", "Objection", "Offre", "Intérêt", "Prochaine étape", "Date de relance", "Résumé", "Message de relance", "Débrief dicté"];

function doPost(e) {
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  if (feuille.getLastRow() === 0) feuille.appendRow(ENTETES);
  const fiche = JSON.parse(e.postData.contents);
  // Le ' devant le téléphone garde le 0 initial
  feuille.appendRow(COLONNES.map((c) => (c === "telephone" && fiche[c] ? "'" + fiche[c] : fiche[c] || "")));
  return ContentService.createTextOutput("ok");
}

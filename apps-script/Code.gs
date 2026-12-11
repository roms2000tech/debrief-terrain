// Débrief Terrain : sauvegarde des fiches dans Google Sheets (version 2).
// À coller dans Google Sheets : Extensions > Apps Script, puis Déployer > Gérer les déploiements.
// Les fiches vont dans un onglet "Fiches" (créé automatiquement). Une ligne par fiche,
// mise à jour quand la fiche est modifiée dans l'appli.
const CODE = "1893"; // même code que dans l'appli

const COLONNES = ["id", "cree_le", "modifie_le", "resultat", "etablissement", "activite", "adresse", "taille", "meilleur_moment", "decideur", "role", "est_decideur", "autre_decideur", "telephone", "email", "canal_prefere", "fournisseur_actuel", "fin_contrat", "satisfaction", "besoin", "gain_attendu", "urgence", "budget", "delai_decision", "offre", "objection", "reponse_objection", "signaux_achat", "interet", "prochaine_etape", "date_relance", "relance_faite", "brouillon_relance", "resume", "debrief", "donnees"];
const ENTETES = ["Identifiant", "Créée le", "Modifiée le", "Résultat", "Établissement", "Activité", "Adresse", "Taille", "Meilleur moment", "Contact", "Fonction", "Décideur ?", "Qui décide", "Téléphone", "Email", "Canal préféré", "Fournisseur actuel", "Fin de contrat", "Satisfaction", "Besoin", "Gain attendu", "Urgence", "Budget", "Délai de décision", "Offre", "Objections", "Réponse", "Signaux d'achat", "Intérêt", "Prochaine étape", "Date de relance", "Relance faite", "Message de relance", "Résumé", "Débrief dicté", "Données appli (ne pas modifier)"];

function feuille() {
  const classeur = SpreadsheetApp.getActiveSpreadsheet();
  let f = classeur.getSheetByName("Fiches");
  if (!f) f = classeur.insertSheet("Fiches", 0);
  if (f.getLastRow() === 0) {
    f.appendRow(ENTETES);
    f.setFrozenRows(1);
  }
  return f;
}

function json(objet) {
  return ContentService.createTextOutput(JSON.stringify(objet)).setMimeType(ContentService.MimeType.JSON);
}

function ligneDe(fiche) {
  return COLONNES.map((c) => {
    if (c === "donnees") return JSON.stringify(fiche);
    const v = fiche[c];
    if (c === "relance_faite") return v ? "oui" : "non";
    // Le ' garde le 0 initial du téléphone
    if (c === "telephone" && v) return "'" + v;
    return v == null ? "" : String(v);
  });
}

function trouverLigne(f, id) {
  const n = f.getLastRow() - 1;
  if (n < 1) return 0;
  const ids = f.getRange(2, 1, n, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (ids[i][0] === id) return i + 2;
  return 0;
}

// Lecture : l'appli récupère tout l'historique
function doGet(e) {
  if ((e.parameter.code || "") !== CODE) return json({ erreur: "code" });
  const f = feuille();
  const n = f.getLastRow() - 1;
  if (n < 1) return json({ fiches: [] });
  const col = COLONNES.length;
  const fiches = f.getRange(2, col, n, 1).getValues()
    .map((l) => { try { return JSON.parse(l[0]); } catch (err) { return null; } })
    .filter((x) => x && x.id);
  return json({ fiches: fiches });
}

// Écriture : enregistrer (ajout ou mise à jour), supprimer, vider
function doPost(e) {
  const demande = JSON.parse(e.postData.contents);
  if (demande.code !== CODE) return json({ erreur: "code" });
  const verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    const f = feuille();
    if (demande.action === "enregistrer") {
      (demande.fiches || []).forEach((fiche) => {
        const ligne = trouverLigne(f, fiche.id);
        const valeurs = [ligneDe(fiche)];
        if (ligne) f.getRange(ligne, 1, 1, COLONNES.length).setValues(valeurs);
        else f.getRange(f.getLastRow() + 1, 1, 1, COLONNES.length).setValues(valeurs);
      });
    } else if (demande.action === "supprimer") {
      const ligne = trouverLigne(f, demande.id);
      if (ligne) f.deleteRow(ligne);
    } else if (demande.action === "vider") {
      if (f.getLastRow() > 1) f.deleteRows(2, f.getLastRow() - 1);
    }
    return json({ ok: true });
  } finally {
    verrou.releaseLock();
  }
}

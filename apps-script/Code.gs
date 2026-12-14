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

// ---------- Email des relances chaque matin ----------
// Pour l'activer : choisis "installerEmailMatin" dans la liste en haut, clique sur Exécuter, autorise.
// Ensuite, chaque matin vers 8 h, tu reçois les relances du jour (rien n'est envoyé s'il n'y en a pas).
const FUSEAU = "Europe/Paris";

function installerEmailMatin() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "envoyerRelancesDuJour")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("envoyerRelancesDuJour").timeBased().everyDays(1).atHour(8).inTimezone(FUSEAU).create();
  envoyerRelancesDuJour(true); // email d'essai tout de suite
}

function echapperHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function envoyerRelancesDuJour(essai) {
  const f = feuille();
  const n = f.getLastRow() - 1;
  const fiches = n < 1 ? [] : f.getRange(2, COLONNES.length, n, 1).getValues()
    .map((l) => { try { return JSON.parse(l[0]); } catch (err) { return null; } })
    .filter((x) => x && x.id);
  const auj = Utilities.formatDate(new Date(), FUSEAU, "yyyy-MM-dd");
  const dues = fiches
    .filter((x) => x.date_relance && x.date_relance <= auj && !x.relance_faite)
    .sort((a, b) => a.date_relance.localeCompare(b.date_relance));
  if (!dues.length && essai !== true) return;

  const cartes = dues.map((x) => {
    const tel = String(x.telephone || "").replace(/[^\d+]/g, "");
    const msg = x.brouillon_relance || "";
    const liens = [];
    if (tel) liens.push(`<a href="tel:${tel}">Appeler</a>`, `<a href="sms:${tel}?&body=${encodeURIComponent(msg)}">SMS</a>`);
    if (x.email) liens.push(`<a href="mailto:${encodeURIComponent(x.email)}?subject=${encodeURIComponent("Suite à notre rencontre")}&body=${encodeURIComponent(msg)}">Email</a>`);
    const retard = x.date_relance < auj ? ` <span style="color:#d64532">(en retard depuis le ${x.date_relance.split("-").reverse().join("/")})</span>` : "";
    return `<div style="border:1px solid #ddd;border-radius:12px;padding:14px;margin:0 0 12px">
      <div style="font-size:17px;font-weight:700">${echapperHtml(x.etablissement || "Sans nom")}${retard}</div>
      <div style="color:#555;margin:4px 0">${echapperHtml(x.decideur)}${x.telephone ? " · " + echapperHtml(x.telephone) : ""} · intérêt ${echapperHtml(x.interet)}</div>
      <div style="color:#555">${echapperHtml(x.prochaine_etape)}</div>
      ${msg ? `<div style="background:#f6f3e6;border-left:3px solid #f0be22;padding:10px;margin:10px 0;white-space:pre-wrap">${echapperHtml(msg)}</div>` : ""}
      <div>${liens.join(" &nbsp;·&nbsp; ")}</div>
    </div>`;
  }).join("");

  const titre = dues.length
    ? `${dues.length} relance${dues.length > 1 ? "s" : ""} aujourd'hui`
    : "Email de relances activé (aucune relance aujourd'hui)";
  const corps = `<div style="font-family:Arial,sans-serif;max-width:560px">
    <h2 style="margin:0 0 6px">${titre}</h2>
    <p style="color:#555;margin:0 0 16px">Pense à appuyer sur « Fait » dans l'appli après chaque relance.</p>
    ${cartes || "<p>Tu recevras cet email chaque matin vers 8 h quand il y a des prospects à relancer.</p>"}
  </div>`;
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: "Débrief Terrain : " + titre,
    htmlBody: corps,
    name: "Débrief Terrain",
  });
}

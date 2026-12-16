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
  // Bouton « Ajouter à l'agenda » de l'appli
  if (e.parameter.action === "agenda") {
    try {
      return json({ ok: majAgenda(JSON.parse(e.parameter.fiche), true) });
    } catch (err) {
      return json({ erreur: String(err) });
    }
  }
  const f = feuille();
  const n = f.getLastRow() - 1;
  if (n < 1) return json({ fiches: [], objections: lireObjections() });
  const col = COLONNES.length;
  const fiches = f.getRange(2, col, n, 1).getValues()
    .map((l) => { try { return JSON.parse(l[0]); } catch (err) { return null; } })
    .filter((x) => x && x.id);
  return json({ fiches: fiches, objections: lireObjections() });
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
      (demande.fiches || []).forEach(envoyerNotion);
      // Relance déplacée ou faite : l'événement Google Agenda suit (s'il existe)
      (demande.fiches || []).forEach((x) => { try { majAgenda(x, false); } catch (err) { console.log(err); } });
    } else if (demande.action === "supprimer") {
      const ligne = trouverLigne(f, demande.id);
      if (ligne) f.deleteRow(ligne);
      supprimerNotion(demande.id);
      try { majAgenda({ id: demande.id }, false); } catch (err) { console.log(err); }
    } else if (demande.action === "push") {
      ajouterAbonnement(demande.abonnement);
    } else if (demande.action === "objections") {
      proprietes().setProperty("objections", JSON.stringify(demande.objections || {}));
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

// Un RDV à venir n'est pas une relance : il a sa date et son heure (date_rdv, heure_rdv)
function rdvOuvert(x) { return x.resultat === "RDV obtenu" && !!x.date_rdv && !x.rdv_fait; }
function heureFr(h) { return h ? String(h).replace(":", " h ").replace(/ 00$/, "") : ""; }

function toutesLesFiches() {
  const f = feuille();
  const n = f.getLastRow() - 1;
  return n < 1 ? [] : f.getRange(2, COLONNES.length, n, 1).getValues()
    .map((l) => { try { return JSON.parse(l[0]); } catch (err) { return null; } })
    .filter((x) => x && x.id);
}

function envoyerRelancesDuJour(essai) {
  const fiches = toutesLesFiches();
  const auj = Utilities.formatDate(new Date(), FUSEAU, "yyyy-MM-dd");
  const dues = fiches
    .filter((x) => x.date_relance && x.date_relance <= auj && !x.relance_faite && !rdvOuvert(x))
    .sort((a, b) => a.date_relance.localeCompare(b.date_relance));
  const rdvJour = fiches.filter((x) => rdvOuvert(x) && x.date_rdv === auj)
    .sort((a, b) => String(a.heure_rdv || "").localeCompare(String(b.heure_rdv || "")));
  if (!dues.length && !rdvJour.length && essai !== true) return;
  if (dues.length || rdvJour.length) {
    try { notifierMatin(dues, rdvJour); } catch (err) { console.log("Notification : " + err); }
  }
  const blocRdv = rdvJour.map((x) => `<div style="border:1px solid #f0be22;border-radius:12px;padding:12px 14px;margin:0 0 10px">
      <div style="font-size:17px;font-weight:700">${x.heure_rdv ? heureFr(x.heure_rdv) + " · " : ""}${echapperHtml(x.etablissement || "Sans nom")}</div>
      <div style="color:#555;margin-top:4px">${echapperHtml(x.decideur)}${x.telephone ? " · " + echapperHtml(x.telephone) : ""}${x.adresse ? " · " + echapperHtml(x.adresse) : ""}</div>
    </div>`).join("");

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

  const parties = [];
  if (rdvJour.length) parties.push(`${rdvJour.length} RDV`);
  if (dues.length) parties.push(`${dues.length} relance${dues.length > 1 ? "s" : ""}`);
  const titre = parties.length ? parties.join(" et ") + " aujourd'hui" : "Email du matin activé (rien aujourd'hui)";
  const corps = `<div style="font-family:Arial,sans-serif;max-width:560px">
    <h2 style="margin:0 0 6px">${titre}</h2>
    <p style="color:#555;margin:0 0 16px">Pense à appuyer sur « Fait » dans l'appli après chaque relance.</p>
    ${blocRdv ? `<h3 style="margin:0 0 8px">Rendez-vous du jour</h3>${blocRdv}` : ""}
    ${cartes ? `${blocRdv ? `<h3 style="margin:16px 0 8px">Relances</h3>` : ""}${cartes}` : ""}
    ${!cartes && !blocRdv ? "<p>Tu recevras cet email chaque matin vers 8 h quand il y a des RDV ou des prospects à relancer.</p>" : ""}
  </div>`;
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: "Débrief Terrain : " + titre,
    htmlBody: corps,
    name: "Débrief Terrain",
  });
}

// ---------- Notification iPhone à 8 h ----------
// L'appli envoie ici l'abonnement du téléphone (Réglages > Activer les notifications).
// À 8 h, en même temps que l'email, le script demande à l'appli (Vercel) d'envoyer la notification.
const APPLI = "https://debrief-terrain-bw4e.vercel.app";

function abonnements() {
  try { return JSON.parse(proprietes().getProperty("push_abonnements") || "[]"); } catch (err) { return []; }
}
function ajouterAbonnement(ab) {
  if (!ab || !ab.endpoint) return;
  const liste = abonnements().filter((x) => x.endpoint !== ab.endpoint);
  liste.unshift(ab);
  proprietes().setProperty("push_abonnements", JSON.stringify(liste.slice(0, 5)));
}

function notifierMatin(dues, rdvJour) {
  rdvJour = rdvJour || [];
  const noms = dues.map((x) => x.etablissement || "Prospect sans nom");
  const lignes = [];
  let titre;
  if (rdvJour.length) {
    titre = rdvJour.length === 1 ? "RDV aujourd'hui : " + (rdvJour[0].etablissement || "prospect") + (rdvJour[0].heure_rdv ? " à " + heureFr(rdvJour[0].heure_rdv) : "") : rdvJour.length + " RDV aujourd'hui";
    if (rdvJour.length > 1) lignes.push(rdvJour.map((x) => (x.heure_rdv ? heureFr(x.heure_rdv) + " " : "") + (x.etablissement || "")).join(", "));
    if (dues.length) lignes.push(dues.length === 1 ? noms[0] + " à relancer" : dues.length + " prospects à relancer");
  } else {
    titre = dues.length === 1 ? noms[0] + " à relancer" : dues.length + " prospects à relancer";
    lignes.push(dues.length === 1
      ? [dues[0].marque || "Go EASY", dues[0].prochaine_etape].filter(Boolean).join(" · ")
      : noms.slice(0, 4).join(", ") + (noms.length > 4 ? " et " + (noms.length - 4) + " autre" + (noms.length > 5 ? "s" : "") : ""));
  }
  return envoyerPush(titre, lignes.join(" · "), "/?ecran=relances");
}

function envoyerPush(titre, texte, url) {
  const liste = abonnements();
  if (!liste.length) return { envoyes: 0 };
  const r = UrlFetchApp.fetch(APPLI + "/api/push", {
    method: "post",
    contentType: "application/json",
    headers: { "x-code": CODE },
    payload: JSON.stringify({ abonnements: liste, titre: titre, texte: texte, url: url }),
    muteHttpExceptions: true,
  });
  const data = JSON.parse(r.getContentText() || "{}");
  // Téléphones désabonnés : on les oublie
  if ((data.expires || []).length) {
    proprietes().setProperty("push_abonnements", JSON.stringify(liste.filter((x) => data.expires.indexOf(x.endpoint) < 0)));
  }
  return data;
}

// Pour tester à la main : choisis "testerNotification" en haut, puis Exécuter.
function testerNotification() {
  console.log(JSON.stringify(envoyerPush("Essai Débrief Terrain", "Les notifications de 8 h marchent.", "/?ecran=relances")));
}

// ---------- Récap chaque vendredi ----------
// Pour l'activer : choisis "installerRecapVendredi" en haut, puis Exécuter (un récap d'essai part tout de suite).
function installerRecapVendredi() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "envoyerRecapVendredi")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("envoyerRecapVendredi").timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(17).inTimezone(FUSEAU).create();
  envoyerRecapVendredi();
}

function jourIso(d) { return Utilities.formatDate(d, FUSEAU, "yyyy-MM-dd"); }
function dateFr(iso) { return String(iso || "").slice(0, 10).split("-").reverse().join("/"); }

function recapSemaine(maintenant) {
  maintenant = maintenant || new Date();
  const auj = jourIso(maintenant);
  const jour = Number(Utilities.formatDate(maintenant, FUSEAU, "u")); // 1 = lundi
  const lundi = new Date(maintenant.getTime() - (jour - 1) * 86400000);
  const debut = jourIso(lundi);
  const lundiSuivant = jourIso(new Date(lundi.getTime() + 7 * 86400000));
  const finSuivante = jourIso(new Date(lundi.getTime() + 13 * 86400000));
  const dans = (iso) => { const j = iso ? jourIso(new Date(iso)) : ""; return j >= debut && j <= auj; };
  const fiches = toutesLesFiches();
  return ["Go EASY", "Flashbacks"].map((marque) => {
    const m = fiches.filter((x) => (x.marque || "Go EASY") === marque);
    const deb = m.filter((x) => dans(x.cree_le));
    const ouvertes = m.filter((x) => x.date_relance && !x.relance_faite && !rdvOuvert(x));
    return {
      marque: marque,
      debriefs: deb.length,
      rdv: deb.filter((x) => x.resultat === "RDV obtenu").length,
      chauds: deb.filter((x) => x.interet === "chaud").length,
      relancesFaites: m.filter((x) => dans(x.relance_faite_le)).length,
      retard: ouvertes.filter((x) => x.date_relance < auj).sort((a, b) => a.date_relance.localeCompare(b.date_relance)),
      rdvFaits: m.filter((x) => dans(x.rdv_fait_le)).length,
      rdvAVenir: m.filter((x) => rdvOuvert(x) && x.date_rdv >= auj && x.date_rdv <= finSuivante).sort((a, b) => (a.date_rdv + (a.heure_rdv || "")).localeCompare(b.date_rdv + (b.heure_rdv || ""))),
      prochaine: ouvertes.filter((x) => x.date_relance >= lundiSuivant && x.date_relance <= finSuivante).sort((a, b) => a.date_relance.localeCompare(b.date_relance)),
      debut: debut,
    };
  });
}

function envoyerRecapVendredi() {
  const blocs = recapSemaine();
  const total = blocs.reduce((t, b) => t + b.debriefs, 0);
  const ligne = (x, avecDate) => `<li>${echapperHtml(x.etablissement || "Sans nom")}${x.telephone ? " · " + echapperHtml(x.telephone) : ""}${avecDate ? ` <span style="color:#888">(${dateFr(x.date_relance)})</span>` : ""}</li>`;
  const html = blocs.map((b) => {
    const taux = b.debriefs ? Math.round((b.rdv / b.debriefs) * 100) + " %" : "-";
    return `<h3 style="margin:22px 0 8px;border-bottom:2px solid #f0be22;padding-bottom:4px">${b.marque}</h3>
      <table style="border-collapse:collapse;font-size:15px">
        <tr><td style="padding:2px 16px 2px 0">Débriefs</td><td><b>${b.debriefs}</b></td></tr>
        <tr><td style="padding:2px 16px 2px 0">RDV obtenus</td><td><b>${b.rdv}</b> (taux ${taux})</td></tr>
        <tr><td style="padding:2px 16px 2px 0">Prospects chauds</td><td><b>${b.chauds}</b></td></tr>
        <tr><td style="padding:2px 16px 2px 0">RDV faits</td><td><b>${b.rdvFaits}</b></td></tr>
        <tr><td style="padding:2px 16px 2px 0">Relances faites</td><td><b>${b.relancesFaites}</b></td></tr>
      </table>
      ${b.rdvAVenir.length ? `<p style="margin:10px 0 4px"><b>Rendez-vous à venir</b></p><ul style="margin:0">${b.rdvAVenir.map((x) => `<li>${dateFr(x.date_rdv)}${x.heure_rdv ? " à " + heureFr(x.heure_rdv) : ""} · ${echapperHtml(x.etablissement || "Sans nom")}</li>`).join("")}</ul>` : ""}
      ${b.retard.length ? `<p style="color:#d64532;margin:10px 0 4px"><b>${b.retard.length} relance${b.retard.length > 1 ? "s" : ""} en retard</b></p><ul style="margin:0">${b.retard.map((x) => ligne(x, true)).join("")}</ul>` : `<p style="color:#2a8a4a;margin:10px 0 4px">Aucune relance en retard.</p>`}
      ${b.prochaine.length ? `<p style="margin:10px 0 4px"><b>Semaine prochaine : ${b.prochaine.length} relance${b.prochaine.length > 1 ? "s" : ""}</b></p><ul style="margin:0">${b.prochaine.map((x) => ligne(x, true)).join("")}</ul>` : ""}`;
  }).join("");
  const corps = `<div style="font-family:Arial,sans-serif;max-width:560px">
    <h2 style="margin:0 0 4px">Ta semaine : ${total} débrief${total > 1 ? "s" : ""}</h2>
    <p style="color:#555;margin:0">Du lundi ${dateFr(blocs[0].debut)} à aujourd'hui.</p>
    ${html}
    <p style="color:#888;margin-top:22px;font-size:13px">Récap envoyé chaque vendredi vers 17 h par Débrief Terrain.</p>
  </div>`;
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: "Débrief Terrain : récap de la semaine (" + total + " débrief" + (total > 1 ? "s" : "") + ")",
    htmlBody: corps,
    name: "Débrief Terrain",
  });
}

// ---------- Notion : chaque fiche va dans la pipeline de sa marque ----------
// Installation : Paramètres du projet > Propriétés du script > NOTION_TOKEN = ton jeton ntn_...
// Les bases Notion doivent être connectées à l'intégration « Débrief Terrain ».
// Création : nouvelle carte dans « CRM Prospection » de la marque, assignée à Romain J.
// Mise à jour : contact, téléphone, email, prochaine action, date de relance, commentaire.
// L'étape et le statut ne sont réécrits que si le résultat ou l'intérêt change dans l'appli,
// pour ne jamais écraser ce que tu as déplacé à la main dans Notion.
// « Vider l'historique » dans l'appli ne touche pas à Notion.
const NOTION_VERSION = "2026-03-11";
const BASES_NOTION = {
  "Go EASY": { source: "efa0b012-99ad-4c2c-ba77-903ff3e74693", extra: { "Base d'origine": { select: { name: "Saisie directe CRM" } } }, entree: "Date entrée pipeline" },
  "Flashbacks": { source: "10f653b0-6707-4d64-bc2a-7cca2a58fca6", extra: { "Source": { select: { name: "Prospection terrain" } } } },
};
const ASSIGNE = "Romain J.";
// Le Statut Go EASY pilote des séquences email n8n. Écriture validée par Romain le 14/12/2026.
const ECRIRE_STATUT = true;
const proprietes = () => PropertiesService.getScriptProperties();

function notion(methode, chemin, corps) {
  const r = UrlFetchApp.fetch("https://api.notion.com/v1" + chemin, {
    method: methode,
    contentType: "application/json",
    headers: { Authorization: "Bearer " + proprietes().getProperty("NOTION_TOKEN"), "Notion-Version": NOTION_VERSION },
    payload: corps ? JSON.stringify(corps) : undefined,
    muteHttpExceptions: true,
  });
  const data = JSON.parse(r.getContentText() || "{}");
  if (r.getResponseCode() >= 300) throw new Error("Notion " + r.getResponseCode() + " : " + (data.message || r.getContentText()));
  return data;
}

function texteNotion(v) {
  const t = String(v == null ? "" : v).slice(0, 2000);
  return { rich_text: t ? [{ text: { content: t } }] : [] };
}
function dateNotion(v) {
  return { date: /^\d{4}-\d{2}-\d{2}/.test(v || "") ? { start: String(v).slice(0, 10) } : null };
}
function paragraphe(t) {
  return { object: "block", type: "paragraph", paragraph: texteNotion(t) };
}
function titreBloc(t) {
  return { object: "block", type: "heading_3", heading_3: texteNotion(t) };
}

// Résultat et intérêt de l'appli -> étape du pipeline et statut Notion
function etapeEtStatut(x) {
  const props = {};
  if (x.resultat === "Signé") {
    props["Étape pipeline"] = { select: { name: "6 · Gagné" } };
    props["Statut"] = { select: { name: "✅ Signé" } };
  } else if (x.resultat === "RDV obtenu") {
    props["Étape pipeline"] = { select: { name: "3 · R1 Qualification" } };
    props["Statut"] = { select: { name: "⚡ Chaud" } };
  } else if (x.resultat === "Pas intéressé") {
    props["Étape pipeline"] = { select: { name: "7 · Perdu" } };
    props["Statut"] = { select: { name: "❌ Perdu" } };
    props["Raison de perte"] = { select: { name: "Pas de besoin" } };
  } else if (x.resultat === "Absent") {
    props["Étape pipeline"] = { select: { name: "1 · Prospect identifié" } };
    props["Statut"] = { select: { name: "❄️ Froid" } };
  } else {
    props["Étape pipeline"] = { select: { name: "2 · Prospect contacté" } };
    props["Statut"] = { select: { name: x.interet === "chaud" ? "⚡ Chaud" : "🌱 Tiède" } };
  }
  if (!ECRIRE_STATUT) delete props["Statut"];
  return props;
}

function contactNotion(x) {
  const nom = [x.decideur, x.role].filter(String).join(" — ");
  const decide = x.est_decideur === "non" ? (x.autre_decideur ? "Décideur : " + x.autre_decideur : "Pas le décideur") : x.est_decideur === "oui" ? "Décideur" : "";
  return [nom, decide, x.meilleur_moment ? "Meilleur moment : " + x.meilleur_moment : ""].filter(String).join(" · ");
}

function commentaireNotion(x) {
  return [
    x.resume,
    x.besoin ? "Besoin : " + x.besoin : "",
    x.fournisseur_actuel ? "Actuel : " + x.fournisseur_actuel : "",
    x.budget ? "Budget : " + x.budget : "",
    x.delai_decision ? "Délai : " + x.delai_decision : "",
    x.objection ? "Objection : " + x.objection : "",
  ].filter(String).join("\n");
}

// Champs tenus à jour par l'appli à chaque modification
function proprietesCommunes(x) {
  const p = {
    "Établissement": { title: [{ text: { content: String(x.etablissement || "Sans nom").slice(0, 2000) } }] },
    "Infos / Contact": texteNotion(contactNotion(x)),
    "Téléphone": { phone_number: x.telephone || null },
    "Email": { email: x.email || null },
    "Ville / Dept": texteNotion(x.adresse),
    "Prochaine action": texteNotion(rdvOuvert(x) ? x.prochaine_etape : x.relance_faite ? "" : x.prochaine_etape),
    // Relance faite : la date est vidée, la fiche sort de « À relancer aujourd'hui ».
    // RDV à venir : pas de date de relance, la date et l'heure vont dans « RDV prévu ».
    "Date prochaine action": dateNotion(x.relance_faite || rdvOuvert(x) ? "" : x.date_relance),
    "Commentaire": texteNotion(commentaireNotion(x)),
  };
  if (x.resultat === "RDV obtenu" && /^\d{4}-\d{2}-\d{2}$/.test(x.date_rdv || "")) {
    p["RDV prévu"] = { date: { start: x.date_rdv + (/^\d{2}:\d{2}$/.test(x.heure_rdv || "") ? "T" + x.heure_rdv + ":00" : ""), time_zone: /^\d{2}:\d{2}$/.test(x.heure_rdv || "") ? FUSEAU : null } };
    p["Résultat RDV"] = { select: { name: x.rdv_fait ? "En attente" : "RDV confirmé" } };
  }
  return p;
}

// Texte long découpé en paragraphes (Notion limite à 2000 caractères par bloc)
function paragraphes(t) {
  const out = [];
  String(t || "").split(/\n{2,}/).forEach((morceau) => {
    for (let i = 0; i < morceau.length; i += 1900) out.push(paragraphe(morceau.slice(i, i + 1900)));
  });
  return out;
}

function corpsPage(x) {
  const jour = String(x.cree_le || "").slice(0, 10).split("-").reverse().join("/");
  const blocs = [titreBloc("Prospection terrain du " + jour + " (Débrief Terrain)")];
  // Contexte d'abord : tes notes telles quelles (ou la synthèse complète si dicté)
  const contexte = x.contexte || x.debrief;
  if (contexte) { blocs.push(titreBloc("Contexte")); paragraphes(contexte).forEach((b) => blocs.push(b)); blocs.push(titreBloc("Fiche")); }
  [
    ["Résultat", x.resultat], ["Activité", x.activite], ["Taille", x.taille],
    ["Besoin", x.besoin], ["Ce qu'il y gagnerait", x.gain_attendu], ["Urgence", x.urgence],
    ["Fournisseur actuel", x.fournisseur_actuel], ["Fin de contrat", x.fin_contrat], ["Satisfaction", x.satisfaction],
    ["Offre présentée", x.offre], ["Objections", x.objection], ["Ma réponse", x.reponse_objection], ["Signaux d'achat", x.signaux_achat],
    ["Message de relance prêt", x.brouillon_relance],
  ].forEach(([k, v]) => { if (v && v !== "inconnu" && v !== "inconnue") blocs.push(paragraphe(k + " : " + v)); });
  if (x.debrief && x.debrief !== contexte) blocs.push(paragraphe("Transcription brute : " + x.debrief));
  return blocs.slice(0, 90);
}

// Ce que la carte Notion contient déjà (longueur du débrief, nombre de suivis)
function etatNotion(x) {
  return { d: String(x.debrief || "").length, c: String(x.contexte || "").length, s: (x.suivi || []).length };
}

// Blocs à ajouter en bas de la carte : la partie nouvelle du débrief et les nouveaux suivis
function nouveautes(x, memo) {
  const blocs = [];
  const jour = Utilities.formatDate(new Date(), "Europe/Paris", "dd/MM/yyyy");
  const debrief = String(x.debrief || "");
  // Anciennes cartes sans mémoire : on repart du dernier séparateur de fusion
  const depuis = memo.d !== undefined ? memo.d : (debrief.lastIndexOf("\n---\n") >= 0 ? debrief.lastIndexOf("\n---\n") : debrief.length);
  // Nouvelle visite : le contexte ajouté depuis le dernier envoi (sinon le débrief)
  const contexte = String(x.contexte || "");
  let neufContexte = "";
  if (contexte) {
    const depuisC = memo.c !== undefined ? memo.c : (contexte.lastIndexOf("\n---\n") >= 0 ? contexte.lastIndexOf("\n---\n") : contexte.length);
    if (contexte.length > depuisC) neufContexte = contexte.slice(depuisC).replace(/^\s*-*\s*/, "").trim();
  }
  if (debrief.length > depuis || neufContexte) {
    const neuf = neufContexte || debrief.slice(depuis).replace(/^\s*-*\s*/, "").trim();
    if (neuf) {
      blocs.push(titreBloc((/^Mise à jour du/.test(neuf) ? "Mise à jour du " : "Nouvelle visite du ") + jour + " (Débrief Terrain)"));
      paragraphes(neuf.replace(/^(Mise à jour|Visite) du [\d/]+ :\n/, "")).forEach((b) => blocs.push(b));
      if (x.prochaine_etape) blocs.push(paragraphe("Prochaine étape : " + x.prochaine_etape));
    }
  }
  const suivis = x.suivi || [];
  const dejaSuivis = memo.s || 0;
  if (suivis.length > dejaSuivis) {
    suivis.slice(dejaSuivis).forEach((sv) => {
      const le = String(sv.le || "").slice(0, 10).split("-").reverse().join("/");
      blocs.push(paragraphe("Suivi du " + le + " : " + sv.action + (x.prochaine_etape ? " · Prochaine étape : " + x.prochaine_etape : "")));
    });
  }
  return blocs.slice(0, 20);
}

// Crée ou met à jour la carte Notion de la fiche. Une erreur Notion ne bloque jamais le Sheet.
function envoyerNotion(x) {
  const p = proprietes();
  if (!p.getProperty("NOTION_TOKEN") || !x || !x.id) return;
  const base = BASES_NOTION[x.marque] || BASES_NOTION["Go EASY"];
  try {
    const cle = "notion_" + x.id;
    const memo = JSON.parse(p.getProperty(cle) || "null");
    const signature = [x.resultat, x.interet].join("|");
    if (memo && memo.source === base.source) {
      const props = proprietesCommunes(x);
      if (memo.signature !== signature) Object.assign(props, etapeEtStatut(x));
      notion("patch", "/pages/" + memo.page, { properties: props });
      // Nouveau débrief fusionné (doublon) ou nouveau suivi (bouton Fait) : ajouté en bas de la carte
      const ajout = nouveautes(x, memo);
      if (ajout.length) notion("patch", "/blocks/" + memo.page + "/children", { children: ajout });
      p.setProperty(cle, JSON.stringify(Object.assign(etatNotion(x), { page: memo.page, source: base.source, signature: signature })));
    } else {
      // Marque changée dans l'appli : l'ancienne carte part à la corbeille
      if (memo) try { notion("patch", "/pages/" + memo.page, { in_trash: true }); } catch (err) { console.warn(err); }
      const props = Object.assign(proprietesCommunes(x), etapeEtStatut(x), base.extra, {
        "Assigné à": { select: { name: ASSIGNE } },
        "Date 1er contact": dateNotion(x.cree_le),
      });
      if (base.entree) props[base.entree] = dateNotion(x.cree_le);
      const cree = notion("post", "/pages", {
        parent: { type: "data_source_id", data_source_id: base.source },
        properties: props,
        children: corpsPage(x),
      });
      p.setProperty(cle, JSON.stringify(Object.assign(etatNotion(x), { page: cree.id, source: base.source, signature: signature })));
    }
  } catch (err) {
    console.warn("Notion", err);
  }
}

function supprimerNotion(id) {
  const p = proprietes();
  const memo = JSON.parse(p.getProperty("notion_" + id) || "null");
  if (!memo) return;
  try { notion("patch", "/pages/" + memo.page, { in_trash: true }); } catch (err) { console.warn("Notion", err); }
  p.deleteProperty("notion_" + id);
}

// Test : envoie une fiche d'essai dans la pipeline Go EASY puis l'affiche dans le journal.
function testerNotion() {
  const essai = { id: "essai-" + Date.now(), marque: "Go EASY", cree_le: new Date().toISOString(), etablissement: "ESSAI Débrief Terrain (à supprimer)", resultat: "À rappeler", interet: "tiède", decideur: "Test", role: "gérant", prochaine_etape: "Supprimer cette carte d'essai", date_relance: Utilities.formatDate(new Date(), FUSEAU, "yyyy-MM-dd"), resume: "Carte créée par le test de l'appli" };
  proprietes().deleteProperty("NOTION_DERNIERE_ERREUR");
  envoyerNotion(essai);
  const memo = proprietes().getProperty("notion_" + essai.id);
  Logger.log(memo ? "OK : carte créée dans Go EASY, à relancer aujourd'hui. Tu peux la supprimer dans Notion." : "Échec : regarde les messages d'erreur ci-dessus.");
}

// Diagnostic : affiche dans le Journal d'exécution tout ce que l'intégration voit dans Notion,
// avec les colonnes des bases. Aucune donnée de prospect n'est lue, seulement la structure.
function listerNotion() {
  const tout = notion("post", "/search", { page_size: 100 });
  const titre = (o) => {
    if (o.title && o.title.length !== undefined) return o.title.map((t) => t.plain_text).join("");
    const p = Object.values(o.properties || {}).find((x) => x.type === "title");
    return p ? p.title.map((t) => t.plain_text).join("") : "";
  };
  const lignes = ["Éléments visibles : " + (tout.results || []).length];
  (tout.results || []).forEach((o) => {
    if (o.object === "page" && o.parent && o.parent.type === "data_source_id") return; // lignes de base : ignorées
    lignes.push("- " + o.object + " : " + (titre(o) || "(sans titre)") + " | id " + o.id);
  });
  const sources = notion("post", "/search", { filter: { property: "object", value: "data_source" }, page_size: 100 });
  (sources.results || []).forEach((ds) => {
    lignes.push("=== BASE " + (titre(ds) || "(sans titre)") + " | id " + ds.id);
    Object.keys(ds.properties || {}).forEach((k) => {
      const prop = ds.properties[k];
      const options = (prop[prop.type] && prop[prop.type].options) || [];
      lignes.push("  - " + k + " : " + prop.type + (options.length ? " [" + options.map((o) => o.name).join(", ") + "]" : ""));
    });
  });
  Logger.log(lignes.join("\n"));
}


// ---------- Google Agenda ----------
// Le bouton « Ajouter à l'agenda » crée un événement à 9 h le jour de la relance.
// Si la date change, l'événement est déplacé ; si la relance est faite ou la fiche supprimée, il est retiré.
// Première fois : choisis "autoriserAgenda" dans la liste en haut, clique sur Exécuter, autorise.
// L'agenda utilisé est celui du compte Google propriétaire de ce script.
function agenda() {
  return CalendarApp.getDefaultCalendar();
}

function autoriserAgenda() {
  console.log("OK : agenda « " + agenda().getName() + " » prêt.");
}

function majAgenda(fiche, creer) {
  if (!fiche || !fiche.id) return "rien";
  const p = proprietes();
  const cle = "agenda_" + fiche.id;
  const idEv = p.getProperty(cle);
  if (!idEv && !creer) return "rien";
  const cal = agenda();
  let ev = null;
  if (idEv) { try { ev = cal.getEventById(idEv); } catch (err) { ev = null; } }
  const rdv = rdvOuvert(fiche);
  if (!rdv && (!fiche.date_relance || fiche.relance_faite)) {
    if (ev) ev.deleteEvent();
    if (idEv) p.deleteProperty(cle);
    return "retiré";
  }
  // RDV : à son heure, 1 h ; relance : 9 h, 15 min
  const d = String(rdv ? fiche.date_rdv : fiche.date_relance).split("-").map(Number);
  const hm = rdv && /^\d{2}:\d{2}$/.test(fiche.heure_rdv || "") ? fiche.heure_rdv.split(":").map(Number) : [9, 0];
  const debut = new Date(d[0], d[1] - 1, d[2], hm[0], hm[1]);
  const fin = new Date(debut.getTime() + (rdv ? 60 : 15) * 60000);
  const titre = (rdv ? "RDV " : "Relancer ") + (fiche.etablissement || "prospect") + (fiche.marque ? " (" + fiche.marque + ")" : "");
  const description = [
    fiche.decideur ? "Contact : " + fiche.decideur + (fiche.role ? ", " + fiche.role : "") : "",
    fiche.telephone ? "Tél : " + fiche.telephone : "",
    fiche.email ? "Email : " + fiche.email : "",
    fiche.adresse ? "Adresse : " + fiche.adresse : "",
    fiche.prochaine_etape ? "Prochaine étape : " + fiche.prochaine_etape : "",
    fiche.brouillon_relance ? "\nMessage :\n" + fiche.brouillon_relance : "",
  ].filter(String).join("\n");
  if (ev) {
    ev.setTime(debut, fin);
    ev.setTitle(titre);
    ev.setDescription(description);
    return "mis à jour";
  }
  ev = cal.createEvent(titre, debut, fin, { description: description, location: fiche.adresse || "" });
  ev.addPopupReminder(0);
  p.setProperty(cle, ev.getId());
  return "créé";
}


// ---------- Réponses aux objections (liste par marque, modifiée dans l'appli) ----------
function lireObjections() {
  try { return JSON.parse(proprietes().getProperty("objections") || "null"); } catch (err) { return null; }
}

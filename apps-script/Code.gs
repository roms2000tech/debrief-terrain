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
      (demande.fiches || []).forEach(envoyerNotion);
    } else if (demande.action === "supprimer") {
      const ligne = trouverLigne(f, demande.id);
      if (ligne) f.deleteRow(ligne);
      supprimerNotion(demande.id);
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

// ---------- Notion : chaque fiche devient une ligne de ta base « Prospects » ----------
// Installation (une seule fois) :
// 1. Paramètres du projet (roue dentée à gauche) > Propriétés du script, ajoute :
//    NOTION_TOKEN = le secret de ton intégration Notion
//    NOTION_PAGE  = le lien de la page Notion où créer la base
// 2. Choisis "installerNotion" dans la liste en haut, clique sur Exécuter.
// La base est créée, puis toutes les fiches du Sheet y sont envoyées.
// "Vider l'historique" dans l'appli ne touche pas à Notion.
const NOTION_VERSION = "2026-03-11";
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

const CHOIX = (noms) => ({ select: { options: noms.map((n) => ({ name: n })) } });

function installerNotion() {
  const p = proprietes();
  if (!p.getProperty("NOTION_TOKEN")) throw new Error("Ajoute NOTION_TOKEN dans les propriétés du script");
  const lien = p.getProperty("NOTION_PAGE") || "";
  const brut = (lien.replace(/-/g, "").match(/[0-9a-f]{32}/gi) || []).pop();
  if (!brut) throw new Error("NOTION_PAGE doit contenir le lien de ta page Notion");
  const base = notion("post", "/databases", {
    parent: { type: "page_id", page_id: brut },
    title: [{ text: { content: "Prospects (Débrief Terrain)" } }],
    initial_data_source: {
      properties: {
        "Établissement": { title: {} },
        "Résultat": CHOIX(["RDV obtenu", "À rappeler", "Pas intéressé", "Absent", "Non précisé"]),
        "Intérêt": CHOIX(["chaud", "tiède", "froid", "inconnu"]),
        "Date de relance": { date: {} },
        "Relance faite": { checkbox: {} },
        "Contact": { rich_text: {} },
        "Fonction": { rich_text: {} },
        "Décideur ?": CHOIX(["oui", "non", "inconnu"]),
        "Téléphone": { phone_number: {} },
        "Email": { email: {} },
        "Activité": { rich_text: {} },
        "Adresse": { rich_text: {} },
        "Besoin": { rich_text: {} },
        "Urgence": CHOIX(["haute", "moyenne", "faible", "inconnue"]),
        "Fournisseur actuel": { rich_text: {} },
        "Budget": { rich_text: {} },
        "Délai de décision": { rich_text: {} },
        "Objections": { rich_text: {} },
        "Prochaine étape": { rich_text: {} },
        "Message de relance": { rich_text: {} },
        "Résumé": { rich_text: {} },
        "Créée le": { date: {} },
        "Identifiant appli": { rich_text: {} },
      },
    },
  });
  let source = base.data_sources && base.data_sources[0] && base.data_sources[0].id;
  if (!source) source = notion("get", "/databases/" + base.id).data_sources[0].id;
  p.setProperty("NOTION_SOURCE", source);
  // Nouvelle base : on oublie les liens vers les pages de l'ancienne base
  Object.keys(p.getProperties()).filter((k) => k.indexOf("notion_") === 0).forEach((k) => p.deleteProperty(k));
  // Envoie l'historique déjà présent dans le Sheet
  const f = feuille();
  const n = f.getLastRow() - 1;
  if (n > 0) f.getRange(2, COLONNES.length, n, 1).getValues().forEach((l) => {
    try { envoyerNotion(JSON.parse(l[0])); } catch (err) { console.warn(err); }
  });
  Logger.log("Base Notion créée : " + (base.url || base.id));
}

function texteNotion(v) {
  const t = String(v == null ? "" : v).slice(0, 2000);
  return { rich_text: t ? [{ text: { content: t } }] : [] };
}
function dateNotion(v) {
  return { date: /^\d{4}-\d{2}-\d{2}/.test(v || "") ? { start: String(v).slice(0, 10) } : null };
}
function choixNotion(v) {
  return { select: v ? { name: String(v).slice(0, 100) } : null };
}

function proprietesNotion(x) {
  return {
    "Établissement": { title: [{ text: { content: String(x.etablissement || "Sans nom").slice(0, 2000) } }] },
    "Résultat": choixNotion(x.resultat),
    "Intérêt": choixNotion(x.interet),
    "Date de relance": dateNotion(x.date_relance),
    "Relance faite": { checkbox: !!x.relance_faite },
    "Contact": texteNotion(x.decideur),
    "Fonction": texteNotion(x.role),
    "Décideur ?": choixNotion(x.est_decideur),
    "Téléphone": { phone_number: x.telephone || null },
    "Email": { email: x.email || null },
    "Activité": texteNotion(x.activite),
    "Adresse": texteNotion(x.adresse),
    "Besoin": texteNotion(x.besoin),
    "Urgence": choixNotion(x.urgence),
    "Fournisseur actuel": texteNotion(x.fournisseur_actuel),
    "Budget": texteNotion(x.budget),
    "Délai de décision": texteNotion(x.delai_decision),
    "Objections": texteNotion(x.objection),
    "Prochaine étape": texteNotion(x.prochaine_etape),
    "Message de relance": texteNotion(x.brouillon_relance),
    "Résumé": texteNotion(x.resume),
    "Créée le": dateNotion(x.cree_le),
    "Identifiant appli": texteNotion(x.id),
  };
}

// Crée ou met à jour la page Notion de la fiche. Une erreur Notion ne bloque jamais le Sheet.
function envoyerNotion(x) {
  const p = proprietes();
  const source = p.getProperty("NOTION_SOURCE");
  if (!source || !p.getProperty("NOTION_TOKEN") || !x || !x.id) return;
  try {
    const cle = "notion_" + x.id;
    const page = p.getProperty(cle);
    if (page) {
      notion("patch", "/pages/" + page, { properties: proprietesNotion(x) });
    } else {
      const cree = notion("post", "/pages", {
        parent: { type: "data_source_id", data_source_id: source },
        properties: proprietesNotion(x),
        children: x.debrief ? [{ object: "block", type: "paragraph", paragraph: texteNotion("Débrief dicté : " + x.debrief) }] : [],
      });
      p.setProperty(cle, cree.id);
    }
  } catch (err) {
    console.warn("Notion", err);
  }
}

function supprimerNotion(id) {
  const p = proprietes();
  const page = p.getProperty("notion_" + id);
  if (!page) return;
  try { notion("patch", "/pages/" + page, { in_trash: true }); } catch (err) { console.warn("Notion", err); }
  p.deleteProperty("notion_" + id);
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

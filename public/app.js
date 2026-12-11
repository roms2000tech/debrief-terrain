// Débrief Terrain : toute la logique côté téléphone.
// Les fiches sont gardées dans le stockage du navigateur (localStorage).

// ---------- Outils ----------
const $ = (id) => document.getElementById(id);
const aujourdhui = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-JJ, heure locale
const echapper = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dateFr = (iso) => (iso ? new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }) : "");

function toast(message) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = message;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

const stock = {
  fiches: () => JSON.parse(localStorage.getItem("fiches") || "[]"),
  sauver: (f) => localStorage.setItem("fiches", JSON.stringify(f)),
  reglage: (cle) => localStorage.getItem("reglage-" + cle) || "",
  regler: (cle, val) => localStorage.setItem("reglage-" + cle, val),
};

// ---------- Navigation ----------
function afficher(idEcran) {
  document.querySelectorAll(".ecran").forEach((e) => e.classList.toggle("actif", e.id === idEcran));
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("actif", b.dataset.ecran === idEcran));
  if (idEcran === "ecran-relances") rendreRelances();
  if (idEcran === "ecran-historique") rendreFiches();
  window.scrollTo(0, 0);
}
document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => afficher(b.dataset.ecran)));

// ---------- Dictée ----------
// Deux modes :
// 1. Reconnaissance vocale du navigateur (gratuite, texte en direct) : Chrome Android, ordinateur.
// 2. Enregistrement audio + transcription serveur (Voxtral) : iPhone, si la clé Mistral est configurée.
// Sur iPhone sans clé : le bouton ouvre la zone de texte pour utiliser le micro du clavier.
const Reco = window.SpeechRecognition || window.webkitSpeechRecognition;
const estIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let mode = estIOS ? "clavier" : Reco ? "navigateur" : "clavier";
let reco = null;
let ecoute = false;
let texteAvant = "";

// La transcription serveur est-elle disponible ? (clé Mistral présente)
fetch("/api/transcribe").then((r) => r.json()).then((d) => {
  if (d.disponible && window.MediaRecorder && (estIOS || !Reco)) mode = "enregistrement";
  majAideMicro();
}).catch(() => majAideMicro());

function majAideMicro() {
  $("micro-info").textContent = mode === "clavier"
    ? "Sur iPhone : appuie sur le bouton, puis sur le micro du clavier pour dicter."
    : "";
}

function etatMicro(actif, libelle) {
  $("btn-micro").classList.toggle("ecoute", actif);
  $("micro-label").textContent = libelle;
}

// Mode 1 : navigateur
function demarrerDictee() {
  reco = new Reco();
  reco.lang = "fr-FR";
  reco.continuous = true;
  reco.interimResults = true;
  texteAvant = $("texte").value ? $("texte").value.trim() + " " : "";
  reco.onresult = (ev) => {
    let final = "", provisoire = "";
    for (let i = 0; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) final += r[0].transcript + " ";
      else provisoire += r[0].transcript;
    }
    $("texte").value = texteAvant + final + provisoire;
  };
  reco.onerror = (ev) => {
    if (ev.error === "not-allowed") $("micro-info").textContent = "Autorise le micro pour ce site dans les réglages du navigateur.";
    else if (ev.error !== "no-speech" && ev.error !== "aborted") $("micro-info").textContent = "Erreur de dictée : " + ev.error;
  };
  reco.onend = () => {
    if (ecoute) {
      texteAvant = $("texte").value.trim() + " ";
      try { reco.start(); } catch { arreterDictee(); }
    }
  };
  reco.start();
  ecoute = true;
  etatMicro(true, "J'écoute... appuie pour arrêter");
}
function arreterDictee() {
  ecoute = false;
  if (reco) reco.stop();
  etatMicro(false, "Appuie pour dicter");
}

// Mode 2 : enregistrement puis transcription
let enregistreur = null, morceaux = [], minuteur = null, debut = 0;
const DUREE_MAX = 180; // secondes

async function demarrerEnregistrement() {
  let flux;
  try {
    flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    $("micro-info").textContent = "Autorise le micro : Réglages de l'iPhone > Safari > Microphone, ou réessaie.";
    return;
  }
  const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
  enregistreur = new MediaRecorder(flux, { mimeType: type || undefined, audioBitsPerSecond: 48000 });
  morceaux = [];
  enregistreur.ondataavailable = (e) => e.data.size && morceaux.push(e.data);
  enregistreur.onstop = () => { flux.getTracks().forEach((t) => t.stop()); transcrire(new Blob(morceaux, { type: enregistreur.mimeType || type })); };
  enregistreur.start();
  ecoute = true;
  debut = Date.now();
  const tic = () => {
    const s = Math.round((Date.now() - debut) / 1000);
    etatMicro(true, `Enregistrement ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} · appuie pour arrêter`);
    if (s >= DUREE_MAX) arreterEnregistrement();
  };
  tic();
  minuteur = setInterval(tic, 500);
}
function arreterEnregistrement() {
  ecoute = false;
  clearInterval(minuteur);
  if (enregistreur && enregistreur.state !== "inactive") enregistreur.stop();
  etatMicro(false, "Transcription...");
}
async function transcrire(blob) {
  $("btn-micro").disabled = true;
  try {
    const audio = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.readAsDataURL(blob); });
    const rep = await fetch("/api/transcribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ audio, type: blob.type }) });
    const data = await rep.json();
    if (!rep.ok) throw new Error(data.erreur || "Erreur " + rep.status);
    const avant = $("texte").value.trim();
    $("texte").value = (avant ? avant + " " : "") + data.texte;
    localStorage.setItem("brouillon", $("texte").value);
    $("micro-info").textContent = "";
  } catch (err) {
    $("micro-info").textContent = (navigator.onLine ? "Échec de la transcription : " + err.message : "Pas de réseau.") + " Tu peux dicter avec le micro du clavier.";
  } finally {
    $("btn-micro").disabled = false;
    etatMicro(false, "Appuie pour dicter");
  }
}

$("btn-micro").addEventListener("click", () => {
  if (mode === "clavier") { $("texte").focus(); return; }
  if (mode === "enregistrement") return ecoute ? arreterEnregistrement() : demarrerEnregistrement();
  ecoute ? arreterDictee() : demarrerDictee();
});
function stopperEcoute() {
  if (!ecoute) return;
  mode === "enregistrement" ? arreterEnregistrement() : arreterDictee();
}

// ---------- Photo (réduite avant envoi pour aller vite et coûter peu) ----------
let photoData = null;

function reduireImage(fichier, max = 1024) {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => {
      const echelle = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * echelle);
      c.height = Math.round(img.height * echelle);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL("image/jpeg", 0.75));
    };
    img.onerror = ko;
    img.src = URL.createObjectURL(fichier);
  });
}

$("photo").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  photoData = await reduireImage(f);
  $("apercu-photo").src = photoData;
  $("apercu-photo").hidden = false;
  $("btn-suppr-photo").hidden = false;
});
$("btn-suppr-photo").addEventListener("click", () => {
  photoData = null;
  $("photo").value = "";
  $("apercu-photo").hidden = true;
  $("btn-suppr-photo").hidden = true;
});

// ---------- Analyse par l'IA ----------
let ficheEnCours = null;

$("btn-analyser").addEventListener("click", async () => {
  if (ecoute) { stopperEcoute(); return toast("Attends la fin de la transcription"); }
  const texte = $("texte").value.trim();
  if (!texte && !photoData) { toast("Dicte ou tape ton débrief d'abord"); return; }

  $("btn-analyser").disabled = true;
  $("etat-analyse").textContent = "L'IA remplit la fiche...";
  try {
    const rep = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texte, photo: photoData, aujourdhui: aujourdhui(), prenom: stock.reglage("prenom") }),
    });
    const data = await rep.json();
    if (!rep.ok) throw new Error(data.erreur || "Erreur " + rep.status);
    $("badge-demo").hidden = !data.demo;
    ficheEnCours = { ...data.fiche, debrief: texte, photo: photoData ? await reduireImageDepuisData(photoData, 320) : null };
    idEdition = null;
    modeFiche(false);
    rendreFormulaire(ficheEnCours);
    $("etat-analyse").textContent = "";
    afficher("ecran-fiche");
  } catch (err) {
    $("etat-analyse").textContent = navigator.onLine
      ? "Échec : " + err.message
      : "Pas de réseau. Ton texte est gardé, réessaie dès que tu as du réseau.";
  } finally {
    $("btn-analyser").disabled = false;
  }
});

// Miniature pour l'historique (évite de remplir la mémoire du téléphone)
function reduireImageDepuisData(dataUrl, max) {
  return fetch(dataUrl).then((r) => r.blob()).then((b) => reduireImage(b, max));
}

// Brouillon du débrief gardé si l'appli se ferme
$("texte").addEventListener("input", () => localStorage.setItem("brouillon", $("texte").value));
$("texte").value = localStorage.getItem("brouillon") || "";

// ---------- Fiche à valider (7 blocs) ----------
const RESULTATS = ["RDV obtenu", "À rappeler", "Pas intéressé", "Absent", "Non précisé"];
const BLOCS = [
  { titre: "Résultat de la visite", ouvert: true, champs: [["resultat", "Résultat", RESULTATS]] },
  { titre: "Établissement", champs: [["etablissement", "Nom"], ["activite", "Activité"], ["adresse", "Adresse"], ["taille", "Taille (salariés, points de vente)"], ["meilleur_moment", "Meilleur moment pour repasser"]] },
  { titre: "Contact", ouvert: true, champs: [["decideur", "Nom"], ["role", "Fonction"], ["est_decideur", "Est-ce le décideur ?", ["oui", "non", "inconnu"]], ["autre_decideur", "Sinon, qui décide ?"], ["telephone", "Téléphone", "tel"], ["email", "Email", "email"], ["canal_prefere", "Canal préféré", ["SMS", "Appel", "Email", "Visite", "inconnu"]]] },
  { titre: "Situation actuelle", champs: [["fournisseur_actuel", "Solution ou fournisseur actuel"], ["fin_contrat", "Fin de contrat"], ["satisfaction", "Satisfaction", "zone"]] },
  { titre: "Besoin et qualification", champs: [["besoin", "Problème exprimé", "zone"], ["gain_attendu", "Ce qu'il y gagnerait", "zone"], ["urgence", "Urgence", ["haute", "moyenne", "faible", "inconnue"]], ["budget", "Budget évoqué"], ["delai_decision", "Délai de décision"]] },
  { titre: "Échange", champs: [["offre", "Offre présentée"], ["objection", "Objections", "zone"], ["reponse_objection", "Ta réponse", "zone"], ["signaux_achat", "Signaux d'achat", "zone"]] },
  { titre: "Suite", ouvert: true, champs: [["interet", "Intérêt", ["chaud", "tiède", "froid", "inconnu"]], ["prochaine_etape", "Prochaine étape"], ["date_relance", "Date de relance", "date"], ["brouillon_relance", "Message de relance", "zone"], ["resume", "Résumé", "zone"]] },
];

// Infos clés d'une prospection réussie : on signale celles qui manquent
const CLES = [
  ["decideur", "nom du contact"],
  ["est_decideur", "décideur ?", (v) => v && v !== "inconnu"],
  ["telephone", "téléphone ou email", (v, f) => v || f.email],
  ["besoin", "besoin"],
  ["fournisseur_actuel", "fournisseur actuel"],
  ["budget", "budget"],
  ["delai_decision", "délai de décision"],
  ["prochaine_etape", "prochaine étape"],
];
function infosManquantes(f) {
  if (f.resultat === "Absent") return [];
  return CLES.filter(([cle, , ok]) => !(ok ? ok(f[cle], f) : String(f[cle] || "").trim())).map(([, lib]) => lib);
}

function rendreChamp([cle, libelle, type], f) {
  const v = echapper(f[cle]);
  let champ;
  if (Array.isArray(type)) champ = `<select name="${cle}">${type.map((o) => `<option ${o === f[cle] ? "selected" : ""}>${o}</option>`).join("")}</select>`;
  else if (type === "zone") champ = `<textarea name="${cle}" rows="3">${v}</textarea>`;
  else champ = `<input name="${cle}" type="${type || "text"}" value="${v}">`;
  return `<label>${libelle}${champ}</label>`;
}

function rendreFormulaire(f, toutOuvert = false) {
  const manque = infosManquantes(f);
  $("infos-manquantes").hidden = !manque.length;
  $("infos-manquantes").innerHTML = manque.length ? `<strong>À demander la prochaine fois :</strong> ${manque.join(", ")}` : "";
  $("form-fiche").innerHTML = BLOCS.map((b, i) => `<details class="bloc" ${b.ouvert || toutOuvert ? "open" : ""}>
      <summary><span class="num">${i + 1}</span>${b.titre}</summary>
      <div class="contenu">${b.champs.map((c) => rendreChamp(c, f)).join("")}</div>
    </details>`).join("");
}

// Modification d'une fiche déjà enregistrée
let idEdition = null;
let ecranRetour = "ecran-debrief";

function modeFiche(edition) {
  $("titre-fiche").textContent = edition ? "Modifier la fiche" : "Ta fiche est prête";
  $("btn-valider").textContent = edition ? "Enregistrer les modifications" : "Valider la fiche";
}

function ouvrirFiche(id) {
  const f = stock.fiches().find((x) => x.id === id);
  if (!f) return;
  ecranRetour = document.querySelector(".ecran.actif")?.id || "ecran-historique";
  idEdition = id;
  ficheEnCours = f;
  modeFiche(true);
  rendreFormulaire(f, true);
  afficher("ecran-fiche");
}

$("btn-annuler").addEventListener("click", () => {
  const retour = idEdition ? ecranRetour : "ecran-debrief";
  idEdition = null;
  modeFiche(false);
  afficher(retour);
});

$("btn-valider").addEventListener("click", async () => {
  const donnees = Object.fromEntries(new FormData($("form-fiche")).entries());
  if (idEdition) {
    const fiches = stock.fiches().map((f) => {
      if (f.id !== idEdition) return f;
      const maj = { ...f, ...donnees, modifie_le: new Date().toISOString() };
      // Nouvelle date de relance : la relance redevient à faire
      if (donnees.date_relance !== f.date_relance) maj.relance_faite = false;
      return maj;
    });
    stock.sauver(fiches);
    const retour = ecranRetour;
    idEdition = null;
    modeFiche(false);
    toast("Modifications enregistrées");
    majPastille();
    return afficher(retour);
  }
  const fiche = {
    ...ficheEnCours,
    ...donnees,
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    cree_le: new Date().toISOString(),
    relance_faite: false,
  };
  const fiches = stock.fiches();
  fiches.unshift(fiche);
  stock.sauver(fiches);

  // Remise à zéro du débrief
  $("texte").value = "";
  localStorage.removeItem("brouillon");
  $("btn-suppr-photo").click();

  const envoye = await envoyerSheets(fiche);
  toast(envoye ? "Fiche enregistrée et envoyée au Sheet" : "Fiche enregistrée");
  majPastille();
  afficher("ecran-relances");
});

// ---------- Export Google Sheets (via un petit script Google, voir le guide) ----------
const COLONNES = ["cree_le", "resultat", "etablissement", "activite", "adresse", "taille", "meilleur_moment", "decideur", "role", "est_decideur", "autre_decideur", "telephone", "email", "canal_prefere", "fournisseur_actuel", "fin_contrat", "satisfaction", "besoin", "gain_attendu", "urgence", "budget", "delai_decision", "offre", "objection", "reponse_objection", "signaux_achat", "interet", "prochaine_etape", "date_relance", "brouillon_relance", "resume", "debrief"];

async function envoyerSheets(fiche) {
  const url = stock.reglage("sheets");
  if (!url) return false;
  try {
    // text/plain + no-cors : évite le blocage du navigateur avec Google Apps Script
    await fetch(url, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.fromEntries(COLONNES.map((c) => [c, fiche[c] ?? ""]))),
    });
    fiche.exporte = true;
    const fiches = stock.fiches().map((f) => (f.id === fiche.id ? { ...f, exporte: true } : f));
    stock.sauver(fiches);
    return true;
  } catch {
    return false;
  }
}

// ---------- Relances ----------
function carteRelance(f, enRetard) {
  const msg = f.brouillon_relance || "";
  const tel = (f.telephone || "").replace(/[^\d+]/g, "");
  const actions = [];
  if (msg) actions.push(`<button data-copier="${f.id}">Copier le message</button>`);
  if (tel) actions.push(`<a href="sms:${tel}?&body=${encodeURIComponent(msg)}">SMS</a>`, `<a href="tel:${tel}">Appeler</a>`);
  if (f.email) actions.push(`<a href="mailto:${encodeURIComponent(f.email)}?subject=${encodeURIComponent("Suite à notre rencontre")}&body=${encodeURIComponent(msg)}">Email</a>`);
  actions.push(`<button data-agenda="${f.id}">Ajouter à l'agenda</button>`);
  actions.push(`<button data-fait="${f.id}">Fait</button>`);
  return `<div class="carte ${enRetard ? "retard" : ""}" data-ouvrir="${f.id}">
    <button class="crayon" data-modifier="${f.id}" aria-label="Modifier"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4"/></svg></button>
    <h3>${echapper(f.etablissement || "Sans nom")}</h3>
    <div class="meta">${f.resultat ? `<span class="tag">${echapper(f.resultat)}</span> ` : ""}${echapper(f.decideur)} · <span class="interet-${echapper(f.interet)}">${echapper(f.interet)}</span> · ${dateFr(f.date_relance)}${enRetard ? " (en retard)" : ""}</div>
    <div class="meta">${echapper(f.prochaine_etape)}</div>
    ${msg ? `<div class="msg">${echapper(msg)}</div>` : ""}
    <div class="actions">${actions.join("")}</div>
  </div>`;
}

function relancesOuvertes() {
  return stock.fiches().filter((f) => f.date_relance && !f.relance_faite);
}

function rendreRelances() {
  const auj = aujourdhui();
  const ouvertes = relancesOuvertes().sort((a, b) => a.date_relance.localeCompare(b.date_relance));
  const dues = ouvertes.filter((f) => f.date_relance <= auj);
  const avenir = ouvertes.filter((f) => f.date_relance > auj);
  $("liste-relances").innerHTML = dues.length ? dues.map((f) => carteRelance(f, f.date_relance < auj)).join("") : `<p class="vide">Rien à relancer aujourd'hui.</p>`;
  $("liste-avenir").innerHTML = avenir.length ? avenir.map((f) => carteRelance(f, false)).join("") : `<p class="vide">Aucune relance programmée.</p>`;
}

function majPastille() {
  const n = relancesOuvertes().filter((f) => f.date_relance <= aujourdhui()).length;
  $("nb-relances").hidden = n === 0;
  $("nb-relances").textContent = n;
  // Pastille sur l'icône de l'appli installée, si le téléphone le permet
  if (navigator.setAppBadge) n ? navigator.setAppBadge(n).catch(() => {}) : navigator.clearAppBadge().catch(() => {});
}

// Fichier agenda (.ics) avec rappel à 9 h : le téléphone notifie, sans serveur.
function telechargerIcs(f) {
  const d = f.date_relance.replace(/-/g, "");
  const texte = (s) => String(s || "").replace(/[,;\\]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Debrief Terrain//FR", "BEGIN:VEVENT",
    `UID:${f.id}@debrief-terrain`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART:${d}T090000`, `DTEND:${d}T091500`,
    `SUMMARY:${texte("Relancer " + (f.etablissement || ""))}`,
    `DESCRIPTION:${texte([f.decideur, f.telephone, f.prochaine_etape, "", f.brouillon_relance].join("\n"))}`,
    "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", "DESCRIPTION:Relance", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = `relance-${(f.etablissement || "prospect").replace(/\W+/g, "-")}.ics`;
  a.click();
}

document.addEventListener("click", async (e) => {
  const t = e.target.closest("button, a, [data-ouvrir]");
  if (!t) return;
  // Crayon, ou clic sur la carte en dehors des boutons : ouvrir la fiche en modification
  const idCarte = t.dataset.modifier || (t.dataset.ouvrir && !e.target.closest(".actions") ? t.dataset.ouvrir : null);
  if (idCarte) return ouvrirFiche(idCarte);
  const trouver = (id) => stock.fiches().find((f) => f.id === id);
  if (t.dataset.copier) {
    await navigator.clipboard.writeText(trouver(t.dataset.copier).brouillon_relance);
    toast("Message copié");
  } else if (t.dataset.agenda) {
    telechargerIcs(trouver(t.dataset.agenda));
  } else if (t.dataset.fait) {
    stock.sauver(stock.fiches().map((f) => (f.id === t.dataset.fait ? { ...f, relance_faite: true } : f)));
    rendreRelances();
    majPastille();
  } else if (t.dataset.supprimer) {
    if (confirm("Supprimer cette fiche du téléphone ?")) {
      stock.sauver(stock.fiches().filter((f) => f.id !== t.dataset.supprimer));
      rendreFiches();
      majPastille();
    }
  }
});

// ---------- Historique + CSV ----------
function rendreFiches() {
  const fiches = stock.fiches();
  $("liste-fiches").innerHTML = fiches.length
    ? fiches.map((f) => `<div class="carte" data-ouvrir="${f.id}">
        <button class="crayon" data-modifier="${f.id}" aria-label="Modifier"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4"/></svg></button>
        <h3>${echapper(f.etablissement || "Sans nom")}</h3>
        <div class="meta">${new Date(f.cree_le).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · ${echapper(f.decideur)} · <span class="interet-${echapper(f.interet)}">${echapper(f.interet)}</span>${f.exporte ? " · envoyée au Sheet" : ""}</div>
        <div class="meta">${echapper(f.resume)}</div>
        ${f.photo ? `<img src="${f.photo}" alt="" style="max-width:120px;border-radius:6px;margin-top:6px">` : ""}
        <div class="actions" style="margin-top:6px"><button data-supprimer="${f.id}">Supprimer</button></div>
      </div>`).join("")
    : `<p class="vide">Aucune fiche pour l'instant.</p>`;
}

$("btn-csv").addEventListener("click", () => {
  const cellule = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lignes = [COLONNES.join(";"), ...stock.fiches().map((f) => COLONNES.map((c) => cellule(f[c])).join(";"))];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + lignes.join("\n")], { type: "text/csv;charset=utf-8" }));
  a.download = `fiches-${aujourdhui()}.csv`;
  a.click();
});

// ---------- Réglages ----------
$("reglage-prenom").value = stock.reglage("prenom");
$("reglage-sheets").value = stock.reglage("sheets");
$("reglage-prenom").addEventListener("change", (e) => stock.regler("prenom", e.target.value.trim()));
$("reglage-sheets").addEventListener("change", (e) => stock.regler("sheets", e.target.value.trim()));
$("btn-test-sheets").addEventListener("click", async () => {
  stock.regler("sheets", $("reglage-sheets").value.trim());
  if (!stock.reglage("sheets")) { $("etat-reglages").textContent = "Colle d'abord l'adresse du script."; return; }
  await envoyerSheets({ id: "test", cree_le: new Date().toISOString(), etablissement: "TEST Débrief Terrain", resume: "Ligne de test, tu peux la supprimer" });
  $("etat-reglages").textContent = "Envoyé. Vérifie qu'une ligne TEST est apparue dans ton Sheet.";
});

// ---------- Démarrage ----------
majPastille();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");

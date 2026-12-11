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

// ---------- Dictée (reconnaissance vocale du navigateur, gratuite) ----------
const Reco = window.SpeechRecognition || window.webkitSpeechRecognition;
let reco = null;
let ecoute = false;
let texteAvant = "";

if (!Reco) {
  $("micro-info").textContent = "Dictée non disponible dans ce navigateur. Utilise le micro du clavier pour dicter dans la zone de texte.";
}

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
  // Certains téléphones coupent l'écoute après un silence : on relance tant que l'utilisateur n'a pas arrêté.
  reco.onend = () => {
    if (ecoute) {
      texteAvant = $("texte").value.trim() + " ";
      try { reco.start(); } catch { arreterDictee(); }
    }
  };
  reco.start();
  ecoute = true;
  $("btn-micro").classList.add("ecoute");
  $("micro-label").textContent = "J'écoute... appuie pour arrêter";
}

function arreterDictee() {
  ecoute = false;
  if (reco) reco.stop();
  $("btn-micro").classList.remove("ecoute");
  $("micro-label").textContent = "Appuie pour dicter";
}

$("btn-micro").addEventListener("click", () => {
  if (!Reco) { $("texte").focus(); return; }
  ecoute ? arreterDictee() : demarrerDictee();
});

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
  if (ecoute) arreterDictee();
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

// ---------- Fiche à valider ----------
const CHAMPS = [
  ["etablissement", "Établissement"],
  ["decideur", "Décideur"],
  ["role", "Fonction"],
  ["telephone", "Téléphone", "tel"],
  ["email", "Email", "email"],
  ["adresse", "Adresse"],
  ["besoin", "Besoin", "zone"],
  ["objection", "Objection", "zone"],
  ["offre", "Offre présentée"],
  ["interet", "Intérêt", "interet"],
  ["prochaine_etape", "Prochaine étape"],
  ["date_relance", "Date de relance", "date"],
  ["brouillon_relance", "Message de relance", "zone"],
  ["resume", "Résumé", "zone"],
];

function rendreFormulaire(f) {
  $("form-fiche").innerHTML = CHAMPS.map(([cle, libelle, type]) => {
    const v = echapper(f[cle]);
    let champ;
    if (type === "zone") champ = `<textarea name="${cle}" rows="3">${v}</textarea>`;
    else if (type === "interet")
      champ = `<select name="${cle}">${["chaud", "tiède", "froid", "inconnu"].map((o) => `<option ${o === f[cle] ? "selected" : ""}>${o}</option>`).join("")}</select>`;
    else champ = `<input name="${cle}" type="${type || "text"}" value="${v}">`;
    return `<label>${libelle}${champ}</label>`;
  }).join("");
}

$("btn-annuler").addEventListener("click", () => afficher("ecran-debrief"));

$("btn-valider").addEventListener("click", async () => {
  const donnees = Object.fromEntries(new FormData($("form-fiche")).entries());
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
const COLONNES = ["cree_le", "etablissement", "decideur", "role", "telephone", "email", "adresse", "besoin", "objection", "offre", "interet", "prochaine_etape", "date_relance", "resume", "brouillon_relance", "debrief"];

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
  return `<div class="carte ${enRetard ? "retard" : ""}">
    <h3>${echapper(f.etablissement || "Sans nom")}</h3>
    <div class="meta">${echapper(f.decideur)} · <span class="interet-${echapper(f.interet)}">${echapper(f.interet)}</span> · ${dateFr(f.date_relance)}${enRetard ? " (en retard)" : ""}</div>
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
  const t = e.target;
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
    ? fiches.map((f) => `<div class="carte">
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

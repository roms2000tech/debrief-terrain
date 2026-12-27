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

// Raccourcis d'adresse : « Castelnau » tout seul devient « Castelnau-le-Lez »
const RACCOURCIS = [[/\bcastelnau(?![-\w]|\s+le\s+lez)/gi, "Castelnau-le-Lez"]];
const raccourcis = (t) => RACCOURCIS.reduce((v, [motif, rempl]) => v.replace(motif, rempl), String(t || ""));

const stock = {
  fiches: () => JSON.parse(localStorage.getItem("fiches") || "[]"),
  sauver: (f) => localStorage.setItem("fiches", JSON.stringify(f.map((x) => (x.adresse && raccourcis(x.adresse) !== x.adresse ? { ...x, adresse: raccourcis(x.adresse) } : x)))),
  reglage: (cle) => localStorage.getItem("reglage-" + cle) || "",
  regler: (cle, val) => localStorage.setItem("reglage-" + cle, val),
};

// ---------- Code d'accès ----------
// Session de 10 minutes : tant que l'appli sert, elle reste ouverte (même après un rafraîchissement).
// Après 10 minutes sans utilisation, le code est redemandé.
// Le téléphone garde aussi l'empreinte (SHA-256) du code pour déverrouiller sans réseau.
let codeSession = "";
const codeAcces = () => codeSession;
const SESSION_MAX = 10 * 60 * 1000;
const session = {
  lire: () => { try { const s = JSON.parse(localStorage.getItem("session") || "null"); return s && s.expire > Date.now() ? s : null; } catch { return null; } },
  prolonger: () => { if (codeSession) localStorage.setItem("session", JSON.stringify({ code: codeSession, expire: Date.now() + SESSION_MAX })); },
  fermer: () => localStorage.removeItem("session"),
};
let derniereActivite = 0;
["click", "input", "touchstart", "keydown"].forEach((ev) => document.addEventListener(ev, () => {
  if (!codeSession || Date.now() - derniereActivite < 15000) return;
  derniereActivite = Date.now();
  session.prolonger();
}, { passive: true, capture: true }));

async function empreinte(code) {
  const octets = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("debrief-terrain:" + code));
  return [...new Uint8Array(octets)].map((o) => o.toString(16).padStart(2, "0")).join("");
}

function verrouiller(message = "", oublier = false) {
  codeSession = "";
  session.fermer();
  if (oublier) localStorage.removeItem("code-empreinte");
  $("verrou").hidden = false;
  if (typeof appliquerTheme === "function") appliquerTheme();
  $("verrou-info").textContent = message;
  $("verrou-code").value = "";
  setTimeout(() => $("verrou-code").focus(), 50);
}

$("form-verrou").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = $("verrou-code").value.trim();
  if (!code) return;
  const connue = localStorage.getItem("code-empreinte");
  if (navigator.onLine) {
    try {
      const r = await fetch("/api/code", { method: "POST", headers: { "x-code": code } });
      if (!r.ok) { $("verrou-info").textContent = "Code incorrect"; $("verrou-code").value = ""; return; }
      localStorage.setItem("code-empreinte", await empreinte(code));
    } catch {
      if (!connue) { $("verrou-info").textContent = "Le serveur ne répond pas, réessaie."; return; }
      if ((await empreinte(code)) !== connue) { $("verrou-info").textContent = "Code incorrect"; $("verrou-code").value = ""; return; }
    }
  } else {
    // Hors réseau : on compare avec l'empreinte du dernier code validé
    if (!connue) { $("verrou-info").textContent = "Pas de réseau : il en faut une première fois pour vérifier le code."; return; }
    if ((await empreinte(code)) !== connue) { $("verrou-info").textContent = "Code incorrect"; $("verrou-code").value = ""; return; }
  }
  ouvrirAvecCode(code);
});

function ouvrirAvecCode(code) {
  clearTimeout(attenteCode);
  codeSession = code;
  session.prolonger();
  $("verrou").hidden = true;
  if (typeof appliquerTheme === "function") appliquerTheme();
  $("verrou-code").blur();
  miseAJour();
}

// Pas de bouton à toucher : l'appli s'ouvre dès que le bon code est tapé.
// Code déjà validé sur ce téléphone : comparaison immédiate avec son empreinte.
// Sinon (première fois) : vérification auprès du serveur après une courte pause.
let attenteCode = null;
$("verrou-code").addEventListener("input", async () => {
  clearTimeout(attenteCode);
  $("verrou-info").textContent = "";
  const code = $("verrou-code").value.trim();
  if (code.length < 4) return;
  const connue = localStorage.getItem("code-empreinte");
  if (connue && (await empreinte(code)) === connue) {
    if ($("verrou-code").value.trim() === code) ouvrirAvecCode(code);
    return;
  }
  $("form-verrou").requestSubmit();
});

// Retour sur l'appli : on vérifie que la session n'a pas expiré
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && codeSession && !session.lire()) verrouiller();
});
setInterval(() => { if (codeSession && !session.lire()) verrouiller(); }, 30000);

// Appel au serveur avec le code. Erreur sans "serveur" = pas de réseau.
async function api(chemin, corps) {
  const rep = await fetch(chemin, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-code": codeAcces() },
    body: JSON.stringify(corps),
  });
  const data = await rep.json().catch(() => ({}));
  if (rep.status === 401) verrouiller("Le code a changé, entre le nouveau.", true);
  if (!rep.ok) {
    const err = new Error(data.erreur || "Erreur " + rep.status);
    err.serveur = true;
    err.statut = rep.status;
    throw err;
  }
  return data;
}

// ---------- Navigation ----------
function afficher(idEcran) {
  document.querySelectorAll(".ecran").forEach((e) => e.classList.toggle("actif", e.id === idEcran));
  document.body.classList.toggle("sur-accueil", idEcran === "ecran-accueil");
  if (idEcran === "ecran-accueil" && typeof rendreAccueil === "function") rendreAccueil();
  if (typeof marquerMenu === "function") marquerMenu(idEcran);
  if (idEcran === "ecran-relances") rendreRelances();
  if (idEcran === "ecran-historique") rendreFiches();
  if (idEcran === "ecran-bilan") { rendreBilan(); rendreStats(); }
  window.scrollTo(0, 0);
}
// Navigation : voir menu.js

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
  localStorage.setItem("brouillon-dicte", "1");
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
let enregistreur = null, morceaux = [], minuteur = null, debut = 0, coupure = false;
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
  // iPhone : si on passe sur une autre appli, le micro est coupé. On garde ce qui a été enregistré.
  flux.getAudioTracks().forEach((t) => (t.onended = () => { if (ecoute) { arreterEnregistrement(); coupure = true; } }));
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
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !ecoute || mode !== "enregistrement" || !enregistreur) return;
  const piste = enregistreur.stream?.getAudioTracks()[0];
  if (enregistreur.state !== "recording" || !piste || piste.readyState === "ended" || piste.muted) { coupure = true; arreterEnregistrement(); }
});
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
    let data;
    try {
      if (!navigator.onLine) throw new Error("hors réseau");
      data = await api("/api/transcribe", { audio, type: blob.type });
    } catch (err) {
      if (err.serveur) throw err;
      // Pas de réseau : l'enregistrement est gardé et sera transcrit plus tard
      if (!garderAudio({ audio, type: blob.type })) throw new Error("mémoire pleine");
      $("micro-info").textContent = "Pas de réseau : ton enregistrement est gardé. Appuie sur « Remplir la fiche », il sera traité dès que le réseau revient.";
      return;
    }
    const avant = $("texte").value.trim();
    $("texte").value = (avant ? avant + " " : "") + data.texte;
    localStorage.setItem("brouillon-dicte", "1");
    localStorage.setItem("brouillon", $("texte").value);
    $("micro-info").textContent = coupure ? "L'enregistrement s'est arrêté quand tu as quitté l'appli (limite de l'iPhone). Le début est transcrit. Pour lire tes notes, utilise plutôt « Coller mes notes »." : "";
    coupure = false;
  } catch (err) {
    $("micro-info").textContent = "Échec de la transcription : " + err.message + ". Tu peux dicter avec le micro du clavier.";
  } finally {
    $("btn-micro").disabled = false;
    etatMicro(false, "Appuie pour dicter");
  }
}

// ---------- Notes déjà prises : coller le texte ----------
// Sur iPhone, une appli web ne peut pas enregistrer quand on passe sur une autre appli.
// Solution : copier ses notes et les coller ici (gratuit, instantané).
function ajouterTexte(t) {
  const avant = $("texte").value.trim();
  $("texte").value = (avant ? avant + "\n" : "") + t.trim();
  localStorage.setItem("brouillon", $("texte").value);
}
$("btn-coller").addEventListener("click", async () => {
  try {
    const t = await navigator.clipboard.readText();
    if (!t.trim()) return toast("Rien à coller : copie d'abord tes notes");
    ajouterTexte(t);
    toast("Notes collées");
  } catch {
    // Collage refusé : on place le curseur pour un collage manuel
    $("texte").focus();
    toast("Appuie longuement dans la zone de texte, puis Coller");
  }
});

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

// ---------- Bouton en cours (rond qui tourne + bloqué contre le double clic) ----------
function boutonEnCours(btn, texte) {
  const avant = btn.innerHTML;
  btn.disabled = true;
  btn.classList.add("en-cours");
  btn.innerHTML = `<span class="charge"></span>${texte}`;
  return () => { btn.disabled = false; btn.classList.remove("en-cours"); btn.innerHTML = avant; };
}

// ---------- Téléphone : chiffres seulement, groupés par 2 (06 12 34 56 78) ----------
function formaterTel(v) {
  const plus = v.trim().startsWith("+");
  const chiffres = v.replace(/\D/g, "").slice(0, plus ? 13 : 10);
  if (plus) return "+" + chiffres;
  return chiffres.replace(/(\d{2})(?=\d)/g, "$1 ");
}
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.matches?.('input[type="tel"]')) t.value = formaterTel(t.value);
}, true);

// ---------- Analyse par l'IA ----------
let ficheEnCours = null;

$("btn-analyser").addEventListener("click", async () => {
  // Mode « Mettre à jour » : on modifie un prospect existant (voir maj.js)
  if (typeof modeMaj === "function" && modeMaj()) return lancerMaj();
  if (ecoute) { stopperEcoute(); return toast("Attends la fin de la transcription"); }
  let texte = $("texte").value.trim();
  const audios = audiosGardes();
  if (!texte && !photoData && !audios.length) { toast("Dicte ou tape ton débrief d'abord"); return; }

  const finChargement = boutonEnCours($("btn-analyser"), "La fiche se remplit...");
  // Position prise tout de suite (on est devant la porte) : sert à trouver l'adresse
  const posDebrief = typeof positionActuelle === "function" ? positionActuelle() : Promise.resolve(null);
  $("etat-analyse").textContent = "";
  try {
    if (!navigator.onLine) throw new Error("hors réseau");
    // Enregistrements gardés hors réseau : on les transcrit maintenant
    for (const a of audios) {
      const d = await api("/api/transcribe", a);
      texte = (texte ? texte + " " : "") + d.texte;
      $("texte").value = texte;
      localStorage.setItem("brouillon", texte);
      audiosGardes(audiosGardes().slice(1));
    }
    // Contexte : tes notes mot pour mot si tapées ou collées, synthèse complète par l'IA si dictées
    const dicte = audios.length > 0 || localStorage.getItem("brouillon-dicte") === "1";
    // Notes sur plusieurs prospects : découpées en parallèle, une fiche par prospect (voir lot.js)
    const decoupe = !photoData && texte.length > 150 && typeof decouperTexte === "function" ? decouperTexte(texte) : Promise.resolve(null);
    const [data, lot] = await Promise.all([api("/api/extract", { texte, photo: photoData, aujourdhui: aujourdhui(), prenom: stock.reglage("prenom"), dicte }), decoupe]);
    if (lot && lot.length > 1) {
      viderDebrief();
      lancerLot(lot, dicte);
      return;
    }
    $("badge-demo").hidden = !data.demo;
    ficheEnCours = { ...data.fiche, contexte: data.fiche.contexte || texte, marque: marqueActive(), debrief: texte, photo: photoData ? await reduireImageDepuisData(photoData, 320) : null, id_brouillon: nouvelId(), brouillon_le: new Date().toISOString() };
    idEdition = null;
    modeFiche(false);
    $("etat-analyse").textContent = "";
    // Enregistrée tout de suite en brouillon : rien n'est perdu si l'appli se ferme
    sauverBrouillon();
    viderDebrief();
    // Adresse automatique (position, sinon nom du commerce), sans faire attendre
    const fiche = ficheEnCours;
    posDebrief.then((pos) => localiser(fiche, pos)).then(() => {
      if (fiche !== ficheEnCours) return;
      sauverBrouillon();
      const champ = document.querySelector('#form-fiche [name="adresse"]');
      if (champ && !champ.value && fiche.adresse) champ.value = fiche.adresse;
    });
    lancerQuestions(ficheEnCours);
  } catch (err) {
    if (err.serveur) {
      $("etat-analyse").textContent = "Échec : " + err.message;
    } else {
      // Pas de réseau : le débrief part en file d'attente
      $("etat-analyse").textContent = "";
      const ok = mettreEnAttente({ id: nouvelId(), marque: marqueActive(), cree_le: new Date().toISOString(), aujourdhui: aujourdhui(), texte, photo: photoData, audios: audiosGardes(), dicte: localStorage.getItem("brouillon-dicte") === "1" });
      if (ok) {
        audiosGardes([]);
        viderDebrief();
        toast("Pas de réseau : débrief gardé");
      } else {
        $("etat-analyse").textContent = "Mémoire du téléphone pleine : retire la photo ou réessaie avec du réseau.";
      }
    }
  } finally {
    finChargement();
  }
});

const nouvelId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

function viderDebrief() {
  $("texte").value = "";
  localStorage.removeItem("brouillon");
  localStorage.removeItem("brouillon-dicte");
  $("btn-suppr-photo").click();
  $("micro-info").textContent = "";
}

// ---------- Mode hors réseau ----------
// Les débriefs faits sans réseau sont gardés sur le téléphone, puis transcrits
// et analysés automatiquement dès que le réseau revient.
function audiosGardes(nouveaux) {
  if (nouveaux === undefined) return JSON.parse(localStorage.getItem("audios-attente") || "[]");
  localStorage.setItem("audios-attente", JSON.stringify(nouveaux));
}
function garderAudio(a) {
  try { audiosGardes([...audiosGardes(), a]); return true; } catch { return false; }
}
const fileAttente = {
  lire: () => JSON.parse(localStorage.getItem("file-attente") || "[]"),
  ecrire: (f) => localStorage.setItem("file-attente", JSON.stringify(f)),
  maj: (id, champs) => fileAttente.ecrire(fileAttente.lire().map((x) => (x.id === id ? { ...x, ...champs } : x))),
};
function mettreEnAttente(item) {
  try { fileAttente.ecrire([...fileAttente.lire(), item]); majFile(); return true; } catch { return false; }
}

function majFile() {
  const items = fileAttente.lire();
  const erreurs = items.filter((x) => x.erreur);
  $("file-attente").hidden = !items.length;
  $("file-attente").innerHTML = items.length
    ? `<strong>${items.length} débrief${items.length > 1 ? "s" : ""} en attente.</strong> ${navigator.onLine ? "Traitement dès que possible." : "Les fiches seront remplies dès que le réseau revient."}`
      + (erreurs.length ? `<br>Dernière erreur : ${echapper(erreurs[erreurs.length - 1].erreur)}` : "")
      + (navigator.onLine ? `<br><button class="btn secondaire petit-btn" data-relancer-file="1">Réessayer maintenant</button>` : "")
    : "";
}

let traitementEnCours = false;
async function traiterFile() {
  if (traitementEnCours || !navigator.onLine || !codeAcces() || !fileAttente.lire().length) return;
  traitementEnCours = true;
  let faites = 0;
  try {
    for (const item of fileAttente.lire()) {
      try {
        let texte = item.texte || "";
        for (const a of item.audios || []) {
          const d = await api("/api/transcribe", a);
          texte = (texte ? texte + " " : "") + d.texte;
        }
        if (item.audios?.length) fileAttente.maj(item.id, { texte, audios: [] });
        const data = await api("/api/extract", { texte, photo: item.photo, aujourdhui: item.aujourdhui, prenom: stock.reglage("prenom"), dicte: !!item.dicte || !!(item.audios && item.audios.length) });
        const fiche = {
          ...data.fiche, contexte: data.fiche.contexte || texte, debrief: texte,
          photo: item.photo ? await reduireImageDepuisData(item.photo, 320) : null,
          id: item.id, marque: item.marque || "Go EASY", cree_le: item.cree_le, relance_faite: false, a_verifier: true, a_envoyer: true,
        };
        stock.sauver([fiche, ...stock.fiches()].sort((a, b) => b.cree_le.localeCompare(a.cree_le)));
        fileAttente.ecrire(fileAttente.lire().filter((x) => x.id !== item.id));
        faites++;
      } catch (err) {
        if (!err.serveur || err.statut === 401) break; // plus de réseau ou code à ressaisir
        fileAttente.maj(item.id, { erreur: err.message });
      }
    }
  } finally {
    traitementEnCours = false;
    majFile();
  }
  if (faites) {
    toast(faites > 1 ? `${faites} fiches remplies, à vérifier` : "1 fiche remplie, à vérifier");
    majPastille();
    rafraichirEcran();
    synchroniser();
  }
}

function rafraichirEcran() {
  const id = document.querySelector(".ecran.actif")?.id;
  if (id === "ecran-relances") rendreRelances();
  if (id === "ecran-historique") rendreFiches();
  if (id === "ecran-bilan") rendreStats();
}

// Miniature pour l'historique (évite de remplir la mémoire du téléphone)
function reduireImageDepuisData(dataUrl, max) {
  return fetch(dataUrl).then((r) => r.blob()).then((b) => reduireImage(b, max));
}

// Brouillon du débrief gardé si l'appli se ferme
$("texte").addEventListener("input", () => localStorage.setItem("brouillon", $("texte").value));
$("texte").value = localStorage.getItem("brouillon") || "";
// iPhone : au retour sur l'appli, la zone de texte reprend exactement le brouillon gardé (vide après une fiche)
window.addEventListener("pageshow", () => { $("texte").value = localStorage.getItem("brouillon") || ""; });

// ---------- Fiche à valider (7 blocs) ----------
// Marque (multi-cartes) : chaque fiche part dans la pipeline Notion de sa marque
const MARQUES = ["Go EASY", "Flashbacks"];
const marqueActive = () => (MARQUES.includes(stock.reglage("marque")) ? stock.reglage("marque") : MARQUES[0]);
function majMarque() {
  document.querySelectorAll("[data-marque]").forEach((b) => b.classList.toggle("actif", b.dataset.marque === marqueActive()));
  document.body.dataset.marque = marqueActive() === "Flashbacks" ? "fb" : "ge";
  if (typeof rendreAccueil === "function") rendreAccueil();
}
document.querySelectorAll("[data-marque]").forEach((b) => b.addEventListener("click", () => { stock.regler("marque", b.dataset.marque); majMarque(); }));
majMarque();

// Filtre Go EASY / Flashbacks sur les écrans Relances et Fiches
const marqueDe = (f) => (MARQUES.includes(f.marque) ? f.marque : MARQUES[0]);
const filtreMarque = () => (MARQUES.includes(stock.reglage("filtre")) ? stock.reglage("filtre") : marqueActive());
const duFiltre = (f) => marqueDe(f) === filtreMarque();
function majFiltre() {
  document.querySelectorAll("[data-filtre]").forEach((b) => b.classList.toggle("actif", b.dataset.filtre === filtreMarque()));
  document.querySelectorAll(".nom-filtre").forEach((e) => (e.textContent = filtreMarque()));
}
document.querySelectorAll("[data-filtre]").forEach((b) => b.addEventListener("click", () => {
  stock.regler("filtre", b.dataset.filtre);
  majFiltre();
  rendreRelances();
  rendreFiches();
  majBrouillons();
}));
majFiltre();

const TYPES_ENTREPRISE = ["inconnu", "Indépendant / auto-entrepreneur", "TPE (moins de 10 salariés)", "PME (10 à 249 salariés)", "ETI (250 à 4 999 salariés)", "Grand compte", "Franchise / réseau", "Association", "Collectivité / public"];

// ---------- Questions à choix sur les infos essentielles manquantes ----------
const plusJours = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE"); };
const QUESTIONS = [
  // generique : "secours" = choix génériques seulement si l'IA n'a rien proposé ; "plus" = on ajoute quelques choix universels
  { champ: "etablissement", titre: "Quel est le nom de l'établissement ?", saisie: "text" },
  { champ: "activite", titre: "Quelle est son activité ?", generique: "secours", choix: ["Restaurant", "Bar / Brasserie", "Salon (coiffure / beauté)", "Commerce / Magasin", "Artisan / BTP", "Santé / Bien-être", "Hôtel / Hébergement", "Agence immobilière"] },
  { champ: "decideur", titre: "Comment s'appelle ton contact ?", saisie: "text", contact: true },
  { champ: "role", titre: "Quelle est sa fonction ?", generique: "plus", universels: ["Gérant(e)", "Propriétaire"], choix: ["Gérant(e)", "Propriétaire", "Directeur / Directrice", "Responsable", "Associé(e)", "Salarié(e)"], contact: true },
  { champ: "telephone", titre: "Son numéro de téléphone ?", saisie: "tel", contact: true },
  { champ: "email", titre: "Son adresse email ?", saisie: "email", contact: true },
  { champ: "besoin", titre: "Quels problèmes a-t-il exprimés ?", multiple: true, choix: { "Go EASY": ["Peu visible sur Google", "Pas de site ou site vieillot", "Pas assez d'avis clients", "Pas de photos ou vidéos de qualité", "Pas le temps de gérer sa com"], "Flashbacks": ["Fidéliser ses clients", "Trouver un cadeau original", "Se démarquer de la concurrence", "Créer un souvenir marquant"] }, contact: true },
  { champ: "prochaine_etape", titre: "Quelle est la suite ?", choix: ["Rappeler", "Repasser sur place", "Caler un rendez-vous", "Envoyer un devis", "Envoyer une présentation par email", "Faire un audit gratuit"] },
  { champ: "date_relance", titre: "Quand le relancer ?", saisie: "date", choix: [["Demain", 1], ["Dans 3 jours", 3], ["Dans 1 semaine", 7], ["Dans 2 semaines", 14], ["Dans 1 mois", 30]] },
];
// Rendez-vous obtenu : date et heure du RDV à la place de la relance.
// Un RDV à venir n'est pas une relance : il a sa propre liste « Rendez-vous à venir ».
const QUESTIONS_RDV = [
  { champ: "date_rdv", titre: "C'est quand, le rendez-vous ?", saisie: "date", choix: [["Demain", 1], ["Après-demain", 2], ["Dans 3 jours", 3], ["Dans 1 semaine", 7], ["Dans 2 semaines", 14]] },
  { champ: "heure_rdv", titre: "À quelle heure ?", saisie: "time", choix: ["09:00", "10:00", "11:00", "14:00", "15:00", "17:00"] },
];
const estRdv = (f) => f.resultat === "RDV obtenu";
const heureFr = (h) => (h ? h.replace(":", " h ").replace(/ 00$/, "") : "");

// RDV avec une date : plus de date de relance, prochaine étape = le RDV, message de confirmation prêt
const rdvOuvert = (f) => estRdv(f) && !!f.date_rdv && !f.rdv_fait;
const quandRdv = (f) => `${dateFr(f.date_rdv)}${f.heure_rdv ? " à " + heureFr(f.heure_rdv) : ""}`;
function appliquerRdv(f) {
  if (!rdvOuvert(f)) return f;
  f.date_relance = "";
  f.relance_faite = false;
  f.prochaine_etape = `RDV le ${quandRdv(f)}`;
  delete f.rappel_rdv;
  const moi = stock.reglage("prenom") || "";
  const qui = f.decideur ? " " + f.decideur : "";
  const message = f.telephone || !f.email
    ? `Bonjour${qui}, c'est ${moi || "moi"}${f.marque ? " de " + f.marque : ""}. Je vous confirme notre rendez-vous du ${quandRdv(f)}. À très vite !`
    : `Bonjour${qui},\n\nSuite à mon passage, je vous confirme notre rendez-vous du ${quandRdv(f)}.\nN'hésitez pas à me contacter si besoin.\n\nBien cordialement,\n${moi}${f.marque ? "\n" + f.marque : ""}`;
  // On ne remplace le message que s'il n'a pas été écrit ou modifié à la main
  if (!f.brouillon_relance || !f.confirmation_auto || f.brouillon_relance === f.confirmation_auto) {
    f.brouillon_relance = message;
    f.confirmation_auto = message;
  }
  return f;
}

let questionsRestantes = [], questionIndex = 0, questionsTotal = 0;

function lancerQuestions(f) {
  suiteRelance = null;
  const liste = estRdv(f) ? [...QUESTIONS.filter((q) => !["prochaine_etape", "date_relance"].includes(q.champ)), ...QUESTIONS_RDV] : QUESTIONS;
  questionsRestantes = liste.filter((q) => (q.toujours || !String(f[q.champ] || "").trim()) && !(q.contact && f.resultat === "Absent"));
  questionsTotal = questionsRestantes.length;
  questionIndex = 0;
  if (!questionsTotal) return finirQuestions();
  afficher("ecran-questions");
  poserQuestion();
}

function poserQuestion() {
  const q = questionsRestantes[questionIndex];
  if (!q) return finirQuestions();
  $("q-progression").textContent = `Question ${questionIndex + 1} sur ${questionsTotal} · ${suiteRelance ? "après ta relance" : "infos essentielles"}`;
  $("q-tout-passer").textContent = suiteRelance ? "Terminer" : "Aller directement à la fiche";
  $("q-titre").textContent = q.titre;
  const ia = (ficheEnCours.suggestions && ficheEnCours.suggestions[q.champ]) || [];
  let options = Array.isArray(q.choix) ? q.choix : q.choix ? q.choix[ficheEnCours.marque] || q.choix["Go EASY"] : [];
  // Suggestions de l'IA propres au prospect d'abord ; les choix génériques seulement si besoin
  if (ia.length >= 2 && q.generique === "secours") options = [];
  if (ia.length >= 2 && q.generique === "plus") options = q.universels;
  if (q.saisie !== "date") options = [...new Set([...ia, ...options])].slice(0, 6).map((o) => [q.saisie === "time" ? heureFr(o) : o, o]);
  else options = options.map(([lib, n]) => [`${lib} (${dateFr(plusJours(n))})`, plusJours(n)]);
  if (q.multiple) $("q-progression").textContent += " · plusieurs choix possibles";
  $("q-choix").innerHTML = options.map(([lib, val], i) =>
    `<button type="button" data-reponse="${echapper(val)}"><span class="lettre">${String.fromCharCode(65 + i)}</span>${echapper(lib)}</button>`).join("");
  $("q-saisie").type = q.saisie || "text";
  $("q-saisie").inputMode = q.saisie === "tel" ? "tel" : "";
  $("q-saisie").value = "";
  $("q-saisie").placeholder = q.saisie === "date" ? "" : q.saisie === "tel" ? "06 12 34 56 78" : options.length ? "Autre réponse" : "Tape ou dicte avec le micro du clavier";
  if (!options.length) setTimeout(() => $("q-saisie").focus(), 100);
}

function repondre(valeur, tape = false) {
  const q = questionsRestantes[questionIndex];
  if (q && valeur) ficheEnCours[q.champ] = valeur;
  if (q && valeur && tape) noterTape(q.champ);
  if (q?.champ === "suite_action") brancherSuite(valeur);
  appliquerRdv(ficheEnCours);
  sauverBrouillon();
  questionIndex++;
  poserQuestion();
}
function finirQuestions() {
  if (suiteRelance) return terminerSuite();
  rendreFormulaire(ficheEnCours);
  afficher("ecran-fiche");
}
$("q-choix").addEventListener("click", (e) => {
  const b = e.target.closest("[data-reponse]");
  if (!b) return;
  // Choix multiples : on coche, puis Envoyer
  if (questionsRestantes[questionIndex]?.multiple) return b.classList.toggle("choisi");
  repondre(b.dataset.reponse);
});
$("q-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const tape = $("q-saisie").value.trim();
  if (questionsRestantes[questionIndex]?.multiple) {
    const coches = [...document.querySelectorAll("#q-choix .choisi")].map((b) => b.dataset.reponse);
    return repondre([...coches, tape].filter(Boolean).join(" ; "), !!tape && !coches.length);
  }
  repondre(tape, true);
});
$("q-passer").addEventListener("click", () => repondre(""));
$("q-tout-passer").addEventListener("click", finirQuestions);

// ---------- Bouton « Fait » sur une relance : et maintenant ? ----------
// Avant de passer la relance en effectuée : la suite (RDV, nouvelle relance, perdu...) et sa date.
const SUITES = ["Rendez-vous obtenu", "Nouvelle relance", "Devis ou présentation envoyé", "Perdu, pas intéressé", "Rien de plus"];
// Après un rendez-vous
const SUITES_RDV = ["Signé", "Devis ou présentation envoyé", "Nouvelle relance", "RDV reporté", "Perdu, pas intéressé"];
let suiteRelance = null;

function lancerSuite(f) {
  if (!f) return;
  suiteRelance = { id: f.id, choix: "" };
  idEdition = null;
  const rdv = rdvOuvert(f);
  suiteRelance.rdv = rdv;
  ficheEnCours = { ...f, suite_action: "", ...(rdv ? {} : { date_rdv: "", heure_rdv: "" }) };
  questionsRestantes = [rdv
    ? { champ: "suite_action", titre: "Rendez-vous fait ! Et maintenant ?", choix: SUITES_RDV, toujours: true }
    : { champ: "suite_action", titre: "Relance faite ! Et maintenant ?", choix: SUITES, toujours: true }];
  questionsTotal = 1;
  questionIndex = 0;
  afficher("ecran-questions");
  poserQuestion();
}

function brancherSuite(choix) {
  suiteRelance.choix = choix;
  const qDate = QUESTIONS.find((q) => q.champ === "date_relance");
  const suivantes = {
    "Rendez-vous obtenu": QUESTIONS_RDV,
    "RDV reporté": QUESTIONS_RDV.map((q) => ({ ...q, toujours: true, titre: q.champ === "date_rdv" ? "Reporté à quand ?" : q.titre })),
    "Nouvelle relance": [{ ...QUESTIONS.find((q) => q.champ === "prochaine_etape"), toujours: true }, { ...qDate, toujours: true }],
    "Devis ou présentation envoyé": [{ ...qDate, titre: "Quand relancer pour le devis ?", toujours: true }],
  }[choix] || [];
  if (choix === "Rendez-vous obtenu") ficheEnCours.resultat = "RDV obtenu";
  if (choix === "Rendez-vous obtenu" || choix === "RDV reporté") { ficheEnCours.date_rdv = ""; ficheEnCours.heure_rdv = ""; }
  if (choix === "Nouvelle relance" || choix === "Devis ou présentation envoyé") ficheEnCours.date_relance = "";
  questionsRestantes.push(...suivantes);
  questionsTotal = questionsRestantes.length;
}

function terminerSuite() {
  const f = ficheEnCours;
  const choix = suiteRelance.choix;
  const maintenant = new Date().toISOString();
  const etaitRdv = suiteRelance.rdv;
  const maj = { ...f, modifie_le: maintenant, a_envoyer: true };
  if (etaitRdv) maj.rdv_fait_le = maintenant; else maj.relance_faite_le = maintenant;
  delete maj.suite_action;
  // Le RDV a eu lieu : il sort des rendez-vous à venir (sauf s'il est reporté)
  if (etaitRdv && choix !== "RDV reporté") maj.rdv_fait = true;
  if (choix === "Rendez-vous obtenu" || choix === "RDV reporté") {
    maj.resultat = "RDV obtenu";
    maj.interet = "chaud";
    maj.rdv_fait = false;
    appliquerRdv(maj);
    maj.relance_faite = true;
  } else if (choix === "Signé") {
    maj.resultat = "Signé";
    maj.interet = "chaud";
    maj.prochaine_etape = "Client signé";
    maj.date_relance = "";
    maj.relance_faite = true;
  } else if (choix === "Nouvelle relance") {
    maj.resultat = "À rappeler";
    maj.relance_faite = !maj.date_relance;
  } else if (choix === "Devis ou présentation envoyé") {
    maj.resultat = "À rappeler";
    maj.prochaine_etape = "Relancer pour le devis / la présentation envoyé(e)";
    maj.relance_faite = !maj.date_relance;
  } else if (choix === "Perdu, pas intéressé") {
    maj.resultat = "Pas intéressé";
    maj.interet = "froid";
    maj.prochaine_etape = "Perdu";
    maj.date_relance = "";
    maj.relance_faite = true;
  } else {
    maj.relance_faite = true;
  }
  maj.suivi = [...(f.suivi || []), { le: maintenant, action: (etaitRdv ? "Après le RDV : " : "") + (choix || "Relance faite") }];
  stock.sauver(stock.fiches().map((x) => (x.id === suiteRelance.id ? maj : x)));
  suiteRelance = null;
  ficheEnCours = null;
  toast(choix === "Perdu, pas intéressé" ? "Passé en perdu"
    : choix === "Signé" ? "Bravo, client signé !"
    : rdvOuvert(maj) ? "Rendez-vous le " + quandRdv(maj)
    : maj.date_relance && !maj.relance_faite ? "Prochaine relance le " + dateFr(maj.date_relance)
    : etaitRdv ? "Rendez-vous fait" : "Relance faite");
  rendreRelances();
  majPastille();
  synchroniser();
  afficher("ecran-relances");
}

const RESULTATS = ["RDV obtenu", "À rappeler", "Pas intéressé", "Absent", "Signé", "Non précisé"];
// Code couleur : vert = RDV / signé, orange = à relancer, gris = absent, rouge = pas intéressé
const CLASSE_STATUT = { "RDV obtenu": "st-rdv", "Signé": "st-rdv", "À rappeler": "st-relance", "Absent": "st-absent", "Pas intéressé": "st-non" };
const tagStatut = (r) => (r ? `<span class="tag ${CLASSE_STATUT[r] || ""}">${echapper(r)}</span>` : "");
const BLOCS = [
  { titre: "Résultat de la visite", ouvert: true, champs: [["marque", "Marque (pipeline Notion)", MARQUES], ["resultat", "Résultat", RESULTATS]] },
  { titre: "Contexte (tes notes)", ouvert: true, champs: [["contexte", "Tout ce que tu as noté, sans retouche", "zone"]] },
  { titre: "Établissement", champs: [["etablissement", "Nom"], ["activite", "Activité"], ["adresse", "Adresse"], ["taille", "Type d'entreprise", TYPES_ENTREPRISE], ["meilleur_moment", "Meilleur jour pour repasser", "date"]] },
  { titre: "Contact", ouvert: true, champs: [["decideur", "Nom"], ["role", "Fonction"], ["est_decideur", "Est-ce le décideur ?", ["oui", "non", "inconnu"]], ["autre_decideur", "Sinon, qui décide ?"], ["telephone", "Téléphone", "tel"], ["email", "Email", "email"]] },
  { titre: "Situation actuelle", champs: [["fournisseur_actuel", "Solution ou fournisseur actuel"], ["fin_contrat", "Fin de contrat"], ["satisfaction", "Satisfaction", "zone"]] },
  { titre: "Besoin et qualification", champs: [["besoin", "Problème exprimé", "zone"], ["gain_attendu", "Ce qu'il y gagnerait", "zone"], ["urgence", "Urgence", ["haute", "moyenne", "faible", "inconnue"]], ["budget", "Budget évoqué"], ["delai_decision", "Délai de décision"]] },
  { titre: "Échange", champs: [["offre", "Offre présentée"], ["objection", "Objections", "zone"], ["reponse_objection", "Ta réponse", "zone"], ["signaux_achat", "Signaux d'achat", "zone"]] },
  { titre: "Suite", ouvert: true, champs: [["interet", "Intérêt", ["chaud", "tiède", "froid", "inconnu"]], ["prochaine_etape", "Prochaine étape"], ["brouillon_relance", "Message (relance ou confirmation du RDV)", "zone"], ["resume", "Résumé", "zone"]] },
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
  ["date_relance", "date de relance ou du RDV", (v, f) => v || f.date_rdv || f.resultat === "Signé"],
];
function infosManquantes(f) {
  if (f.resultat === "Absent") return [];
  return CLES.filter(([cle, , ok]) => !(ok ? ok(f[cle], f) : String(f[cle] || "").trim())).map(([, lib]) => lib);
}

function rendreChamp([cle, libelle, type], f) {
  const v = echapper(f[cle]);
  let champ;
  if (Array.isArray(type)) champ = `<select name="${cle}">${type.map((o) => `<option ${o === f[cle] ? "selected" : ""}>${o}</option>`).join("")}</select>`;
  else if (type === "zone") champ = `<textarea name="${cle}" rows="${cle === "contexte" ? 7 : 3}">${v}</textarea>`;
  else champ = `<input name="${cle}" type="${type || "text"}"${type === "tel" ? ' inputmode="tel" placeholder="06 12 34 56 78"' : ""} value="${v}">`;
  return `<label>${libelle}${champ}</label>`;
}

function rendreFormulaire(f, toutOuvert = false) {
  const manque = infosManquantes(f);
  $("infos-manquantes").hidden = !manque.length;
  $("infos-manquantes").innerHTML = manque.length ? `<strong>À demander la prochaine fois :</strong> ${manque.join(", ")}` : "";
  // Tout en haut : date de relance, ou date et heure du RDV si RDV obtenu (rattachées au formulaire par l'attribut form)
  const dansForm = (html) => html.replace("<input ", '<input form="form-fiche" ');
  $("relance-haut").innerHTML = `<div data-pour="relance">${dansForm(rendreChamp(["date_relance", "Date de relance", "date"], f))}</div>
    <div data-pour="rdv" class="rdv-haut">${dansForm(rendreChamp(["date_rdv", "Date du RDV", "date"], f))}${dansForm(rendreChamp(["heure_rdv", "Heure", "time"], f))}</div>`;
  $("form-fiche").innerHTML = BLOCS.map((b, i) => `<details class="bloc" ${b.ouvert || toutOuvert ? "open" : ""}>
      <summary><span class="num">${i + 1}</span>${b.titre}</summary>
      <div class="contenu">${b.champs.map((c) => rendreChamp(c, f)).join("")}</div>
    </details>`).join("");
  basculerHaut(f.resultat);
  majQui();
}
// Nom du prospect toujours visible en haut de la fiche : on sait ce qu'on valide
function majQui() {
  const val = (n) => document.querySelector(`#form-fiche [name="${n}"]`)?.value?.trim() || "";
  const nom = val("etablissement");
  $("fiche-qui").innerHTML = `<b>${echapper(nom || "Prospect sans nom")}</b>${[val("marque"), val("decideur"), val("resultat")].filter(Boolean).map((x) => " · " + echapper(x)).join("")}`;
}
$("form-fiche").addEventListener("input", (e) => { if (["etablissement", "decideur"].includes(e.target.name)) majQui(); });
$("form-fiche").addEventListener("change", (e) => { if (["marque", "resultat"].includes(e.target.name)) majQui(); });
function basculerHaut(resultat) {
  const rdv = resultat === "RDV obtenu";
  document.querySelector('#relance-haut [data-pour="relance"]').hidden = rdv;
  document.querySelector('#relance-haut [data-pour="rdv"]').hidden = !rdv;
}
$("form-fiche").addEventListener("change", (e) => { if (e.target.name === "resultat") basculerHaut(e.target.value); });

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
  if (!idEdition && ficheEnCours?.id_brouillon) { sauverBrouillon(); toast("Gardée dans les brouillons"); }
  const retour = idEdition ? ecranRetour : "ecran-debrief";
  idEdition = null;
  modeFiche(false);
  afficher(retour);
});

let envoiEnCours = false;
$("btn-valider").addEventListener("click", async () => {
  if (envoiEnCours) return;
  envoiEnCours = true;
  const finEnvoi = boutonEnCours($("btn-valider"), "Envoi en cours...");
  try { await Promise.all([validerFiche(), new Promise((r) => setTimeout(r, 600))]); } finally { envoiEnCours = false; finEnvoi(); }
});
// ---------- Doublons : un seul prospect par fiche (par marque) ----------
const normNom = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const normTel = (v) => String(v || "").replace(/\D/g, "").replace(/^33/, "0");
function memeProspect(a, b) {
  if (marqueDe(a) !== marqueDe(b)) return false;
  const na = normNom(a.etablissement), nb = normNom(b.etablissement);
  const ta = normTel(a.telephone), tb = normTel(b.telephone);
  return (na.length >= 2 && na === nb) || (ta.length >= 9 && ta === tb);
}
const trouverDoublon = (f, sauf) => stock.fiches().find((x) => x.id !== sauf && memeProspect(x, f));

async function validerFiche() {
  const lotFiche = ficheEnCours?.lot;
  const donnees = await corrigerTapes(Object.fromEntries(new FormData($("form-fiche")).entries()));
  if (ficheEnCours) delete ficheEnCours.champs_tapes;
  if (idEdition) {
    const fiches = stock.fiches().map((f) => {
      if (f.id !== idEdition) return f;
      const maj = { ...f, ...donnees, modifie_le: new Date().toISOString(), a_verifier: false, a_envoyer: true };
      // Adresse changée à la main : les coordonnées seront recalculées
      if (donnees.adresse !== undefined && donnees.adresse !== f.adresse) { delete maj.lat; delete maj.lon; delete maj.adresse_auto; }
      // Nouvelle date de relance : la relance redevient à faire
      if (donnees.date_relance !== f.date_relance) maj.relance_faite = false;
      // Nouvelle date de RDV : le RDV redevient à venir
      if (donnees.date_rdv && (donnees.date_rdv !== f.date_rdv || donnees.heure_rdv !== f.heure_rdv)) maj.rdv_fait = false;
      return appliquerRdv(maj);
    });
    stock.sauver(fiches);
    const retour = ecranRetour;
    idEdition = null;
    modeFiche(false);
    toast("Modifications enregistrées");
    majPastille();
    synchroniser();
    return afficher(retour);
  }
  // Prospect déjà dans l'historique : on met à jour sa fiche au lieu d'en créer une 2e
  const doublon = trouverDoublon({ ...ficheEnCours, ...donnees });
  if (doublon) {
    const le = new Date(doublon.cree_le).toLocaleDateString("fr-FR");
    if (!confirm(`Doublon : « ${doublon.etablissement || "ce prospect"} » a déjà une fiche (${le}).\n\nOK : ajouter ces infos à la fiche existante.\nAnnuler : revenir à la fiche.`)) return;
    const nouveau = Object.fromEntries(Object.entries(donnees).map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v));
    if (normNom(nouveau.etablissement) === normNom(doublon.etablissement)) delete nouveau.etablissement;
    const fusion = {
      ...doublon,
      ...nouveau,
      derniere_visite: new Date().toISOString(),
      debrief: [doublon.debrief, ficheEnCours.debrief].filter(Boolean).join("\n\n---\n\n"),
      // Contexte : on ajoute la nouvelle visite sous l'ancienne, rien n'est effacé
      contexte: [doublon.contexte || doublon.debrief, nouveau.contexte ? `Visite du ${new Date().toLocaleDateString("fr-FR")} :\n${nouveau.contexte}` : ""].filter(Boolean).join("\n\n---\n\n"),
      photo: ficheEnCours.photo || doublon.photo,
      modifie_le: new Date().toISOString(),
      a_verifier: false,
      a_envoyer: true,
    };
    if (nouveau.date_relance && nouveau.date_relance !== doublon.date_relance) fusion.relance_faite = false;
    if (nouveau.date_rdv) fusion.rdv_fait = false;
    appliquerRdv(fusion);
    stock.sauver(stock.fiches().map((x) => (x.id === doublon.id ? fusion : x)));
    supprimerBrouillon(ficheEnCours.id_brouillon);
    viderDebrief();
    const envoye = await synchroniser();
    toast(envoye ? "Fiche existante mise à jour et sauvegardée" : "Fiche existante mise à jour");
    majPastille();
    return afficher(typeof ecranApresLot === "function" ? ecranApresLot(lotFiche) : "ecran-relances");
  }
  supprimerBrouillon(ficheEnCours.id_brouillon);
  delete ficheEnCours.suggestions;
  delete ficheEnCours.id_brouillon;
  delete ficheEnCours.brouillon_le;
  delete ficheEnCours.lot;
  const fiche = {
    ...ficheEnCours,
    ...donnees,
    id: nouvelId(),
    cree_le: new Date().toISOString(),
    relance_faite: false,
    a_envoyer: true,
  };
  appliquerRdv(fiche);
  const fiches = stock.fiches();
  fiches.unshift(fiche);
  stock.sauver(fiches);

  viderDebrief();
  const envoye = await synchroniser();
  toast(`${fiche.etablissement || "Fiche"} enregistrée${envoye ? " et sauvegardée" : ""}`);
  majPastille();
  afficher(typeof ecranApresLot === "function" ? ecranApresLot(lotFiche) : "ecran-relances");
}

// ---------- Brouillons : fiches pas encore validées ----------
const brouillons = {
  lire: () => JSON.parse(localStorage.getItem("brouillons") || "[]"),
  ecrire: (b) => localStorage.setItem("brouillons", JSON.stringify(b)),
};
function sauverBrouillon() {
  if (!ficheEnCours?.id_brouillon || idEdition) return;
  ficheEnCours.brouillon_le = new Date().toISOString();
  try {
    brouillons.ecrire([ficheEnCours, ...brouillons.lire().filter((b) => b.id_brouillon !== ficheEnCours.id_brouillon)]);
  } catch {
    // mémoire pleine : on retente sans la photo
    brouillons.ecrire([{ ...ficheEnCours, photo: null }, ...brouillons.lire().filter((b) => b.id_brouillon !== ficheEnCours.id_brouillon)]);
  }
  majBrouillons();
}
function supprimerBrouillon(id) {
  brouillons.ecrire(brouillons.lire().filter((b) => b.id_brouillon !== id));
  majBrouillons();
}
function reprendreBrouillon(id) {
  const b = brouillons.lire().find((x) => x.id_brouillon === id);
  if (!b) return;
  ficheEnCours = b;
  idEdition = null;
  modeFiche(false);
  lancerQuestions(ficheEnCours);
}
function majBrouillons() {
  if (typeof rendreLot === "function" && $("ecran-lot")?.classList.contains("actif")) rendreLot();
  const tous = brouillons.lire();
  const n = tous.length;
  const liste = tous.filter(duFiltre);
  $("bandeau-brouillons").hidden = !n;
  $("bandeau-brouillons").innerHTML = n
    ? `<strong>${n} brouillon${n > 1 ? "s" : ""} à terminer.</strong> ${n === 1 ? echapper(tous[0].etablissement || "Sans nom") : "Retrouve-les dans Fiches."}<br><button class="btn secondaire petit-btn" data-reprendre="${tous[0].id_brouillon}">Reprendre ${n > 1 ? "le dernier" : ""}</button>`
    : "";
  $("zone-brouillons").innerHTML = liste.length
    ? `<h2>Brouillons <span class="or">${liste.length}</span></h2>` + liste.map((b) => `<div class="carte brouillon">
        <h3>${echapper(b.etablissement || "Sans nom")}</h3>
        <span class="tag tag-verifier">Brouillon</span>${b.marque ? `<span class="tag">${echapper(b.marque)}</span>` : ""}
        <div class="meta">${new Date(b.brouillon_le).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · ${echapper(b.resume)}</div>
        <div class="actions" style="margin-top:8px"><button data-reprendre="${b.id_brouillon}">Reprendre</button><button data-suppr-brouillon="${b.id_brouillon}">Supprimer</button></div>
      </div>`).join("")
    : "";
}
// ---------- Correction d'orthographe par l'IA des champs tapés à la main ----------
// Seulement les champs texte libres (pas téléphone, email, dates, listes).
const TEXTE_LIBRE = BLOCS.flatMap((b) => b.champs).filter(([cle, , type]) => (!type || type === "zone") && cle !== "contexte").map(([cle]) => cle);
function noterTape(cle) {
  if (!ficheEnCours || !TEXTE_LIBRE.includes(cle)) return;
  ficheEnCours.champs_tapes = [...new Set([...(ficheEnCours.champs_tapes || []), cle])];
}
async function corrigerTapes(donnees) {
  const cles = (ficheEnCours?.champs_tapes || []).filter((c) => String(donnees[c] || "").trim());
  if (!cles.length || !navigator.onLine) return donnees;
  try {
    const delai = new Promise((_, non) => setTimeout(() => non(new Error("délai")), 8000));
    const { champs = {} } = await Promise.race([api("/api/corriger", { champs: Object.fromEntries(cles.map((c) => [c, donnees[c]])) }), delai]);
    for (const c of cles) if (typeof champs[c] === "string" && champs[c].trim()) donnees[c] = champs[c];
  } catch {
    // Pas de correction possible : on garde le texte tel quel
  }
  return donnees;
}
$("form-fiche").addEventListener("input", (e) => { if (e.target.name) noterTape(e.target.name); });

// Ce qui est modifié dans la fiche est aussi gardé dans le brouillon
$("relance-haut").addEventListener("input", () => $("form-fiche").dispatchEvent(new Event("input")));
$("form-fiche").addEventListener("input", () => {
  if (idEdition || !ficheEnCours?.id_brouillon) return;
  Object.assign(ficheEnCours, Object.fromEntries(new FormData($("form-fiche")).entries()));
  sauverBrouillon();
});
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-reprendre], [data-suppr-brouillon]");
  if (!t) return;
  if (t.dataset.reprendre) reprendreBrouillon(t.dataset.reprendre);
  else if (confirm("Supprimer ce brouillon ?")) supprimerBrouillon(t.dataset.supprBrouillon);
});

// ---------- Sauvegarde Google Sheets (via un petit script Google, voir le guide) ----------
// Chaque fiche créée ou modifiée est marquée a_envoyer, puis envoyée au Sheet.
// À l'ouverture, l'appli récupère l'historique du Sheet et le fusionne avec le téléphone.
const COLONNES = ["cree_le", "resultat", "etablissement", "activite", "adresse", "taille", "meilleur_moment", "decideur", "role", "est_decideur", "autre_decideur", "telephone", "email", "canal_prefere", "fournisseur_actuel", "fin_contrat", "satisfaction", "besoin", "gain_attendu", "urgence", "budget", "delai_decision", "offre", "objection", "reponse_objection", "signaux_achat", "interet", "prochaine_etape", "date_relance", "brouillon_relance", "resume", "debrief"];

// Copie envoyée au Sheet : sans la photo (trop lourde pour une cellule) ni les marqueurs internes
function pourSheet(f) {
  const { photo, a_envoyer, exporte, ...reste } = f;
  return reste;
}

function posterSheets(corps) {
  // text/plain + no-cors : évite le blocage du navigateur avec Google Apps Script
  return fetch(stock.reglage("sheets"), {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...corps, code: codeAcces() }),
  });
}

const dateMaj = (f) => f.modifie_le || f.relance_faite_le || f.cree_le || "";

function fusionner(distantes) {
  const parId = new Map(stock.fiches().map((f) => [f.id, f]));
  const supprimees = new Set(JSON.parse(localStorage.getItem("suppressions") || "[]"));
  let nouvelles = 0;
  for (const d of distantes) {
    if (supprimees.has(d.id)) continue;
    const l = parId.get(d.id);
    if (!l) { parId.set(d.id, { ...d, exporte: true }); nouvelles++; }
    else if (!l.a_envoyer && dateMaj(d) > dateMaj(l)) parId.set(d.id, { ...d, photo: l.photo, exporte: true });
  }
  stock.sauver([...parId.values()].sort((a, b) => (b.cree_le || "").localeCompare(a.cree_le || "")));
  return nouvelles;
}

let synchroEnCours = null;
function synchroniser() {
  if (!synchroEnCours) synchroEnCours = synchro().finally(() => { synchroEnCours = null; });
  return synchroEnCours;
}
async function synchro() {
  synchro.erreur = "";
  const url = stock.reglage("sheets");
  if (!url || !navigator.onLine || !codeAcces()) return false;
  try {
    // 1. Suppressions faites sur le téléphone
    const suppressions = JSON.parse(localStorage.getItem("suppressions") || "[]");
    for (const id of suppressions) await posterSheets({ action: "supprimer", id });
    if (suppressions.length) localStorage.setItem("suppressions", "[]");
    // 2. Fiches nouvelles ou modifiées
    const aEnvoyer = stock.fiches().filter((f) => f.a_envoyer);
    if (aEnvoyer.length) {
      await posterSheets({ action: "enregistrer", fiches: aEnvoyer.map(pourSheet) });
      const ids = new Map(aEnvoyer.map((f) => [f.id, dateMaj(f)]));
      // Ne lève le marqueur que si la fiche n'a pas été re-modifiée pendant l'envoi
      stock.sauver(stock.fiches().map((f) => (ids.get(f.id) === dateMaj(f) ? { ...f, a_envoyer: false, exporte: true } : f)));
    }
    // 2 bis. Réponses aux objections modifiées
    const obj = typeof objectionsAEnvoyer === "function" ? objectionsAEnvoyer() : null;
    if (obj) { await posterSheets({ action: "objections", objections: obj }); objectionsEnvoyees(); }
    // 3. Historique du Sheet (autre téléphone, réinstallation...)
    const r = await fetch(url + (url.includes("?") ? "&" : "?") + "code=" + encodeURIComponent(codeAcces()));
    const data = await r.json();
    if (data.erreur) throw new Error(data.erreur === "code" ? "le code du script n'est pas le même que celui de l'appli" : data.erreur);
    const nouvelles = fusionner(data.fiches || []);
    if (typeof recevoirObjections === "function") recevoirObjections(data.objections);
    if (nouvelles) { toast(`${nouvelles} fiche${nouvelles > 1 ? "s" : ""} récupérée${nouvelles > 1 ? "s" : ""} du Sheet`); majPastille(); rafraichirEcran(); }
    localStorage.setItem("derniere-synchro", new Date().toISOString());
    return { total: (data.fiches || []).length };
  } catch (err) {
    console.warn("Synchro Sheet", err);
    synchro.erreur = err.message;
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
  actions.push(`<button data-agenda="${f.id}">Ajouter à Google Agenda</button>`);
  actions.push(`<button data-fait="${f.id}">Fait</button>`);
  actions.push(`<button data-maj="${f.id}" class="btn-maj">Dicter la suite</button>`);
  return `<div class="carte ${enRetard ? "retard" : ""}" data-ouvrir="${f.id}">
    <button class="crayon" data-modifier="${f.id}" aria-label="Modifier"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4"/></svg></button>
    <h3>${echapper(f.etablissement || "Sans nom")}</h3>
    <div class="meta">${f.marque ? `<span class="tag">${echapper(f.marque)}</span> ` : ""}${tagStatut(f.resultat)} ${echapper(f.decideur)} · <span class="interet-${echapper(f.interet)}">${echapper(f.interet)}</span> · ${dateFr(f.date_relance)}${enRetard ? " (en retard)" : ""}</div>
    <div class="meta">${echapper(f.prochaine_etape)}</div>
    ${msg ? `<div class="msg">${echapper(msg)}</div>` : ""}
    <div class="actions">${actions.join("")}</div>
  </div>`;
}

function relancesOuvertes() {
  return stock.fiches().filter((f) => f.date_relance && !f.relance_faite && !rdvOuvert(f));
}
function rdvAVenir() {
  return stock.fiches().filter(rdvOuvert).sort((a, b) => (a.date_rdv + (a.heure_rdv || "")).localeCompare(b.date_rdv + (b.heure_rdv || "")));
}
function carteRdv(f) {
  const auj = aujourdhui();
  const msg = f.brouillon_relance || "";
  const tel = (f.telephone || "").replace(/[^\d+]/g, "");
  const passe = f.date_rdv < auj;
  const jour = new Date(f.date_rdv + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const actions = [];
  if (tel) actions.push(`<a href="sms:${tel}?&body=${encodeURIComponent(msg)}">Confirmer par SMS</a>`, `<a href="tel:${tel}">Appeler</a>`);
  else if (f.email) actions.push(`<a href="mailto:${encodeURIComponent(f.email)}?subject=${encodeURIComponent("Confirmation de notre rendez-vous")}&body=${encodeURIComponent(msg)}">Confirmer par email</a>`);
  if (f.adresse) actions.push(`<a href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(f.adresse)}" target="_blank" rel="noopener">Y aller</a>`);
  actions.push(`<button data-agenda="${f.id}">Google Agenda</button>`);
  actions.push(`<button data-fait="${f.id}">RDV fait</button>`);
  actions.push(`<button data-maj="${f.id}" class="btn-maj">Dicter la suite</button>`);
  return `<div class="carte carte-rdv ${f.date_rdv === auj ? "aujourdhui" : ""} ${passe ? "retard" : ""}" data-ouvrir="${f.id}">
    <button class="crayon" data-modifier="${f.id}" aria-label="Modifier"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4"/></svg></button>
    <div class="quand-rdv">${f.date_rdv === auj ? "Aujourd'hui" : jour}${f.heure_rdv ? ` · <span class="or">${heureFr(f.heure_rdv)}</span>` : ""}${passe ? " (passé, dis-moi comment ça s'est passé)" : ""}</div>
    <h3>${echapper(f.etablissement || "Sans nom")}</h3>
    <div class="meta">${f.marque ? `<span class="tag">${echapper(f.marque)}</span> ` : ""}${echapper(f.decideur)}${f.role ? ", " + echapper(f.role) : ""}${f.adresse ? " · " + echapper(f.adresse) : ""}</div>
    ${f.besoin ? `<div class="meta">Besoin : ${echapper(f.besoin)}</div>` : ""}
    <div class="actions">${actions.join("")}</div>
  </div>`;
}

function rendreRelances() {
  const auj = aujourdhui();
  const rdv = rdvAVenir().filter(duFiltre);
  $("liste-rdv").innerHTML = rdv.length ? rdv.map(carteRdv).join("") : `<p class="vide">Aucun rendez-vous à venir.</p>`;
  const ouvertes = relancesOuvertes().filter(duFiltre).sort((a, b) => a.date_relance.localeCompare(b.date_relance));
  const dues = ouvertes.filter((f) => f.date_relance <= auj);
  const avenir = ouvertes.filter((f) => f.date_relance > auj);
  $("liste-relances").innerHTML = dues.length ? dues.map((f) => carteRelance(f, f.date_relance < auj)).join("") : `<p class="vide">Rien à relancer aujourd'hui.</p>`;
  $("liste-avenir").innerHTML = avenir.length ? avenir.map((f) => carteRelance(f, false)).join("") : `<p class="vide">Aucune relance programmée.</p>`;
}

// ---------- Bilan du jour (menu déroulant sur l'écran Débrief) ----------
const OBJECTIF_JOUR = 15;
const duJour = (iso) => !!iso && new Date(iso).toLocaleDateString("sv-SE") === aujourdhui();
function rendreBilan() {
  const vues = stock.fiches().filter((f) => duJour(f.cree_le) || duJour(f.derniere_visite));
  const n = (test) => vues.filter(test).length;
  const rdv = n((f) => f.resultat === "RDV obtenu" || f.resultat === "Signé");
  const relancer = n((f) => f.date_relance && !f.relance_faite && !rdvOuvert(f) && f.resultat !== "Pas intéressé");
  const pasInt = n((f) => f.resultat === "Pas intéressé");
  const absents = n((f) => f.resultat === "Absent");
  const pct = Math.min(100, Math.round((vues.length / OBJECTIF_JOUR) * 100));
  const parMarque = MARQUES.map((m) => [m, vues.filter((f) => marqueDe(f) === m).length]).filter(([, k]) => k);
  const bravo = !vues.length ? "Ta journée commence ici." : vues.length >= OBJECTIF_JOUR ? "Objectif du jour atteint, bravo !" : rdv ? `${rdv} RDV, belle journée. Encore ${OBJECTIF_JOUR - vues.length} visites pour l'objectif.` : `Encore ${OBJECTIF_JOUR - vues.length} visites pour l'objectif.`;
  $("bilan-resume").innerHTML = `<span>Bilan du jour</span><span class="bilan-chiffre">${vues.length} visite${vues.length > 1 ? "s" : ""}${rdv ? ` · <span class="or">${rdv} RDV</span>` : ""}</span>`;
  const tuile = (v, lib, cls = "") => `<div class="bilan-tuile ${cls}"><b>${v}</b><span>${lib}</span></div>`;
  const html = `
    <div class="jauge"><div style="width:${pct}%"></div></div>
    <p class="petit">${vues.length} / ${OBJECTIF_JOUR} visites · ${bravo}</p>
    <div class="bilan-grille">
      ${tuile(vues.length, "Cartes vues")}
      ${tuile(rdv, "RDV obtenus", rdv ? "or" : "")}
      ${tuile(relancer, "À relancer")}
      ${tuile(pasInt, "Pas intéressés")}
      ${tuile(absents, "Absents")}
    </div>
    ${parMarque.length > 1 ? `<p class="petit">${parMarque.map(([m, k]) => `${m} : ${k}`).join(" · ")}</p>` : ""}`;
  $("bilan-contenu").innerHTML = html;
  if ($("bilan-ecran")) $("bilan-ecran").innerHTML = html;
}

function majPastille() {
  rendreBilan();
  const nRel = relancesOuvertes().filter((f) => f.date_relance <= aujourdhui()).length;
  const nRdv = rdvAVenir().filter((f) => f.date_rdv <= aujourdhui()).length;
  const n = nRel + nRdv;
  const pastille = (id, v) => { if ($(id)) { $(id).hidden = v === 0; $(id).textContent = v; } };
  pastille("nb-relances", nRel);
  pastille("nb-rdv", nRdv);
  pastille("nb-menu", n);
  if (typeof rendreAccueil === "function" && document.body.classList.contains("sur-accueil")) rendreAccueil();
  // Pastille sur l'icône de l'appli installée, si le téléphone le permet
  if (navigator.setAppBadge) n ? navigator.setAppBadge(n).catch(() => {}) : navigator.clearAppBadge().catch(() => {});
}

// Google Agenda : via le script Google (événement créé directement, rappel à 9 h).
// Sans script branché : ouvre Google Agenda avec l'événement prérempli.
async function ajouterAgenda(f, btn) {
  const url = stock.reglage("sheets");
  if (url && navigator.onLine) {
    const fin = boutonEnCours(btn, "Ajout...");
    try {
      const champs = ["id", "etablissement", "marque", "resultat", "decideur", "role", "telephone", "email", "adresse", "prochaine_etape", "brouillon_relance", "date_relance", "relance_faite", "date_rdv", "heure_rdv", "rdv_fait"];
      const fiche = Object.fromEntries(champs.map((c) => [c, f[c] || ""]));
      const r = await fetch(url + (url.includes("?") ? "&" : "?") + "code=" + encodeURIComponent(codeAcces()) + "&action=agenda&fiche=" + encodeURIComponent(JSON.stringify(fiche)));
      const d = await r.json();
      if (d.ok) return toast(d.ok === "mis à jour" ? "Mis à jour dans Google Agenda" : "Ajouté à ton Google Agenda, " + (rdvOuvert(f) ? quandRdv(f) : dateFr(f.date_relance) + " à 9 h"));
    } catch {
      // on passe au lien Google Agenda
    } finally {
      fin();
    }
  }
  const rdv = rdvOuvert(f);
  const d = (rdv ? f.date_rdv : f.date_relance).replace(/-/g, "");
  const h = rdv && f.heure_rdv ? f.heure_rdv.replace(":", "") : "0900";
  const hFin = rdv ? String(Number(h.slice(0, 2)) + 1).padStart(2, "0") + h.slice(2) : "0915";
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: (rdv ? "RDV " : "Relancer ") + (f.etablissement || "prospect") + (f.marque ? " (" + f.marque + ")" : ""),
    dates: `${d}T${h}00/${d}T${hFin}00`,
    ctz: "Europe/Paris",
    details: [f.decideur, f.telephone, f.prochaine_etape, "", f.brouillon_relance].filter((x) => x !== undefined).join("\n"),
    location: f.adresse || "",
  });
  window.open("https://calendar.google.com/calendar/render?" + params, "_blank");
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
    ajouterAgenda(trouver(t.dataset.agenda), t);
  } else if (t.dataset.fait) {
    lancerSuite(trouver(t.dataset.fait));
  } else if (t.dataset.supprimer) {
    if (confirm("Supprimer cette fiche ? Elle sera aussi retirée du Google Sheet.")) {
      stock.sauver(stock.fiches().filter((f) => f.id !== t.dataset.supprimer));
      if (stock.reglage("sheets")) localStorage.setItem("suppressions", JSON.stringify([...JSON.parse(localStorage.getItem("suppressions") || "[]"), t.dataset.supprimer]));
      rendreFiches();
      majPastille();
      synchroniser();
    }
  } else if (t.dataset.relancerFile) {
    fileAttente.ecrire(fileAttente.lire().map(({ erreur, ...x }) => x));
    traiterFile();
  }
});

// ---------- Historique + CSV ----------
// Recherche dans l'historique (sans accents ni majuscules)
const sansAccent = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function correspond(f, q) {
  if (!q) return true;
  const texte = sansAccent([f.etablissement, f.adresse, f.activite, f.decideur, f.role, f.telephone, f.email, f.besoin, f.resume, f.prochaine_etape].join(" "));
  const tel = String(f.telephone || "").replace(/\D/g, "");
  return sansAccent(q).split(/\s+/).filter(Boolean).every((mot) => texte.includes(mot) || (/^\d+$/.test(mot) && tel.includes(mot)));
}
$("recherche").addEventListener("input", () => rendreFiches());

function rendreFiches() {
  const q = $("recherche").value.trim();
  const toutes = stock.fiches().filter(duFiltre);
  const fiches = toutes.filter((f) => correspond(f, q));
  const doublons = new Set(toutes.filter((f) => toutes.some((x) => x.id !== f.id && memeProspect(x, f))).map((f) => f.id));
  $("liste-fiches").innerHTML = fiches.length
    ? fiches.map((f) => `<div class="carte" data-ouvrir="${f.id}">
        <button class="crayon" data-modifier="${f.id}" aria-label="Modifier"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4"/></svg></button>
        ${estRdv(f) && f.date_rdv ? `<div class="relance-carte">RDV : ${quandRdv(f)}${f.rdv_fait ? " (fait)" : ""}</div>` : f.date_relance ? `<div class="relance-carte">Relance : ${dateFr(f.date_relance)}${f.relance_faite ? " (faite)" : ""}</div>` : ""}
        <h3>${echapper(f.etablissement || "Sans nom")}</h3>
        ${doublons.has(f.id) ? `<span class="tag tag-doublon">Doublon</span>` : ""}${f.a_verifier ? `<span class="tag tag-verifier">À vérifier</span>` : ""}${f.marque ? `<span class="tag">${echapper(f.marque)}</span>` : ""}${tagStatut(f.resultat)}
        <div class="meta">${new Date(f.cree_le).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · ${echapper(f.decideur)} · <span class="interet-${echapper(f.interet)}">${echapper(f.interet)}</span>${f.exporte && !f.a_envoyer ? " · sauvegardée" : ""}</div>
        <div class="meta">${echapper(f.resume)}</div>
        ${f.photo ? `<img src="${f.photo}" alt="" style="max-width:120px;border-radius:6px;margin-top:6px">` : ""}
        <div class="actions" style="margin-top:6px"><button data-maj="${f.id}" class="btn-maj">Dicter une mise à jour</button><button data-supprimer="${f.id}">Supprimer</button></div>
      </div>`).join("")
    : `<p class="vide">${q ? "Aucune fiche ne correspond à « " + echapper(q) + " »." : "Aucune fiche pour l'instant."}</p>`;
  rendreStats();
}

// ---------- Stats de la semaine (lundi à dimanche) ----------
const MINUTES_GAGNEES = 4; // estimation : ~5 min de saisie à la main contre ~1 min de débrief

function debutSemaine(decalage = 0) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7 * decalage);
  return d;
}
function statsSemaine(debut) {
  const fin = new Date(debut);
  fin.setDate(fin.getDate() + 7);
  const dans = (iso) => iso && new Date(iso) >= debut && new Date(iso) < fin;
  const fiches = stock.fiches().filter(duFiltre);
  const deb = fiches.filter((f) => dans(f.cree_le));
  return {
    debriefs: deb.length,
    rdv: deb.filter((f) => f.resultat === "RDV obtenu").length,
    chauds: deb.filter((f) => f.interet === "chaud").length,
    relances: fiches.filter((f) => dans(f.relance_faite_le)).length,
  };
}
function rendreStats() {
  const cette = statsSemaine(debutSemaine(0));
  const passee = statsSemaine(debutSemaine(-1));
  const retard = relancesOuvertes().filter(duFiltre).filter((f) => f.date_relance < aujourdhui()).length;
  const ecart = (a, b) => {
    const d = a - b;
    return `<div class="ecart ${d > 0 ? "plus" : d < 0 ? "moins" : ""}">${d > 0 ? "+" : ""}${d} vs sem. dernière (${b})</div>`;
  };
  const taux = cette.debriefs ? Math.round((cette.rdv / cette.debriefs) * 100) : 0;
  const minutes = cette.debriefs * MINUTES_GAGNEES;
  const tuile = (valeur, libelle, suite = "", classe = "") => `<div class="tuile ${classe}"><div class="valeur">${valeur}</div><div class="libelle">${libelle}</div>${suite}</div>`;
  $("stats").innerHTML = `<div class="semaine-titre"><h2>Cette semaine</h2><span class="petit">depuis lundi ${debutSemaine(0).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span></div>
    <div class="stats">
      ${tuile(cette.debriefs, "Débriefs", ecart(cette.debriefs, passee.debriefs))}
      ${tuile(cette.rdv, `RDV obtenus${cette.debriefs ? ` · ${taux} %` : ""}`, ecart(cette.rdv, passee.rdv))}
      ${tuile(cette.chauds, "Prospects chauds", ecart(cette.chauds, passee.chauds))}
      ${tuile(cette.relances, "Relances faites", ecart(cette.relances, passee.relances))}
      ${tuile(retard, "Relances en retard", `<div class="ecart">à faire maintenant</div>`, retard ? "alerte" : "")}
      ${tuile(minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}` : `${minutes} min`, "Temps de saisie gagné", `<div class="ecart">estimation, ${MINUTES_GAGNEES} min par fiche</div>`)}
    </div>`;
}

$("btn-vider").addEventListener("click", async () => {
  const avecSheet = !!stock.reglage("sheets");
  if (avecSheet && !navigator.onLine) return toast("Connecte-toi au réseau pour vider aussi le Sheet");
  if (!confirm(avecSheet
    ? "Vider tout l'historique ? Les fiches seront effacées de ce téléphone ET du Google Sheet. Impossible d'annuler."
    : "Vider tout l'historique de ce téléphone ? Impossible d'annuler.")) return;
  try {
    if (avecSheet) await posterSheets({ action: "vider" });
  } catch {
    return toast("Échec : le Sheet n'a pas répondu, rien n'a été effacé");
  }
  stock.sauver([]);
  localStorage.setItem("suppressions", "[]");
  rendreFiches();
  majPastille();
  toast("Historique vidé");
});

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
function changerSheet(url) {
  if (url === stock.reglage("sheets")) return;
  stock.regler("sheets", url);
  // Nouveau Sheet : on y envoie tout l'historique du téléphone
  if (url) stock.sauver(stock.fiches().map((f) => ({ ...f, a_envoyer: true })));
}
$("reglage-sheets").addEventListener("change", (e) => changerSheet(e.target.value.trim()));
$("btn-test-sheets").addEventListener("click", async () => {
  changerSheet($("reglage-sheets").value.trim());
  if (!stock.reglage("sheets")) { $("etat-reglages").textContent = "Colle d'abord l'adresse du script."; return; }
  $("etat-reglages").textContent = "Synchronisation...";
  const res = await synchroniser();
  $("etat-reglages").textContent = res
    ? `C'est branché : ${res.total} fiche${res.total > 1 ? "s" : ""} dans le Sheet (onglet « Fiches »).`
    : `Échec${synchro.erreur ? " : " + synchro.erreur : ""}. Vérifie l'adresse (elle finit par /exec) et que le script est déployé en accès « Tout le monde ».`;
});
$("btn-verrouiller").addEventListener("click", () => verrouiller());

// ---------- Notification à 8 h (Web Push) ----------
// Le téléphone s'abonne, l'abonnement part dans le script Google, qui déclenche la notification à 8 h.
const pushPossible = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const enModeAppli = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
function cleEnOctets(b64) {
  const brut = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(brut, (c) => c.charCodeAt(0));
}
function etatNotifs() {
  const el = $("etat-notifs");
  if (!pushPossible()) {
    el.textContent = estIOS && !enModeAppli()
      ? "Ouvre l'appli depuis l'icône de l'écran d'accueil pour activer les notifications."
      : "Ce navigateur ne gère pas les notifications.";
    $("btn-notifs").disabled = true;
    return;
  }
  if (Notification.permission === "denied") el.textContent = "Notifications refusées. Réglages iPhone > Notifications > Débrief Terrain pour les autoriser.";
  else if (localStorage.getItem("push-abonnement")) { el.textContent = "Activées sur ce téléphone."; $("btn-notifs").textContent = "Envoyer une notification d'essai"; }
}
async function activerNotifs(btn) {
  if (!pushPossible()) return etatNotifs();
  if (!stock.reglage("sheets")) return ($("etat-notifs").textContent = "Branche d'abord le Google Sheet (adresse du script ci-dessus).");
  const fin = boutonEnCours(btn, "Activation...");
  try {
    if ((await Notification.requestPermission()) !== "granted") throw new Error("autorisation refusée");
    const reg = await navigator.serviceWorker.ready;
    const { cle } = await (await fetch("/api/push")).json();
    let ab = await reg.pushManager.getSubscription();
    const cleActuelle = ab && ab.options.applicationServerKey ? btoa(String.fromCharCode(...new Uint8Array(ab.options.applicationServerKey))) : "";
    if (ab && cleActuelle && cleActuelle !== btoa(String.fromCharCode(...cleEnOctets(cle)))) { await ab.unsubscribe(); ab = null; }
    if (!ab) ab = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleEnOctets(cle) });
    const json = ab.toJSON();
    localStorage.setItem("push-abonnement", JSON.stringify(json));
    await posterSheets({ action: "push", abonnement: json });
    await api("/api/push", { abonnements: [json], titre: "Notifications activées", texte: "Chaque matin à 8 h : les prospects à relancer.", url: "/?ecran=relances" });
    toast("Notification d'essai envoyée");
  } catch (err) {
    $("etat-notifs").textContent = "Échec : " + err.message;
    fin();
    return;
  }
  fin();
  etatNotifs();
}
$("btn-notifs").addEventListener("click", (e) => activerNotifs(e.currentTarget));
etatNotifs();

// ---------- Démarrage ----------
// Fiches créées avant la sauvegarde automatique : on les enverra une fois
if (!localStorage.getItem("migration-synchro") ) {
  if (stock.reglage("sheets")) stock.sauver(stock.fiches().map((f) => ({ ...f, a_envoyer: true })));
  localStorage.setItem("migration-synchro", "1");
}

async function miseAJour() {
  majFile();
  await traiterFile();
  await synchroniser();
}
window.addEventListener("online", miseAJour);
window.addEventListener("offline", majFile);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && codeSession) miseAJour(); });

if (!localStorage.getItem("migration-rdv")) {
  stock.sauver(stock.fiches().map((f) => (rdvOuvert(f) && f.date_relance ? { ...appliquerRdv({ ...f }), a_envoyer: true } : f)));
  localStorage.setItem("migration-rdv", "1");
}
localStorage.removeItem("code-acces"); // ancienne version : le code n'est plus gardé
majPastille();
majFile();
majBrouillons();
// Session encore valide (moins de 10 min) : pas besoin du code
const ouverte = session.lire();
if (ouverte) { codeSession = ouverte.code; session.prolonger(); $("verrou").hidden = true; miseAJour(); }
else verrouiller();
// Ouverture depuis la notification du matin : directement sur les relances
if (new URLSearchParams(location.search).get("ecran") === "relances") { afficher("ecran-relances"); history.replaceState(null, "", "/"); }
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");

// Raccourci appliqué dès que tu quittes le champ adresse de la fiche
document.addEventListener("focusout", (e) => {
  if (e.target.matches?.('#form-fiche [name="adresse"]')) e.target.value = raccourcis(e.target.value);
});
// Fiches déjà enregistrées avec « Castelnau » : corrigées à l'ouverture
if (stock.fiches().some((f) => f.adresse && raccourcis(f.adresse) !== f.adresse)) {
  stock.sauver(stock.fiches().map((f) => (f.adresse && raccourcis(f.adresse) !== f.adresse ? { ...f, a_envoyer: true } : f)));
}

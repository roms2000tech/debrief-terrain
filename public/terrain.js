// ---------- Terrain : position, adresse auto, tournée, mode rue ----------
// Chargé après app.js (mêmes variables globales).

// Position GPS du téléphone (null si refusée ou indisponible)
function positionActuelle(delai = 6000) {
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const pos = { lat: p.coords.latitude, lon: p.coords.longitude, precision: Math.round(p.coords.accuracy) };
        localStorage.setItem("derniere-position", JSON.stringify(pos));
        ok(pos);
      },
      () => ok(null),
      { enableHighAccuracy: true, timeout: delai, maximumAge: 60000 }
    );
  });
}
const dernierePosition = () => { try { return JSON.parse(localStorage.getItem("derniere-position") || "null"); } catch { return null; } };
// Centre de ta zone de prospection : ta position GPS si connue, sinon la ville choisie dans Réglages
// (Castelnau-le-Lez par défaut). Sert à choisir la bonne ville quand plusieurs portent le même nom.
const ZONE_DEFAUT = { nom: "Castelnau-le-Lez", lat: 43.6339, lon: 3.9035 };
const zoneReglee = () => { try { return JSON.parse(localStorage.getItem("zone") || "null") || ZONE_DEFAUT; } catch { return ZONE_DEFAUT; } };
// Pour les adresses, on se fie à ta zone (pas au GPS) : en déplacement ailleurs, « Castelnau » reste Castelnau-le-Lez.
const centreZone = () => zoneReglee();

async function lireJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("géo " + r.status);
  return r.json();
}

// Adresse officielle (Base Adresse Nationale) à partir d'une position
async function adresseDepuisPosition(lat, lon) {
  const d = await lireJson(`https://api-adresse.data.gouv.fr/reverse/?lon=${lon}&lat=${lat}&limit=1`);
  return d.features?.[0]?.properties?.label || "";
}
// Coordonnées d'une adresse tapée ou dictée. Priorité aux résultats proches de ta dernière position :
// « Castelnau » donne Castelnau-le-Lez si tu prospectes vers Montpellier, pas le Castelnau d'à côté de Toulouse.
async function coordsDepuisAdresse(adresse) {
  adresse = raccourcis(adresse);
  const ici = centreZone();
  const d = await lireJson(`https://api-adresse.data.gouv.fr/search/?limit=5&lat=${ici.lat}&lon=${ici.lon}&q=` + encodeURIComponent(adresse));
  const res = (d.features || []).filter((g) => g.properties.score > 0.3)
    .map((g) => ({ lat: g.geometry.coordinates[1], lon: g.geometry.coordinates[0] }));
  if (!res.length) return null;
  const proches = res.filter((r) => distance(ici, r) < 60000);
  return proches[0] || res[0];
}
// Commerce cherché par son nom dans OpenStreetMap, autour de la dernière position connue (20 km)
async function chercherParNom(nom, autour) {
  if (!autour) return null;
  const dl = 0.2, dlon = 0.28;
  const box = [autour.lon - dlon, autour.lat + dl, autour.lon + dlon, autour.lat - dl].join(",");
  const d = await lireJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=fr&bounded=1&viewbox=${box}&q=` + encodeURIComponent(nom));
  const x = d[0];
  if (!x) return null;
  return { adresse: x.display_name.split(",").slice(0, 4).join(",").trim(), lat: +x.lat, lon: +x.lon };
}

// Complète l'adresse et les coordonnées d'une fiche. Ne bloque jamais : en cas d'échec, rien n'est rempli.
async function localiser(f, pos) {
  try {
    if (pos && f.lat == null) { f.lat = pos.lat; f.lon = pos.lon; }
    if (!String(f.adresse || "").trim()) {
      if (f.lat != null) {
        const a = await adresseDepuisPosition(f.lat, f.lon);
        if (a) { f.adresse = a; f.adresse_auto = "position"; }
      }
      if (!f.adresse && f.etablissement) {
        const r = await chercherParNom(f.etablissement, dernierePosition() || centreZone());
        if (r) { f.adresse = r.adresse; f.lat = r.lat; f.lon = r.lon; f.adresse_auto = "nom"; }
      }
    } else if (f.lat == null) {
      const c = await coordsDepuisAdresse(f.adresse);
      if (c) Object.assign(f, c);
    }
  } catch {
    // pas de réseau ou service indisponible : on laisse tel quel
  }
  return f;
}

// Coordonnées manquantes des fiches (adresse saisie à la main) : calculées une fois puis gardées
// Les fiches placées à plus de 60 km de ta zone (ex : le Castelnau d'à côté de Saint-Affrique) sont recalculées
// une fois par adresse : si l'adresse est vraiment loin, on n'insiste pas.
const tropLoin = (f) => f.lat != null && f.adresse_auto !== "position" && f.geo_verif2 !== f.adresse && distance(centreZone(), f) > 60000;
async function coordonnees(fiches) {
  let change = false;
  for (const f of fiches) {
    const aRevoir = tropLoin(f);
    if ((f.lat != null && !aRevoir) || !String(f.adresse || "").trim()) continue;
    try {
      const c = await coordsDepuisAdresse(f.adresse);
      if (c) { Object.assign(f, c); change = true; }
      if (aRevoir) { f.geo_verif2 = f.adresse; change = true; }
    } catch { break; }
  }
  if (change) {
    const parId = Object.fromEntries(fiches.map((f) => [f.id, f]));
    stock.sauver(stock.fiches().map((x) => {
      const n = parId[x.id];
      return n && n.lat != null && (x.lat !== n.lat || x.lon !== n.lon || x.geo_verif2 !== n.geo_verif2) ? { ...x, lat: n.lat, lon: n.lon, geo_verif2: n.geo_verif2, a_envoyer: true } : x;
    }));
  }
  return fiches;
}

// Distance en mètres entre deux points
function distance(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const distanceFr = (m) => (m < 1000 ? Math.round(m / 10) * 10 + " m" : (m / 1000).toFixed(1).replace(".", ",") + " km");

// Ordre de passage le plus court : plus proche voisin, puis amélioration 2-opt
function ordonner(depart, points) {
  const reste = [...points], ordre = [];
  let ici = depart || reste[0];
  while (reste.length) {
    let i = 0;
    reste.forEach((p, k) => { if (distance(ici, p) < distance(ici, reste[i])) i = k; });
    ici = reste.splice(i, 1)[0];
    ordre.push(ici);
  }
  const total = (o) => o.reduce((s, p, k) => s + distance(k ? o[k - 1] : depart || o[0], p), 0);
  let mieux = true;
  while (mieux) {
    mieux = false;
    for (let i = 0; i < ordre.length - 1; i++) {
      for (let j = i + 1; j < ordre.length; j++) {
        const essai = [...ordre.slice(0, i), ...ordre.slice(i, j + 1).reverse(), ...ordre.slice(j + 1)];
        if (total(essai) + 1 < total(ordre)) { ordre.splice(0, ordre.length, ...essai); mieux = true; }
      }
    }
  }
  return ordre;
}

// Lien Google Maps : itinéraire depuis ma position, dans l'ordre (9 étapes max entre départ et arrivée)
function lienGoogleMaps(etapes) {
  const pt = (f) => `${f.lat},${f.lon}`;
  const liste = etapes.slice(0, 10);
  const p = new URLSearchParams({ api: "1", destination: pt(liste[liste.length - 1]), travelmode: "driving" });
  if (liste.length > 1) p.set("waypoints", liste.slice(0, -1).map(pt).join("|"));
  return "https://www.google.com/maps/dir/?" + p.toString();
}

// ---------- Tournée des relances du jour ----------
let carteTournee = null;
let retiresTournee = new Set();

async function ouvrirTournee() {
  afficher("ecran-tournee");
  $("tournee-info").textContent = "Je calcule ta tournée...";
  $("tournee-liste").innerHTML = "";
  const auj = aujourdhui();
  // Relances du jour + rendez-vous du jour
  const dues = [...rdvAVenir().filter((f) => f.date_rdv === auj), ...relancesOuvertes().filter((f) => f.date_relance <= auj)];
  const [pos] = await Promise.all([positionActuelle(), coordonnees(dues)]);
  const avecLieu = dues.filter((f) => f.lat != null && !retiresTournee.has(f.id));
  const sansLieu = dues.filter((f) => f.lat == null);
  const ordre = ordonner(pos, avecLieu);
  let km = 0;
  ordre.forEach((f, k) => { km += distance(k ? ordre[k - 1] : pos || ordre[0], f); });
  $("tournee-info").textContent = ordre.length
    ? `${ordre.length} arrêt${ordre.length > 1 ? "s" : ""} · environ ${distanceFr(km)} à vol d'oiseau${pos ? " depuis ta position" : ""}${ordre.length > 10 ? " · Google Maps prend les 10 premiers" : ""}`
    : "Aucune relance ni RDV du jour avec une adresse.";
  $("btn-google-maps").hidden = !ordre.length;
  $("btn-google-maps").onclick = () => window.open(lienGoogleMaps(ordre), "_blank");
  fermerLieu();
  $("tournee-liste").innerHTML = ordre.map((f, k) => `<div class="carte arret" data-lieu="${f.id}" data-num="${k + 1}">
      <span class="num-arret">${k + 1}</span>
      <div class="arret-texte"><h3>${echapper(f.etablissement || "Sans nom")}</h3>
      <div class="meta">${f.marque ? `<span class="tag">${echapper(f.marque)}</span> ` : ""}${echapper(f.adresse || "")} <button class="lien-adresse" data-adresse-arret="${f.id}">modifier</button></div>
      <div class="edit-adresse" id="edit-${f.id}" hidden><input value="${echapper(f.adresse || "")}" placeholder="Adresse complète, ex : 12 rue du Lez, Castelnau-le-Lez"><button class="btn principal petit-btn" data-valider-adresse="${f.id}">OK</button></div>
      <div class="meta">${rdvOuvert(f) ? "RDV" + (f.heure_rdv ? " à " + heureFr(f.heure_rdv) : "") : echapper(f.prochaine_etape || "")}</div></div>
      <button class="btn lien petit-btn" data-retirer-arret="${f.id}">Retirer</button>
    </div>`).join("")
    + sansLieu.map((f) => `<div class="carte arret sans-lieu">
      <span class="num-arret">?</span>
      <div class="arret-texte"><h3>${echapper(f.etablissement || "Sans nom")}</h3>
      <div class="meta">${f.adresse ? "Adresse introuvable : " + echapper(f.adresse) : "Pas d'adresse"}</div>
      <div class="edit-adresse" id="edit-${f.id}"><input value="${echapper(f.adresse || "")}" placeholder="Adresse complète, ex : 12 rue du Lez, Castelnau-le-Lez"><button class="btn principal petit-btn" data-valider-adresse="${f.id}">OK</button></div></div>
    </div>`).join("")
    + (retiresTournee.size ? `<button class="btn lien" id="btn-remettre-arrets">Remettre les arrêts retirés</button>` : "");
  dessinerCarte(pos, ordre);
}

function dessinerCarte(pos, ordre) {
  if (!window.L) { $("carte").hidden = true; return; }
  $("carte").hidden = false;
  if (!carteTournee) {
    carteTournee = L.map("carte", { zoomControl: false, attributionControl: true });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(carteTournee);
  }
  carteTournee.eachLayer((c) => { if (!(c instanceof L.TileLayer)) carteTournee.removeLayer(c); });
  const points = [];
  if (pos) { L.circleMarker([pos.lat, pos.lon], { radius: 8, color: "#6fa8ff", fillOpacity: 0.9 }).addTo(carteTournee); points.push([pos.lat, pos.lon]); }
  ordre.forEach((f, k) => {
    L.marker([f.lat, f.lon], { icon: L.divIcon({ className: "marqueur", html: String(k + 1), iconSize: [28, 28] }) })
      .on("click", () => montrerLieu(f.id, k + 1))
      .addTo(carteTournee);
    points.push([f.lat, f.lon]);
  });
  if (points.length > 1) L.polyline(points, { color: "#f0be22", weight: 3, dashArray: "6 6" }).addTo(carteTournee);
  setTimeout(() => {
    carteTournee.invalidateSize();
    if (points.length) carteTournee.fitBounds(points, { padding: [30, 30], maxZoom: 16 });
    else carteTournee.setView([43.61, 3.88], 12);
  }, 50);
}

// ---------- Mode rue ----------
let suiviPosition = null;

function ouvrirRue() {
  afficher("ecran-rue");
  viderRue();
  majAutour();
  if (navigator.geolocation && suiviPosition == null) {
    suiviPosition = navigator.geolocation.watchPosition((p) => {
      const pos = { lat: p.coords.latitude, lon: p.coords.longitude, precision: Math.round(p.coords.accuracy) };
      localStorage.setItem("derniere-position", JSON.stringify(pos));
      if ($("ecran-rue").classList.contains("actif")) rendreAutour(pos);
    }, () => {}, { enableHighAccuracy: true, maximumAge: 15000 });
  }
}
function quitterRue() {
  if (suiviPosition != null) navigator.geolocation.clearWatch(suiviPosition);
  suiviPosition = null;
}

async function majAutour() {
  $("autour-info").textContent = "Je cherche ta position...";
  const pos = await positionActuelle();
  await coordonnees(stock.fiches());
  rendreAutour(pos);
}

// Fiches à moins de 500 m, avec un résumé pour préparer la visite
function rendreAutour(pos) {
  if (!pos) {
    $("autour-info").textContent = "Position indisponible : autorise la localisation pour voir les prospects autour de toi.";
    $("autour-liste").innerHTML = "";
    return;
  }
  const proches = stock.fiches()
    .filter((f) => f.lat != null)
    .map((f) => ({ f, d: distance(pos, f) }))
    .filter((x) => x.d <= 500)
    .sort((a, b) => a.d - b.d);
  $("autour-info").textContent = proches.length
    ? `${proches.length} prospect${proches.length > 1 ? "s" : ""} à moins de 500 m`
    : "Aucun prospect connu à moins de 500 m.";
  $("autour-liste").innerHTML = proches.map(({ f, d }) => carteResume(f, d)).join("");
}

function carteResume(f, d) {
  const dernier = f.modifie_le || f.cree_le;
  const lignes = [
    ["Dernier passage", dernier ? new Date(dernier).toLocaleDateString("fr-FR") + (f.resultat ? " · " + f.resultat : "") : ""],
    ["Contact", [f.decideur, f.role].filter(Boolean).join(", ") + (f.est_decideur === "oui" ? " (décideur)" : f.autre_decideur ? " · décide : " + f.autre_decideur : "")],
    ["Besoin", f.besoin],
    ["Objection", f.objection],
    ["Fournisseur actuel", f.fournisseur_actuel],
    ["Prochaine étape", f.prochaine_etape + (f.date_relance && !f.relance_faite ? " (" + dateFr(f.date_relance) + ")" : "")],
    ["Résumé", f.resume],
  ].filter(([, v]) => String(v || "").trim());
  const tel = String(f.telephone || "").replace(/[^\d+]/g, "");
  return `<div class="carte resume">
    <div class="ligne-resume"><h3>${echapper(f.etablissement || "Sans nom")}</h3><span class="distance">${distanceFr(d)}</span></div>
    <div class="meta">${f.marque ? `<span class="tag">${echapper(f.marque)}</span> ` : ""}<span class="interet-${echapper(f.interet)}">${echapper(f.interet || "")}</span> · ${echapper(f.adresse || "")}</div>
    <dl>${lignes.map(([k, v]) => `<dt>${k}</dt><dd>${echapper(v)}</dd>`).join("")}</dl>
    <div class="actions">${tel ? `<a href="tel:${tel}">Appeler</a>` : ""}<a href="https://www.google.com/maps/dir/?api=1&destination=${f.lat},${f.lon}" target="_blank" rel="noopener">Y aller</a><button data-modifier="${f.id}">Ouvrir la fiche</button><button data-supprimer="${f.id}">Supprimer</button></div>
  </div>`;
}

// Visite éclair : Absent ou Pas intéressé, sans IA (gratuit).
// Rien n'est enregistré sans nom, adresse et résultat (+ bilan si le prospect était là).
let rueResultat = "";
let ruePos = null;

function viderRue() {
  $("rue-nom").value = "";
  $("rue-bilan").value = "";
  rueResultat = "";
  $("rue-adresse").value = "";
  remplirAdresseRue();
  majRue();
  rendreVisitesRue();
}
async function remplirAdresseRue() {
  const btn = $("btn-rue-position");
  btn.disabled = true;
  btn.textContent = "...";
  try {
    ruePos = await positionActuelle(6000);
    if (ruePos) {
      const a = await adresseDepuisPosition(ruePos.lat, ruePos.lon).catch(() => "");
      if (a && !$("rue-adresse").value.trim()) $("rue-adresse").value = a;
    } else if (!$("rue-adresse").value.trim()) toast("Position indisponible : tape l'adresse");
  } finally {
    btn.disabled = false;
    btn.textContent = "Ma position";
    majRue();
  }
}
function manqueRue() {
  const manque = [];
  if (!$("rue-nom").value.trim()) manque.push("le nom");
  if (!$("rue-adresse").value.trim()) manque.push("l'adresse");
  if (!rueResultat) manque.push("le résultat");
  return manque;
}
function majRue() {
  document.querySelectorAll("[data-rue-resultat]").forEach((b) => b.classList.toggle("actif", b.dataset.rueResultat === rueResultat));
  $("rue-bilan").hidden = !rueResultat || rueResultat === "Absent";
  const manque = manqueRue();
  $("btn-rue-enregistrer").disabled = manque.length > 0;
  $("rue-manque").textContent = manque.length ? "Il manque " + manque.join(", ").replace(/, ([^,]*)$/, " et $1") + "." : "";
}

async function visiteEclair(btn) {
  if (manqueRue().length) return majRue();
  const fin = boutonEnCours(btn, "Enregistrement...");
  try {
    const resultat = rueResultat;
    const nom = $("rue-nom").value.trim();
    const adresse = raccourcis($("rue-adresse").value.trim());
    const bilan = $("rue-bilan").value.trim();
    const pos = ruePos;
    const maintenant = new Date().toISOString();
    const base = { marque: marqueActive(), etablissement: nom };
    // Même nom qu'une fiche existante de la marque : on met à jour celle-ci
    const existante = trouverDoublon(base);
    const absent = resultat === "Absent";
    const jour = new Date().toLocaleDateString("fr-FR");
    const note = absent ? `Passage du ${jour} : absent.` : `Passage du ${jour} : pas intéressé.${bilan ? "\n" + bilan : ""}`;
    if (existante) {
      const maj = {
        ...existante,
        adresse: existante.adresse || adresse,
        resultat: absent ? existante.resultat || "Absent" : "Pas intéressé",
        interet: absent ? existante.interet : "froid",
        prochaine_etape: absent ? "Repasser" : "Perdu",
        date_relance: absent ? existante.date_relance : "",
        relance_faite: absent ? existante.relance_faite : true,
        contexte: [existante.contexte, note].filter(Boolean).join("\n\n---\n\n"),
        suivi: [...(existante.suivi || []), { le: maintenant, action: absent ? "Passé, absent" : "Pas intéressé" + (bilan ? " : " + bilan : "") }],
        modifie_le: maintenant,
        derniere_visite: maintenant,
        visite_rue: maintenant,
        a_envoyer: true,
      };
      stock.sauver(stock.fiches().map((x) => (x.id === existante.id ? maj : x)));
      toast(`${existante.etablissement} mise à jour : ${absent ? "absent" : "pas intéressé"}`);
    } else {
      const f = {
        id: nouvelId(), cree_le: maintenant, marque: base.marque, etablissement: nom, adresse, resultat,
        interet: absent ? "inconnu" : "froid", prochaine_etape: absent ? "Repasser" : "Perdu",
        resume: absent ? "Passé, personne sur place." : bilan || "Pas intéressé.", contexte: note,
        relance_faite: !absent, a_envoyer: true, visite_eclair: true, visite_rue: maintenant,
      };
      // Coordonnées : position GPS si l'adresse vient d'elle, sinon calculées depuis l'adresse tapée
      if (pos && f.adresse && $("rue-adresse").dataset.auto !== "non") { f.lat = pos.lat; f.lon = pos.lon; }
      await localiser(f, null);
      stock.sauver([f, ...stock.fiches()]);
      toast(`${nom} : ${absent ? "absent" : "pas intéressé"}`);
    }
    majPastille();
    synchroniser();
    viderRue();
    rendreAutour(pos);
  } finally {
    fin();
  }
}

// Visites du jour en mode rue : supprimables à tout moment
function rendreVisitesRue() {
  const auj = new Date().toDateString();
  const liste = stock.fiches().filter((f) => f.visite_rue && new Date(f.visite_rue).toDateString() === auj);
  $("rue-visites").innerHTML = liste.length
    ? `<h2>Visites du jour <span class="or">${liste.length}</span></h2>` + liste.map((f) => `<div class="carte">
        <h3>${echapper(f.etablissement || "Sans nom")}</h3>
        <span class="tag">${echapper(f.resultat || "")}</span>
        <div class="meta">${echapper(f.adresse || "")}</div>
        <div class="actions" style="margin-top:8px"><button data-modifier="${f.id}">Ouvrir</button><button data-supprimer="${f.id}">Supprimer</button></div>
      </div>`).join("")
    : "";
}

// ---------- Branchements ----------
document.addEventListener("click", (e) => {
  const t = e.target.closest("button, a");
  if (!t) return;
  if (t.id === "btn-tournee") ouvrirTournee();
  else if (t.id === "btn-mode-rue") ouvrirRue();
  else if (t.id === "btn-rue-debrief") { quitterRue(); afficher("ecran-debrief"); }
  else if (t.id === "btn-autour") majAutour();
  else if (t.dataset.rueResultat) { rueResultat = t.dataset.rueResultat; majRue(); if (rueResultat !== "Absent") $("rue-bilan").focus(); }
  else if (t.id === "btn-rue-enregistrer") visiteEclair(t);
  else if (t.id === "btn-rue-position") { $("rue-adresse").value = ""; $("rue-adresse").dataset.auto = ""; remplirAdresseRue(); }
  else if (t.dataset.supprimer && $("ecran-rue").classList.contains("actif")) setTimeout(() => { rendreVisitesRue(); rendreAutour(dernierePosition()); }, 0);
  else if (t.dataset.retirerArret) { retiresTournee.add(t.dataset.retirerArret); ouvrirTournee(); }
  else if (t.id === "btn-remettre-arrets") { retiresTournee = new Set(); ouvrirTournee(); }
  else if (t.id === "btn-tournee-retour") afficher("ecran-relances");
  else if (t.dataset.adresseArret) { const z = $("edit-" + t.dataset.adresseArret); z.hidden = !z.hidden; if (!z.hidden) z.querySelector("input").focus(); }
  else if (t.dataset.validerAdresse) changerAdresse(t.dataset.validerAdresse, t);
});

["rue-nom", "rue-bilan"].forEach((id) => $(id).addEventListener("input", majRue));
$("rue-adresse").addEventListener("input", () => { $("rue-adresse").dataset.auto = "non"; majRue(); });
$("rue-adresse").addEventListener("blur", () => { $("rue-adresse").value = raccourcis($("rue-adresse").value); });

// Réglage de la zone de prospection
function majZoneReglage() { $("reglage-zone").value = zoneReglee().nom; }
$("reglage-zone").addEventListener("change", async () => {
  const nom = $("reglage-zone").value.trim();
  if (!nom) { localStorage.removeItem("zone"); majZoneReglage(); return; }
  try {
    const d = await lireJson("https://api-adresse.data.gouv.fr/search/?type=municipality&limit=1&q=" + encodeURIComponent(nom));
    const g = d.features?.[0];
    if (!g) throw new Error();
    localStorage.setItem("zone", JSON.stringify({ nom: g.properties.city || g.properties.label, lat: g.geometry.coordinates[1], lon: g.geometry.coordinates[0] }));
    // Les fiches seront replacées selon la nouvelle zone
    stock.sauver(stock.fiches().map(({ geo_verif2, ...f }) => f));
    toast("Zone : " + zoneReglee().nom);
  } catch {
    toast("Ville introuvable");
  }
  majZoneReglage();
});
majZoneReglage();

// Adresse corrigée depuis la tournée : la fiche est mise à jour et replacée sur la carte
async function changerAdresse(id, btn) {
  const adresse = raccourcis($("edit-" + id).querySelector("input").value.trim());
  if (!adresse) return toast("Tape une adresse");
  const fin = boutonEnCours(btn, "...");
  try {
    const c = await coordsDepuisAdresse(adresse).catch(() => null);
    stock.sauver(stock.fiches().map((f) => {
      if (f.id !== id) return f;
      const { lat, lon, adresse_auto, geo_verif2, ...reste } = f;
      return { ...reste, adresse, ...(c || {}), geo_verif2: adresse, modifie_le: new Date().toISOString(), a_envoyer: true };
    }));
    synchroniser();
    toast(c ? "Adresse mise à jour" : "Adresse gardée, mais introuvable sur la carte");
  } finally {
    fin();
  }
  ouvrirTournee();
}

// Fiche façon Google Maps quand on touche un point de la carte (ou un arrêt de la liste)
const ICONES_LIEU = {
  adresse: '<path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
  tel: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  contact: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  activite: '<path d="M4 9l2-5h12l2 5M4 9v11h16V9M4 9h16M9 20v-6h6v6"/>',
  suite: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  resume: '<path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h8M8 17h5"/>',
  route: '<path d="M12 2l9 9-9 9-9-9z"/><path d="M10 14v-3h4l-1.5-1.5M14 11l-1.5 1.5"/>',
  sms: '<path d="M4 5h16v11H9l-5 4z"/>',
  fiche: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  micro: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
};
const icone = (n) => `<svg viewBox="0 0 24 24">${ICONES_LIEU[n]}</svg>`;

function montrerLieu(id, num) {
  const f = stock.fiches().find((x) => x.id === id);
  if (!f) return;
  const tel = String(f.telephone || "").replace(/[^\d+]/g, "");
  const quand = rdvOuvert(f) ? `RDV ${quandRdv ? quandRdv(f) : dateFr(f.date_rdv)}` : f.date_relance && !f.relance_faite ? `Relance prévue le ${dateFr(f.date_relance)}` : "";
  const dernier = f.derniere_visite || f.modifie_le || f.cree_le;
  const infos = [
    ["adresse", f.adresse],
    ["tel", f.telephone && `<a href="tel:${tel}">${echapper(f.telephone)}</a>`, true],
    ["mail", f.email && `<a href="mailto:${echapper(f.email)}">${echapper(f.email)}</a>`, true],
    ["contact", [f.decideur, f.role].filter(Boolean).join(", ") + (f.est_decideur === "oui" ? " · décideur" : f.autre_decideur ? " · décide : " + f.autre_decideur : "")],
    ["activite", f.activite],
    ["suite", [f.prochaine_etape, dernier ? "dernier passage le " + new Date(dernier).toLocaleDateString("fr-FR") : ""].filter(Boolean).join(" · ")],
    ["resume", f.resume],
  ].filter(([, v]) => String(v || "").trim());
  const actions = [
    `<a class="action-lieu" href="https://www.google.com/maps/dir/?api=1&destination=${f.lat},${f.lon}" target="_blank" rel="noopener"><span>${icone("route")}</span>Itinéraire</a>`,
    tel ? `<a class="action-lieu" href="tel:${tel}"><span>${icone("tel")}</span>Appeler</a>` : "",
    tel && f.brouillon_relance ? `<a class="action-lieu" href="sms:${tel}&body=${encodeURIComponent(f.brouillon_relance)}"><span>${icone("sms")}</span>SMS</a>` : "",
    `<button class="action-lieu" data-modifier="${f.id}"><span>${icone("fiche")}</span>Fiche</button>`,
    `<button class="action-lieu" data-maj="${f.id}"><span>${icone("micro")}</span>Dicter</button>`,
  ].join("");
  $("fiche-lieu").innerHTML = `
    <button class="fermer-lieu" data-fermer-lieu aria-label="Fermer">×</button>
    ${f.photo ? `<img class="photo-lieu" src="${f.photo}" alt="">` : ""}
    <div class="corps-lieu">
      <h3>${num ? `<span class="num-lieu">${num}</span>` : ""}${echapper(f.etablissement || "Sans nom")}</h3>
      <div class="sous-lieu">${[f.marque, f.resultat, f.interet && f.interet !== "inconnu" ? "intérêt " + f.interet : ""].filter(Boolean).map(echapper).join(" · ")}</div>
      ${quand ? `<div class="quand-lieu">${echapper(quand)}</div>` : ""}
      <div class="actions-lieu">${actions}</div>
      <ul class="infos-lieu">${infos.map(([n, v, html]) => `<li>${icone(n)}<span>${html ? v : echapper(v)}</span></li>`).join("")}</ul>
    </div>`;
  $("fiche-lieu").hidden = false;
  document.querySelectorAll("#tournee-liste .arret").forEach((c) => c.classList.toggle("choisi", c.dataset.lieu === id));
  if (carteTournee && f.lat != null) carteTournee.panTo([f.lat, f.lon]);
}
function fermerLieu() {
  $("fiche-lieu").hidden = true;
  document.querySelectorAll("#tournee-liste .arret.choisi").forEach((c) => c.classList.remove("choisi"));
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-fermer-lieu]")) return fermerLieu();
  const carte = e.target.closest("#tournee-liste .arret[data-lieu]");
  if (carte && !e.target.closest("button, a, input")) montrerLieu(carte.dataset.lieu, +carte.dataset.num);
});

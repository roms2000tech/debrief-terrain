// Accueil façon appli de sport : tournée du jour sur la carte, chiffres du jour, record, semaine.
const jourLocal = (iso) => (iso ? new Date(iso).toLocaleDateString("sv-SE") : "");
const visitesDuJour = (fiches, jour) => fiches.filter((f) => jourLocal(f.cree_le) === jour || jourLocal(f.derniere_visite) === jour).length;

// Lundi de la semaine d'une date (AAAA-MM-JJ)
function lundiDe(d) {
  const x = new Date(d); x.setHours(12, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

function ligneAccueil(f, statut, sous, droite, sousDroite) {
  return `<div class="acc-ligne" data-ouvrir="${f.id}">
    <span class="acc-point ${statut}"></span>
    <div class="acc-texte"><b>${echapper(f.etablissement || "Sans nom")}</b><small>${echapper(sous)}</small></div>
    <em class="${statut}">${echapper(droite)}${sousDroite ? `<small>${echapper(sousDroite)}</small>` : ""}</em>
  </div>`;
}

// Mini carte : arrêts du jour déjà localisés, dans l'ordre le plus court
let carteAccueil = null;
function dessinerCarteAccueil(arrets) {
  const vide = $("acc-carte-vide");
  if (!window.L) { vide.hidden = false; vide.textContent = arrets.length ? `${arrets.length} arrêt${arrets.length > 1 ? "s" : ""} aujourd'hui` : "Aucun arrêt prévu aujourd'hui"; return; }
  if (!carteAccueil) {
    carteAccueil = L.map("acc-carte", { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false, tap: false });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(carteAccueil);
  }
  carteAccueil.eachLayer((c) => { if (!(c instanceof L.TileLayer)) carteAccueil.removeLayer(c); });
  const ordre = arrets.length > 1 ? ordonner(null, arrets) : arrets;
  const points = ordre.map((f) => [f.lat, f.lon]);
  if (points.length > 1) L.polyline(points, { color: "#fc4c02", weight: 4, opacity: 0.9 }).addTo(carteAccueil);
  ordre.forEach((f, k) => L.marker([f.lat, f.lon], { interactive: false, icon: L.divIcon({ className: "acc-num" + (rdvOuvert(f) ? " st-rdv" : ""), html: String(k + 1), iconSize: [26, 26] }) }).addTo(carteAccueil));
  vide.hidden = !!points.length;
  vide.textContent = points.length ? "" : "Aucun arrêt localisé aujourd'hui";
  setTimeout(() => {
    carteAccueil.invalidateSize();
    if (points.length) carteAccueil.fitBounds(points, { padding: [34, 34], maxZoom: 15 });
    else { const z = centreZone(); carteAccueil.setView([z.lat, z.lon], 13); }
  }, 30);
}

function rendreAccueil() {
  if (!$("ecran-accueil")) return;
  const auj = aujourdhui();
  const marque = marqueActive();
  const fiches = stock.fiches().filter((f) => marqueDe(f) === marque);
  const vues = fiches.filter((f) => duJour(f.cree_le) || duJour(f.derniere_visite));
  const rdvJour = rdvAVenir().filter((f) => marqueDe(f) === marque && f.date_rdv <= auj);
  const relJour = relancesOuvertes().filter((f) => marqueDe(f) === marque && f.date_relance <= auj && !rdvOuvert(f));

  const heure = new Date().getHours();
  const moment = heure < 12 ? "matinée" : heure < 18 ? "après-midi" : "soirée";
  $("acc-titre").textContent = `${(typeof zoneReglee === "function" ? zoneReglee().nom : "") || "Ta journée"}, ${moment}`;
  const date = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  $("acc-marque").innerHTML = `${date.charAt(0).toUpperCase() + date.slice(1)} · <b>${echapper(marque)}</b><svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg>`;
  $("acc-visites").innerHTML = `${vues.length}<span> / ${OBJECTIF_JOUR}</span>`;
  $("acc-rdv").textContent = vues.filter((f) => f.resultat === "RDV obtenu" || f.resultat === "Signé").length;
  $("acc-relancer").textContent = relJour.length;

  // Semaine en cours (lundi → dimanche) et record des semaines passées
  const lundi = lundiDe(new Date());
  const jours = [...Array(7)].map((_, k) => { const d = new Date(lundi); d.setDate(d.getDate() + k); return d.toLocaleDateString("sv-SE"); });
  const parJour = jours.map((j) => visitesDuJour(fiches, j));
  const total = parJour.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...parJour);
  $("acc-barres").innerHTML = parJour.map((n, k) => `<i class="${jours[k] === auj ? "auj" : ""}" style="height:${Math.round((n / max) * 100)}%" title="${n} visites"></i>`).join("");
  $("acc-semaine-total").textContent = `${total} visite${total > 1 ? "s" : ""}`;
  const semaines = {};
  fiches.forEach((f) => [...new Set([jourLocal(f.cree_le), jourLocal(f.derniere_visite)].filter(Boolean))].forEach((j) => {
    const cle = lundiDe(j + "T12:00:00").toLocaleDateString("sv-SE");
    semaines[cle] = (semaines[cle] || 0) + 1;
  }));
  delete semaines[lundi.toLocaleDateString("sv-SE")];
  const record = Math.max(0, ...Object.values(semaines));
  $("acc-record").innerHTML = !record
    ? `<span>OBJECTIF</span> ${OBJECTIF_JOUR} visites par jour`
    : total > record ? `<span>RECORD</span> Record battu : ${total} visites cette semaine` : `<span>RECORD</span> Meilleure semaine : ${record} visites`;

  // Liste du jour : RDV, relances dues, puis visites faites aujourd'hui
  const vus = new Set();
  const lignes = [];
  rdvJour.forEach((f) => {
    vus.add(f.id);
    const passe = f.date_rdv < auj;
    lignes.push(ligneAccueil(f, "st-rdv", ["RDV", f.decideur].filter(Boolean).join(" · "), f.heure_rdv && !passe ? heureFr(f.heure_rdv) : "RDV", passe ? "à faire le point" : "aujourd'hui"));
  });
  relJour.sort((a, b) => a.date_relance.localeCompare(b.date_relance)).forEach((f) => {
    vus.add(f.id);
    lignes.push(ligneAccueil(f, "st-relance", f.prochaine_etape || "Relance", "À relancer", f.date_relance < auj ? "en retard" : "aujourd'hui"));
  });
  vues.filter((f) => !vus.has(f.id))
    .sort((a, b) => (b.derniere_visite || b.cree_le || "").localeCompare(a.derniere_visite || a.cree_le || "")).forEach((f) => {
      const quand = new Date(f.derniere_visite || f.cree_le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
      lignes.push(ligneAccueil(f, CLASSE_STATUT[f.resultat] || "", `${f.visite_rue ? "Mode rue" : "Débrief"} · ${quand}`, f.resultat || "Visite", f.interet || ""));
    });
  $("acc-liste").innerHTML = lignes.length ? lignes.slice(0, 8).join("") : `<p class="acc-vide">Rien pour l'instant. Appuie sur Débriefer après ta première porte.</p>`;

  dessinerCarteAccueil([...rdvJour, ...relJour].filter((f) => f.lat != null));
}

document.querySelectorAll("[data-acc]").forEach((b) => b.addEventListener("click", () => {
  cleMenu = b.dataset.acc;
  ACTIONS_MENU[b.dataset.acc]();
  marquerMenu(document.querySelector(".ecran.actif")?.id);
}));
$("acc-marque").addEventListener("click", () => { stock.regler("marque", MARQUES.find((m) => m !== marqueActive())); majMarque(); });
$("acc-carte").addEventListener("click", () => { cleMenu = "tournee"; ouvrirTournee(); });
$("acc-tout").addEventListener("click", () => ACTIONS_MENU.relances());

document.body.classList.add("sur-accueil");
// Leaflet se charge en différé : on attend qu'il soit là pour dessiner la carte
if (window.L) rendreAccueil(); else window.addEventListener("load", rendreAccueil);

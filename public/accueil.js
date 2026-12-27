// Accueil façon néobanque : chiffre du jour en grand, 4 actions rondes, liste du jour.
const jourLocal = (iso) => (iso ? new Date(iso).toLocaleDateString("sv-SE") : "");
const initialesDe = (nom) => (String(nom || "?").replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).slice(0, 2).map((m) => m[0]).join("") || "?").toUpperCase();

// Série : jours de prospection d'affilée (samedi et dimanche sans visite ne cassent pas la série)
function serieJours(fiches) {
  const jours = new Set();
  fiches.forEach((f) => [f.cree_le, f.derniere_visite, f.visite_rue].forEach((d) => d && jours.add(jourLocal(d))));
  const d = new Date();
  if (!jours.has(d.toLocaleDateString("sv-SE"))) d.setDate(d.getDate() - 1);
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const cle = d.toLocaleDateString("sv-SE");
    if (jours.has(cle)) n++;
    else if (d.getDay() !== 0 && d.getDay() !== 6) break;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

function ligneAccueil(f, statut, sous, droite, sousDroite) {
  return `<div class="acc-ligne" data-ouvrir="${f.id}">
    <span class="acc-ini ${statut}">${echapper(initialesDe(f.etablissement))}</span>
    <div class="acc-texte"><b>${echapper(f.etablissement || "Sans nom")}</b><small>${echapper(sous)}</small></div>
    <em class="${statut}">${echapper(droite)}${sousDroite ? `<small>${echapper(sousDroite)}</small>` : ""}</em>
  </div>`;
}

function rendreAccueil() {
  if (!$("ecran-accueil")) return;
  const auj = aujourdhui();
  const marque = marqueActive();
  const fiches = stock.fiches().filter((f) => marqueDe(f) === marque);
  const vues = fiches.filter((f) => duJour(f.cree_le) || duJour(f.derniere_visite));
  const serie = serieJours(fiches);

  $("acc-marque").innerHTML = `${echapper(marque)} · Aujourd'hui <svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg>`;
  $("acc-chiffre").innerHTML = `${vues.length}<span> visite${vues.length > 1 ? "s" : ""}</span>`;
  const reste = Math.max(0, OBJECTIF_JOUR - vues.length);
  $("acc-objectif").textContent = (reste ? `Objectif ${OBJECTIF_JOUR} · encore ${reste}` : "Objectif atteint") + (serie > 1 ? ` · série de ${serie} jours` : "");
  $("acc-points").innerHTML = MARQUES.map((m) => `<i class="${m === marque ? "on" : ""}"></i>`).join("");

  // Liste du jour : RDV, relances dues, puis visites faites aujourd'hui
  const vus = new Set();
  const lignes = [];
  rdvAVenir().filter((f) => marqueDe(f) === marque && f.date_rdv <= auj).forEach((f) => {
    vus.add(f.id);
    const passe = f.date_rdv < auj;
    lignes.push(ligneAccueil(f, "st-rdv", ["RDV", f.decideur].filter(Boolean).join(" · "), f.heure_rdv && !passe ? heureFr(f.heure_rdv) : "RDV", passe ? "à faire le point" : "aujourd'hui"));
  });
  relancesOuvertes().filter((f) => marqueDe(f) === marque && f.date_relance <= auj && !vus.has(f.id))
    .sort((a, b) => a.date_relance.localeCompare(b.date_relance)).forEach((f) => {
      vus.add(f.id);
      lignes.push(ligneAccueil(f, "st-relance", f.prochaine_etape || "Relance", "À relancer", f.date_relance < auj ? "en retard" : "aujourd'hui"));
    });
  vues.filter((f) => !vus.has(f.id))
    .sort((a, b) => (b.derniere_visite || b.cree_le || "").localeCompare(a.derniere_visite || a.cree_le || "")).forEach((f) => {
      const quand = new Date(f.derniere_visite || f.cree_le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
      lignes.push(ligneAccueil(f, CLASSE_STATUT[f.resultat] || "", `${f.visite_rue ? "Mode rue" : "Débrief"} · ${quand}`, f.resultat || "Visite", f.interet || ""));
    });
  $("acc-liste").innerHTML = lignes.length
    ? lignes.slice(0, 8).join("")
    : `<p class="acc-vide">Rien pour l'instant. Appuie sur Débriefer après ta première porte.</p>`;
}

document.querySelectorAll("[data-acc]").forEach((b) => b.addEventListener("click", () => {
  cleMenu = b.dataset.acc;
  ACTIONS_MENU[b.dataset.acc]();
  marquerMenu(document.querySelector(".ecran.actif")?.id);
}));
$("acc-marque").addEventListener("click", () => {
  stock.regler("marque", MARQUES.find((m) => m !== marqueActive()));
  majMarque();
});
$("acc-recherche").addEventListener("click", () => { afficher("ecran-historique"); $("recherche").focus(); });
$("acc-stats").addEventListener("click", () => afficher("ecran-bilan"));
$("acc-tout").addEventListener("click", () => ACTIONS_MENU.relances());

document.body.classList.add("sur-accueil");
majMarque();

// Mise à jour d'un prospect existant, à la voix ou au texte, sans ouvrir sa fiche.
// « J'ai relancé Okaro, il veut un devis, je le rappelle jeudi » → l'IA trouve le prospect
// et les changements, l'appli les montre, tu valides, la fiche est modifiée.

let modeActuel = "nouveau";
let cibleMaj = null; // id du prospect choisi depuis une carte « Dicter la suite »
let majEnCours = null; // { id, maj } en attente de validation

const modeMaj = () => modeActuel === "maj";

function choisirMode(mode, cible = null) {
  modeActuel = mode;
  cibleMaj = mode === "maj" ? cible : null;
  document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("actif", b.dataset.mode === mode));
  const f = cibleMaj && stock.fiches().find((x) => x.id === cibleMaj);
  $("hero-titre").textContent = mode === "maj" ? (f ? "Dis ce qui a changé." : "Mettre à jour un prospect") : "Raconte. On remplit le reste.";
  $("hero-aide").textContent = mode === "maj"
    ? (f ? "Relance, RDV, devis, nouvelle info : dis-le, la fiche se met à jour." : "Choisis le prospect, puis dis ce qui a changé.")
    : "30 secondes au micro : qui, besoin, objection, offre, suite. L'IA crée la fiche et programme la relance.";
  $("cible-maj").hidden = !f;
  $("cible-maj").innerHTML = f ? `<span>Mise à jour de <b>${echapper(f.etablissement || "ce prospect")}</b></span><span class="cible-actions"><button type="button" class="cible-modifier" data-modifier="${f.id}">Modifier la fiche</button><button type="button" data-cible-retirer>changer</button></span>` : "";
  // Sans prospect choisi : recherche + derniers prospects
  $("choix-prospect").hidden = !(mode === "maj" && !f);
  // Tant qu'aucun prospect n'est choisi : ni micro ni zone de texte
  $("ecran-debrief").classList.toggle("attente-choix", mode === "maj" && !f);
  $("ecran-debrief").classList.toggle("mode-maj", mode === "maj");
  // Liste toujours affichée sous la recherche (pas de menu flottant qui bouge sur téléphone)
  if (mode === "maj" && !f) { $("cherche-prospect").value = ""; rendreChoixProspect(); ouvrirCombo(true); }
  $("btn-analyser").textContent = mode === "maj" ? "Mettre à jour" : "Remplir la fiche";
  // Champs propres à un nouveau prospect : cachés en mode mise à jour
  [...document.querySelectorAll(".choix-marque:not(.filtre), #btn-mode-rue, #bilan-jour, .pense"), $("photo").closest(".ligne")].forEach((el) => el && (el.hidden = mode === "maj"));
}
document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => choisirMode(b.dataset.mode)));

// Choisir le prospect à mettre à jour : liste déroulante filtrée par ce que tu tapes.
// Touche une ligne = dicter la suite pour ce prospect, crayon = modifier la fiche.
function ouvrirCombo(ouvert) {
  if ($("ecran-debrief").classList.contains("attente-choix")) ouvert = true;
  $("liste-choix-prospect").hidden = !ouvert;
  $("cherche-prospect").setAttribute("aria-expanded", String(ouvert));
  $("choix-prospect").classList.toggle("ouvert", ouvert);
}
function rendreChoixProspect() {
  const q = $("cherche-prospect").value.trim();
  const tous = stock.fiches().slice().sort((a, b) => (b.modifie_le || b.cree_le || "").localeCompare(a.modifie_le || a.cree_le || ""));
  const liste = q ? tous.filter((f) => correspond(f, q)).slice(0, 8) : tous.slice(0, 8);
  const titre = q ? (liste.length ? "" : "Aucun prospect trouvé") : tous.length ? "Derniers prospects" : "Aucune fiche pour l'instant";
  $("liste-choix-prospect").innerHTML = (titre ? `<p class="combo-titre">${titre}</p>` : "") + liste.map((f) => `<div class="ligne-prospect" role="option" data-choisir="${f.id}">
      <div class="lp-texte"><b>${echapper(f.etablissement || "Sans nom")}</b><span>${echapper([marqueDe(f), f.resultat, f.decideur, f.adresse].filter(Boolean).join(" · "))}</span></div>
      <button type="button" class="lp-modifier" data-modifier="${f.id}" aria-label="Modifier la fiche"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4"/></svg></button>
    </div>`).join("");
}
$("cherche-prospect").addEventListener("input", () => { rendreChoixProspect(); ouvrirCombo(true); });
$("cherche-prospect").addEventListener("focus", () => {
  rendreChoixProspect(); ouvrirCombo(true);
  // Sur téléphone : le champ remonte en haut de l'écran, la liste reste juste dessous, au-dessus du clavier
  if (innerWidth < 1000) setTimeout(() => window.scrollTo({ top: $("choix-prospect").getBoundingClientRect().top + scrollY - 76, behavior: "smooth" }), 250);
});
$("cherche-prospect").addEventListener("keydown", (e) => {
  if (e.key === "Escape") ouvrirCombo(false);
  if (e.key === "Enter") { e.preventDefault(); const premier = $("liste-choix-prospect").querySelector("[data-choisir]"); if (premier) premier.click(); }
});
$("combo-ouvrir").addEventListener("click", () => {
  const ouvert = $("liste-choix-prospect").hidden;
  if (ouvert) rendreChoixProspect();
  ouvrirCombo(ouvert);
});
document.addEventListener("click", (e) => {
  if (!e.target.closest("#choix-prospect")) ouvrirCombo(false);
  const t = e.target.closest("[data-choisir]");
  if (!t || e.target.closest("[data-modifier]")) return;
  ouvrirCombo(false);
  choisirMode("maj", t.dataset.choisir);
});

// Version courte des prospects envoyée à l'IA pour qu'elle trouve le bon
function listeProspects() {
  return stock.fiches()
    .filter((f) => f.etablissement)
    .sort((a, b) => (b.modifie_le || b.cree_le || "").localeCompare(a.modifie_le || a.cree_le || ""))
    .map((f) => ({ id: f.id, etablissement: f.etablissement, marque: marqueDe(f), activite: f.activite, adresse: f.adresse, decideur: f.decideur, telephone: f.telephone, resultat: f.resultat, prochaine_etape: f.prochaine_etape }));
}
function ficheCompacte(f) {
  const { photo, a_envoyer, exporte, suivi, debrief, confirmation_auto, suggestions, ...reste } = f;
  return { ...reste, contexte: String(f.contexte || "").slice(-1500) };
}

async function lancerMaj() {
  const texte = $("texte").value.trim();
  if (!texte) return toast("Dis ou tape ce qui a changé");
  if (!navigator.onLine) return toast("Il faut du réseau pour la mise à jour");
  const cible = cibleMaj && stock.fiches().find((f) => f.id === cibleMaj);
  const fin = boutonEnCours($("btn-analyser"), "Je cherche le prospect...");
  try {
    const dicte = localStorage.getItem("brouillon-dicte") === "1";
    const d = await api("/api/maj", {
      texte, dicte, aujourdhui: aujourdhui(), prenom: stock.reglage("prenom"),
      ...(cible ? { cible: ficheCompacte(cible) } : { prospects: listeProspects() }),
    });
    majEnCours = { id: cible ? cible.id : d.maj.prospect_id, maj: d.maj, texte };
    montrerMaj();
  } catch (err) {
    $("etat-analyse").textContent = "Échec : " + err.message;
  } finally {
    fin();
  }
}

const LIBELLES = {
  etablissement: "Nom", activite: "Activité", adresse: "Adresse", decideur: "Contact", role: "Fonction",
  telephone: "Téléphone", email: "Email", besoin: "Besoin", fournisseur_actuel: "Fournisseur actuel",
  budget: "Budget", delai_decision: "Délai de décision", offre: "Offre", objection: "Objections",
  interet: "Intérêt", prochaine_etape: "Prochaine étape", date_relance: "Prochaine relance",
  date_rdv: "Date du RDV", heure_rdv: "Heure du RDV", brouillon_relance: "Message prêt", resultat: "Résultat",
};
const ACTIONS = {
  relance_faite: "Relance faite", devis_envoye: "Devis envoyé", rdv_obtenu: "Rendez-vous obtenu", rdv_reporte: "RDV reporté",
  rdv_fait: "Rendez-vous fait", signe: "Client signé", perdu: "Perdu", modification: "Infos modifiées",
};
const affichage = (cle, v) => (!v ? "vide" : cle.startsWith("date_") ? dateFr(v) : cle === "heure_rdv" ? heureFr(v) : v);

// Calcule la fiche après mise à jour (sans l'enregistrer)
function appliquerMaj(f, m) {
  const maintenant = new Date().toISOString();
  const maj = { ...f, modifie_le: maintenant, a_envoyer: true, a_verifier: false };
  for (const [cle, v] of Object.entries(m.champs || {})) if (String(v || "").trim()) maj[cle] = String(v).trim();
  const nouvelleRelance = !!(m.champs?.date_relance || "").trim();
  switch (m.action) {
    case "relance_faite":
      maj.relance_faite_le = maintenant;
      maj.relance_faite = !nouvelleRelance;
      if (maj.resultat === "Absent" || maj.resultat === "Non précisé") maj.resultat = "À rappeler";
      break;
    case "devis_envoye":
      maj.resultat = "À rappeler";
      if (!m.champs?.prochaine_etape) maj.prochaine_etape = "Relancer pour le devis";
      if (!nouvelleRelance) maj.date_relance = plusJours(7);
      maj.relance_faite = false;
      break;
    case "rdv_obtenu":
    case "rdv_reporte":
      maj.resultat = "RDV obtenu";
      maj.interet = "chaud";
      maj.rdv_fait = false;
      appliquerRdv(maj);
      break;
    case "rdv_fait":
      maj.rdv_fait = true;
      maj.rdv_fait_le = maintenant;
      maj.relance_faite = !nouvelleRelance;
      break;
    case "signe":
      Object.assign(maj, { resultat: "Signé", interet: "chaud", prochaine_etape: m.champs?.prochaine_etape || "Client signé", date_relance: "", relance_faite: true, rdv_fait: true });
      break;
    case "perdu":
      Object.assign(maj, { resultat: "Pas intéressé", interet: "froid", prochaine_etape: "Perdu", date_relance: "", relance_faite: true, rdv_fait: true });
      break;
    default:
      if (nouvelleRelance) maj.relance_faite = false;
      if (m.champs?.date_rdv || m.champs?.heure_rdv) { maj.rdv_fait = false; appliquerRdv(maj); }
  }
  if (rdvOuvert(maj)) appliquerRdv(maj);
  const ajout = String(m.contexte_ajout || "").trim();
  if (ajout) maj.contexte = [f.contexte || f.debrief, `Mise à jour du ${new Date().toLocaleDateString("fr-FR")} :\n${ajout}`].filter(Boolean).join("\n\n---\n\n");
  maj.suivi = [...(f.suivi || []), { le: maintenant, action: m.resume || ACTIONS[m.action] || "Mise à jour" }];
  return maj;
}

function montrerMaj() {
  const { id, maj: m } = majEnCours;
  const f = stock.fiches().find((x) => x.id === id);
  // Liste pour corriger le prospect
  $("maj-choix").innerHTML = `<option value="">${f ? "Garder " + echapper(f.etablissement) : "Choisis le prospect"}</option>` +
    listeProspects().map((p) => `<option value="${p.id}" ${p.id === id ? "selected" : ""}>${echapper(p.etablissement)} · ${echapper(p.marque)}${p.adresse ? " · " + echapper(p.adresse).slice(0, 30) : ""}</option>`).join("");
  if (!f) {
    $("maj-certitude").textContent = "Je n'ai pas trouvé ce prospect.";
    $("maj-titre").textContent = "Quel prospect ?";
    $("maj-resume").textContent = m.resume || "";
    $("maj-changements").innerHTML = "";
    $("btn-maj-valider").disabled = true;
    $("btn-maj-fiche").hidden = true;
    afficher("ecran-maj");
    return;
  }
  const apres = appliquerMaj(f, m);
  const lignes = [];
  lignes.push([ "Action", "", ACTIONS[m.action] || m.action ]);
  for (const cle of Object.keys(LIBELLES)) {
    if (cle === "brouillon_relance" && m.action === "modification") continue;
    if (String(apres[cle] || "") !== String(f[cle] || "")) lignes.push([LIBELLES[cle], affichage(cle, f[cle]), affichage(cle, apres[cle])]);
  }
  if (rdvOuvert(f) && !rdvOuvert(apres) && m.action !== "rdv_reporte") lignes.push(["Rendez-vous", quandRdv(f), "fait"]);
  if (f.date_relance && !f.relance_faite && apres.relance_faite) lignes.push(["Relance du " + dateFr(f.date_relance), "à faire", "faite"]);
  if (m.contexte_ajout) lignes.push(["Ajouté au contexte", "", m.contexte_ajout]);
  $("maj-certitude").textContent = m.certitude === "haute" ? "" : "Vérifie que c'est le bon prospect.";
  $("maj-titre").textContent = f.etablissement || "Prospect";
  $("maj-resume").textContent = m.resume || "";
  $("maj-changements").innerHTML = lignes.map(([lib, avant, apresV]) => `<div class="maj-ligne"><div class="lib">${echapper(lib)}</div>${avant && avant !== "vide" ? `<div class="avant">${echapper(avant)}</div>` : ""}<div class="apres">${echapper(apresV)}</div></div>`).join("");
  $("btn-maj-valider").disabled = false;
  $("btn-maj-fiche").hidden = false;
  afficher("ecran-maj");
}

$("maj-choix").addEventListener("change", (e) => {
  if (!e.target.value || !majEnCours) return;
  majEnCours.id = e.target.value;
  montrerMaj();
});

function enregistrerMaj() {
  const f = stock.fiches().find((x) => x.id === majEnCours?.id);
  if (!f) return null;
  const apres = appliquerMaj(f, majEnCours.maj);
  stock.sauver(stock.fiches().map((x) => (x.id === f.id ? apres : x)));
  return apres;
}
function finirMaj() {
  majEnCours = null;
  viderDebrief();
  choisirMode("nouveau");
  majPastille();
  synchroniser();
}

$("btn-maj-valider").addEventListener("click", () => {
  const apres = enregistrerMaj();
  if (!apres) return;
  toast(`${apres.etablissement || "Fiche"} mise à jour`);
  finirMaj();
  afficher("ecran-relances");
});
// Voir et retoucher la fiche avec les changements déjà appliqués
$("btn-maj-fiche").addEventListener("click", () => {
  const apres = enregistrerMaj();
  if (!apres) return;
  finirMaj();
  ouvrirFiche(apres.id);
});
$("btn-maj-annuler").addEventListener("click", () => {
  majEnCours = null;
  afficher("ecran-debrief");
});

// Bouton « Dicter la suite » sur les cartes : mode mise à jour, prospect déjà choisi
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-maj], [data-cible-retirer]");
  if (!b) return;
  e.stopPropagation();
  if (b.dataset.cibleRetirer !== undefined) return choisirMode("maj");
  choisirMode("maj", b.dataset.maj);
  afficher("ecran-debrief");
  setTimeout(() => $("btn-micro").scrollIntoView({ block: "center", behavior: "smooth" }), 50);
}, true);

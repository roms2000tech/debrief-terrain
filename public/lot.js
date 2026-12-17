// Plusieurs prospects dans un même débrief (ex : notes de fin de journée).
// L'IA découpe le texte, remplit une fiche par prospect, puis on enregistre tout d'un coup
// ou on vérifie les fiches une par une.
let lotCourant = localStorage.getItem("lot-courant") || null;
const enAnalyse = new Map();

async function decouperTexte(texte) {
  try { return (await api("/api/decouper", { texte })).prospects; } catch { return null; }
}

async function lancerLot(prospects, dicte) {
  lotCourant = nouvelId();
  localStorage.setItem("lot-courant", lotCourant);
  const marque = marqueActive();
  enAnalyse.clear();
  const morceaux = prospects.map((p, i) => {
    const m = { cle: lotCourant + "-" + i, nom: p.nom || `Prospect ${i + 1}`, texte: p.texte, marque, dicte, etat: "analyse" };
    enAnalyse.set(m.cle, m);
    return m;
  });
  afficher("ecran-lot");
  rendreLot();
  // 3 analyses en même temps
  let i = 0;
  const suivant = async () => { while (i < morceaux.length) await analyserMorceau(morceaux[i++]); };
  await Promise.all([suivant(), suivant(), suivant()]);
  rendreLot();
}

async function analyserMorceau(m) {
  m.etat = "analyse";
  rendreLot();
  try {
    const data = await api("/api/extract", { texte: m.texte, aujourdhui: aujourdhui(), prenom: stock.reglage("prenom"), dicte: m.dicte });
    const b = { ...data.fiche, contexte: data.fiche.contexte || m.texte, marque: m.marque, debrief: m.texte, photo: null, id_brouillon: nouvelId(), brouillon_le: new Date().toISOString(), lot: lotCourant };
    enAnalyse.delete(m.cle);
    brouillons.ecrire([b, ...brouillons.lire()]);
    // Adresse retrouvée par le nom du commerce, sans faire attendre
    if (typeof localiser === "function") localiser(b, null).then(() => {
      if (!b.adresse) return;
      brouillons.ecrire(brouillons.lire().map((x) => (x.id_brouillon === b.id_brouillon && !x.adresse ? { ...x, adresse: b.adresse, lat: b.lat, lon: b.lon, adresse_auto: b.adresse_auto } : x)));
    });
  } catch (e) {
    m.etat = "echec";
    m.erreur = e.message || "Échec";
  }
  majBrouillons();
}

const ficheDuLot = () => brouillons.lire().filter((b) => b.lot && b.lot === lotCourant);
// Une fiche ne part pas avec « Tout enregistrer » si elle demande un coup d'œil
function aVerifier(b) {
  if (trouverDoublon(b)) return "Déjà dans tes fiches : ouvre-la pour fusionner";
  if (b.resultat === "RDV obtenu" && !b.date_rdv) return "Date du RDV à compléter";
  if (!String(b.etablissement || "").trim()) return "Nom à compléter";
  return "";
}

function rendreLot() {
  if (!$("ecran-lot")) return;
  const fiches = ficheDuLot();
  const attente = [...enAnalyse.values()];
  const enCours = attente.some((m) => m.etat === "analyse");
  const total = fiches.length + attente.length;
  $("lot-titre").innerHTML = total ? `${total} prospect${total > 1 ? "s" : ""} <span class="or">d'un coup</span>` : `C'est <span class="or">enregistré</span>`;
  const prets = fiches.filter((b) => !aVerifier(b));
  $("lot-aide").textContent = enCours ? "Les fiches se remplissent, une par prospect..."
    : total ? "Enregistre tout d'un coup, ou ouvre une fiche pour la vérifier."
    : "Tes fiches sont dans Agenda et Fiches prospects.";
  $("lot-liste").innerHTML =
    attente.map((m) => `<div class="carte lot-carte">
      <h3>${echapper(m.nom)}</h3>
      ${m.etat === "analyse"
        ? `<div class="lot-etat"><span class="charge"></span>La fiche se remplit...</div>`
        : `<div class="meta">Analyse impossible (${echapper(m.erreur)}).</div><div class="actions" style="margin-top:8px"><button data-lot-reessayer="${m.cle}">Réessayer</button></div>`}
    </div>`).join("") +
    fiches.map((b) => {
      const note = aVerifier(b);
      return `<div class="carte lot-carte">
        <h3>${echapper(b.etablissement || "Sans nom")}</h3>
        ${b.resultat ? `<span class="tag">${echapper(b.resultat)}</span>` : ""}${note ? `<span class="tag tag-verifier">${echapper(note)}</span>` : ""}
        <div class="meta">${echapper(b.resume || "")}</div>
        <div class="actions" style="margin-top:8px"><button data-reprendre="${b.id_brouillon}">${note ? "Compléter" : "Vérifier"}</button><button data-suppr-brouillon="${b.id_brouillon}">Retirer</button></div>
      </div>`;
    }).join("");
  $("btn-lot-tout").hidden = !prets.length;
  $("btn-lot-tout").textContent = prets.length > 1 ? `Enregistrer les ${prets.length} fiches` : "Enregistrer la fiche";
  $("btn-lot-fin").textContent = total ? "Plus tard (gardées dans les brouillons)" : "Nouveau débrief";
}

async function enregistrerTout() {
  const prets = ficheDuLot().filter((b) => !aVerifier(b));
  if (!prets.length) return;
  const fin = boutonEnCours($("btn-lot-tout"), "Enregistrement...");
  let n = 0;
  for (const b of prets) {
    if (aVerifier(b)) continue; // doublon apparu avec une fiche du même lot
    const f = { ...b, id: nouvelId(), cree_le: new Date().toISOString(), relance_faite: false, a_envoyer: true };
    ["suggestions", "id_brouillon", "brouillon_le", "lot", "champs_tapes"].forEach((k) => delete f[k]);
    appliquerRdv(f);
    stock.sauver([f, ...stock.fiches()]);
    brouillons.ecrire(brouillons.lire().filter((x) => x.id_brouillon !== b.id_brouillon));
    n++;
  }
  majBrouillons();
  majPastille();
  const envoye = await synchroniser();
  fin();
  toast(`${n} fiche${n > 1 ? "s" : ""} enregistrée${n > 1 ? "s" : ""}${envoye ? " et sauvegardée" + (n > 1 ? "s" : "") : ""}`);
  rendreLot();
  if (!ficheDuLot().length && !enAnalyse.size) afficher("ecran-relances");
}

// Après la validation d'une fiche du lot : retour à la liste s'il en reste
function ecranApresLot(lot) {
  return lot && lot === lotCourant && (ficheDuLot().length || enAnalyse.size) ? "ecran-lot" : "ecran-relances";
}

$("btn-lot-tout").addEventListener("click", enregistrerTout);
$("btn-lot-fin").addEventListener("click", () => { if (typeof choisirMode === "function") choisirMode("nouveau"); afficher("ecran-debrief"); });
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-lot-reessayer]");
  if (!t) return;
  const m = enAnalyse.get(t.dataset.lotReessayer);
  if (m) analyserMorceau(m).then(rendreLot);
});

// Menu à gauche, rangé par rubriques (Terrain, Suivi, Outils).
// Téléphone : s'ouvre avec le bouton ☰. Ordinateur : toujours visible.
let cleMenu = "accueil";

function ouvrirMenu(ouvert) {
  document.body.classList.toggle("menu-ouvert", ouvert);
  $("voile-menu").hidden = !ouvert;
}
$("btn-menu").addEventListener("click", () => ouvrirMenu(!document.body.classList.contains("menu-ouvert")));
$("voile-menu").addEventListener("click", () => ouvrirMenu(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") ouvrirMenu(false); });

// Met en avant l'entrée qui correspond à l'écran affiché
function marquerMenu(idEcran) {
  const boutons = [...document.querySelectorAll("#menu [data-menu]")];
  const courant = boutons.find((b) => b.dataset.menu === cleMenu);
  if (!courant || courant.dataset.ecran !== idEcran) {
    const premier = boutons.find((b) => b.dataset.ecran === idEcran);
    if (idEcran === "ecran-debrief") cleMenu = typeof modeMaj === "function" && modeMaj() ? "maj" : "nouveau";
    else if (idEcran === "ecran-rue") cleMenu = "rue";
    else if (idEcran === "ecran-tournee") cleMenu = "tournee";
    else if (premier) cleMenu = premier.dataset.menu;
  }
  boutons.forEach((b) => b.classList.toggle("actif", b.dataset.menu === cleMenu));
}

const ACTIONS_MENU = {
  accueil: () => afficher("ecran-accueil"),
  nouveau: () => { choisirMode("nouveau"); afficher("ecran-debrief"); },
  maj: () => { choisirMode("maj"); afficher("ecran-debrief"); },
  rue: () => ouvrirRue(),
  tournee: () => ouvrirTournee(),
  rdv: () => { afficher("ecran-relances"); $("liste-rdv").previousElementSibling.scrollIntoView({ block: "start" }); window.scrollBy(0, -80); },
  relances: () => { afficher("ecran-relances"); $("liste-relances").previousElementSibling.previousElementSibling.scrollIntoView({ block: "start" }); window.scrollBy(0, -80); },
  fiches: () => afficher("ecran-historique"),
  bilan: () => afficher("ecran-bilan"),
  objections: () => afficher("ecran-objections"),
  reglages: () => afficher("ecran-reglages"),
};
document.querySelectorAll("#menu [data-menu]").forEach((b) => b.addEventListener("click", () => {
  if (typeof quitterRue === "function" && b.dataset.menu !== "rue") quitterRue();
  if (b.dataset.menu === "objections" && typeof rendreObjections === "function") { objectionEnEdition = null; rendreObjections(); }
  cleMenu = b.dataset.menu;
  ACTIONS_MENU[b.dataset.menu]();
  marquerMenu(document.querySelector(".ecran.actif")?.id);
  ouvrirMenu(false);
}));
marquerMenu("ecran-accueil");

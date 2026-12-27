// Mode jour / nuit / auto (suit le téléphone). Gardé dans localStorage "theme".
const requeteSombre = matchMedia("(prefers-color-scheme: dark)");
const themeChoisi = () => localStorage.getItem("theme") || "jour";
function appliquerTheme() {
  const t = themeChoisi();
  const nuit = t === "nuit" || (t === "auto" && requeteSombre.matches);
  document.documentElement.classList.toggle("nuit", nuit);
  document.querySelector('meta[name="theme-color"]').content = nuit ? "#000000" : "#ffffff";
  document.querySelectorAll("[data-theme]").forEach((b) => b.classList.toggle("actif", b.dataset.theme === t));
  $("btn-theme-texte").textContent = nuit ? "Mode jour" : "Mode nuit";
}
function choisirTheme(t) { localStorage.setItem("theme", t); appliquerTheme(); }
document.querySelectorAll("[data-theme]").forEach((b) => b.addEventListener("click", () => choisirTheme(b.dataset.theme)));
$("btn-theme").addEventListener("click", () => choisirTheme(document.documentElement.classList.contains("nuit") ? "jour" : "nuit"));
requeteSombre.addEventListener("change", appliquerTheme);
appliquerTheme();

// Icône de l'écran d'accueil : on prépare le lien à rouvrir dans Safari pour réinstaller avec l'autre icône
const iconeActuelle = () => localStorage.getItem("icone") || "clair";
let iconeVoulue = iconeActuelle();
function majChoixIcone() {
  document.querySelectorAll("[data-icone]").forEach((b) => b.classList.toggle("actif", b.dataset.icone === iconeVoulue));
  $("etapes-icone").hidden = iconeVoulue === iconeActuelle();
  $("lien-icone-texte").value = `${location.origin}/?icone=${iconeVoulue}`;
}
document.querySelectorAll("[data-icone]").forEach((b) => b.addEventListener("click", () => { iconeVoulue = b.dataset.icone; majChoixIcone(); }));
$("lien-icone-texte").addEventListener("focus", (e) => e.target.select());
$("btn-copier-icone").addEventListener("click", async () => {
  const lien = `${location.origin}/?icone=${iconeVoulue}`;
  try { await navigator.clipboard.writeText(lien); toast("Lien copié, colle-le dans Safari"); }
  catch { prompt("Copie ce lien :", lien); }
});
majChoixIcone();

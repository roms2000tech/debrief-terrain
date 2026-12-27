// Mode jour / nuit / auto (suit le téléphone). Gardé dans localStorage "theme".
const requeteSombre = matchMedia("(prefers-color-scheme: dark)");
const themeChoisi = () => localStorage.getItem("theme") || "jour";
function appliquerTheme() {
  const t = themeChoisi();
  const nuit = t === "nuit" || (t === "auto" && requeteSombre.matches);
  document.documentElement.classList.toggle("nuit", nuit);
  document.querySelector('meta[name="theme-color"]').content = nuit && $("verrou").hidden ? "#000000" : "#ffffff";
  document.querySelectorAll("[data-theme]").forEach((b) => b.classList.toggle("actif", b.dataset.theme === t));
  $("btn-theme-texte").textContent = nuit ? "Mode jour" : "Mode nuit";
}
function choisirTheme(t) { localStorage.setItem("theme", t); appliquerTheme(); }
document.querySelectorAll("[data-theme]").forEach((b) => b.addEventListener("click", () => choisirTheme(b.dataset.theme)));
$("btn-theme").addEventListener("click", () => choisirTheme(document.documentElement.classList.contains("nuit") ? "jour" : "nuit"));
requeteSombre.addEventListener("change", appliquerTheme);
appliquerTheme();

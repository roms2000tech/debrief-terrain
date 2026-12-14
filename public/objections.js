// ---------- Réponses aux objections ----------
// Une liste par marque, modifiable. Sauvegardée sur le téléphone et dans le script Google.

const OBJECTIONS_DEPART = {
  "Go EASY": [
    { objection: "C'est trop cher", reponse: "Je comprends. Combien vous rapporte un nouveau client ? Si on vous en amène deux ou trois par mois, l'investissement est remboursé. Je peux vous montrer des exemples chiffrés." },
    { objection: "Je n'ai pas le temps", reponse: "Justement, c'est nous qui gérons tout. Il me faut 20 minutes pour vous montrer l'audit, je repasse quand c'est plus calme ?" },
    { objection: "J'ai déjà un prestataire", reponse: "Très bien. Vous êtes satisfait de vos résultats sur Google ? Je vous propose un audit gratuit pour comparer, sans engagement." },
  ],
  "Flashbacks": [
    { objection: "Ça ne m'intéresse pas", reponse: "Je comprends. Qu'est-ce que vous faites aujourd'hui pour que vos clients se souviennent de vous et reviennent ?" },
    { objection: "Je dois en parler à mon associé", reponse: "Bien sûr. Quand est-ce qu'on peut se voir tous les trois ? Je vous laisse une présentation en attendant." },
  ],
};

const objections = {
  lire() {
    try {
      const o = JSON.parse(localStorage.getItem("objections") || "null");
      if (o && o.listes) return o;
    } catch {}
    return { maj: "", listes: JSON.parse(JSON.stringify(OBJECTIONS_DEPART)) };
  },
  ecrire(o, envoyer = true) {
    localStorage.setItem("objections", JSON.stringify(o));
    if (envoyer) localStorage.setItem("objections-a-envoyer", "1");
  },
};
// Pour la synchro avec le script Google (appelée par app.js)
function objectionsAEnvoyer() {
  return localStorage.getItem("objections-a-envoyer") ? objections.lire() : null;
}
function objectionsEnvoyees() { localStorage.removeItem("objections-a-envoyer"); }
function recevoirObjections(distantes) {
  if (!distantes || !distantes.listes) return;
  const locales = objections.lire();
  if (!localStorage.getItem("objections-a-envoyer") && (distantes.maj || "") > (locales.maj || "")) {
    objections.ecrire(distantes, false);
    if ($("ecran-objections").classList.contains("actif")) rendreObjections();
  }
}

let objectionEnEdition = null; // index dans la liste de la marque, ou -1 pour une nouvelle

function rendreObjections() {
  const marque = filtreMarque();
  const q = sansAccent($("recherche-objection").value.trim());
  const liste = objections.lire().listes[marque] || [];
  const visibles = liste.map((o, i) => ({ ...o, i })).filter((o) => !q || sansAccent(o.objection + " " + o.reponse).includes(q));
  $("liste-objections").innerHTML = visibles.length
    ? visibles.map((o) => objectionEnEdition === o.i ? formulaireObjection(o) : `<div class="carte objection">
        <button class="crayon" data-edit-objection="${o.i}" aria-label="Modifier"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4"/></svg></button>
        <h3>« ${echapper(o.objection)} »</h3>
        <p class="reponse">${echapper(o.reponse).replace(/\n/g, "<br>")}</p>
      </div>`).join("")
    : `<p class="vide">${q ? "Aucune objection ne correspond." : "Aucune objection pour " + echapper(marque) + ". Ajoute la première."}</p>`;
  if (objectionEnEdition === -1) $("liste-objections").insertAdjacentHTML("afterbegin", formulaireObjection({ objection: "", reponse: "", i: -1 }));
}

function formulaireObjection(o) {
  return `<form class="carte objection-form" data-form-objection="${o.i}">
    <label>Objection<input name="objection" value="${echapper(o.objection)}" placeholder="Ex. : C'est trop cher" required></label>
    <label>Ta réponse<textarea name="reponse" rows="4" placeholder="Ce que tu réponds">${echapper(o.reponse)}</textarea></label>
    <div class="actions"><button type="submit" class="btn principal petit-btn">Enregistrer</button><button type="button" data-annuler-objection>Annuler</button>${o.i >= 0 ? `<button type="button" data-suppr-objection="${o.i}">Supprimer</button>` : ""}</div>
  </form>`;
}

function modifierListe(fn) {
  const o = objections.lire();
  const marque = filtreMarque();
  o.listes[marque] = fn([...(o.listes[marque] || [])]);
  o.maj = new Date().toISOString();
  objections.ecrire(o);
  objectionEnEdition = null;
  rendreObjections();
  synchroniser();
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  if (t.id === "btn-ajout-objection") { objectionEnEdition = -1; rendreObjections(); document.querySelector("[data-form-objection] input")?.focus(); }
  else if (t.dataset.editObjection !== undefined) { objectionEnEdition = +t.dataset.editObjection; rendreObjections(); }
  else if (t.dataset.annulerObjection !== undefined) { objectionEnEdition = null; rendreObjections(); }
  else if (t.dataset.supprObjection !== undefined && confirm("Supprimer cette objection ?")) {
    const i = +t.dataset.supprObjection;
    modifierListe((l) => l.filter((_, k) => k !== i));
  }
});
document.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-form-objection]");
  if (!f) return;
  e.preventDefault();
  const i = +f.dataset.formObjection;
  const item = { objection: f.objection.value.trim(), reponse: f.reponse.value.trim() };
  if (!item.objection) return;
  modifierListe((l) => (i >= 0 ? l.map((x, k) => (k === i ? item : x)) : [item, ...l]));
  toast("Objection enregistrée");
});
$("recherche-objection").addEventListener("input", rendreObjections);
document.querySelectorAll("[data-filtre]").forEach((b) => b.addEventListener("click", () => { objectionEnEdition = null; rendreObjections(); }));
document.querySelectorAll('nav button[data-ecran="ecran-objections"]').forEach((b) => b.addEventListener("click", () => { objectionEnEdition = null; rendreObjections(); }));

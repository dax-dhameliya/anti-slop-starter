import { quote } from "./quote.js";

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const byId = (id) => document.getElementById(id);

byId("form").addEventListener("submit", (event) => {
  event.preventDefault();
  const error = byId("error");
  const result = byId("result");
  error.hidden = true;

  try {
    const q = quote({
      areaM2: Number(byId("areaM2").value),
      coats: Number(byId("coats").value),
      distanceKm: Number(byId("distanceKm").value),
    });
    for (const key of ["labour", "travel", "net", "vat", "gross"]) {
      byId(key).textContent = euro.format(q[key]);
    }
    byId("note").hidden = !q.minimumApplied;
    result.hidden = false;
  } catch (problem) {
    result.hidden = true;
    error.textContent = problem.message;
    error.hidden = false;
  }
});

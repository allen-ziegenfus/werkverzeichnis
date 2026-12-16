/**
 * Nimmt eine gelöschte Website vom Netz (#443): löscht alle Deployments ihres
 * Branches im Pages-Projekt, damit verschwindet auch https://<branch>.<projekt>.pages.dev.
 * Ein neuer Build stellt sie wieder her. Läuft in cloudbuild.yaml statt des Deploys,
 * wenn _OFFLINE gesetzt ist; ohne Abhängigkeiten.
 *
 *   CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… node tools/pages_offline.mjs <projekt> <branch> [--nur-zeigen]
 */
const [projekt, branch, ...rest] = process.argv.slice(2);
const { CLOUDFLARE_ACCOUNT_ID: konto, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!konto || !token) throw new Error("CLOUDFLARE_ACCOUNT_ID und CLOUDFLARE_API_TOKEN setzen");
if (!/^[a-z0-9-]+$/.test(projekt ?? "") || !/^[a-z0-9-]+$/.test(branch ?? "")) throw new Error("Aufruf: pages_offline.mjs <projekt> <branch>");

const basis = `https://api.cloudflare.com/client/v4/accounts/${konto}/pages/projects/${projekt}`;
async function api(pfad, method = "GET") {
  const r = await fetch(basis + pfad, { method, headers: { authorization: `Bearer ${token}` } });
  const d = await r.json().catch(() => ({}));
  if (method === "DELETE" && r.status === 404) return d;   // schon weg
  if (!r.ok || !d.success) throw new Error(`${method} ${pfad}: ${r.status} ${JSON.stringify(d.errors ?? "")}`);
  return d;
}

const { result: { production_branch: produktion } } = await api("");
if (branch === produktion) throw new Error(`„${branch}“ ist der Produktions-Branch von ${projekt}; der bleibt online.`);

async function deployments() {
  const alle = [];
  for (let seite = 1; ; seite++) {
    const { result } = await api(`/deployments?env=preview&per_page=25&page=${seite}`);
    alle.push(...result.filter(d => d.deployment_trigger?.metadata?.branch === branch));
    if (result.length < 25) return alle;
  }
}

let liste = await deployments();
console.log(`${projekt}/${branch}: ${liste.length} Deployments`);
if (!rest.includes("--nur-zeigen")) {
  // Mehrere Runden: Löscht nebenher noch jemand, verschieben sich die Seiten der Liste.
  for (let runde = 1; liste.length; runde++) {
    if (runde > 5) throw new Error(`Noch ${liste.length} Deployments übrig`);
    // Das älteste zuerst: Die Adresse soll nicht zwischendurch auf eine ältere Fassung zeigen.
    for (const d of liste.sort((a, b) => a.created_on.localeCompare(b.created_on))) {
      await api(`/deployments/${d.id}?force=true`, "DELETE");
    }
    await new Promise(r => setTimeout(r, 2000));
    liste = await deployments();
  }
  console.log("Alle gelöscht.");
}

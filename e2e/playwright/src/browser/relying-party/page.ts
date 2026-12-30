/** Element ids on the relying party's page. */
export const RelyingPartyPage = Object.freeze({
  Register: "register",
  SignIn: "sign-in",
  Result: "result",
} as const);

/**
 * The relying party's page. Each button runs a WebAuthn ceremony against the server and writes
 * the server's verdict to the result element as JSON, or `{"error": ...}` when it fails.
 */
export const RELYING_PARTY_HTML = `<!doctype html>
<html>
  <head><title>E2E relying party</title></head>
  <body>
    <button id="${RelyingPartyPage.Register}">Register</button>
    <button id="${RelyingPartyPage.SignIn}">Sign in</button>
    <pre id="${RelyingPartyPage.Result}"></pre>
    <script>
      const toBytes = (b64url) =>
        Uint8Array.from(atob(b64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      const toB64Url = (buffer) =>
        btoa(String.fromCharCode(...new Uint8Array(buffer)))
          .replace(/\\+/g, "-")
          .replace(/\\//g, "_")
          .replace(/=+$/, "");

      const post = async (path, body) => {
        const response = await fetch(path, { method: "POST", body: JSON.stringify(body ?? {}) });
        return response.json();
      };

      const run = async (ceremony) => {
        const result = document.getElementById("${RelyingPartyPage.Result}");
        result.textContent = "";
        try {
          result.textContent = JSON.stringify(await ceremony());
        } catch (error) {
          result.textContent = JSON.stringify({ error: String(error) });
        }
      };

      document.getElementById("${RelyingPartyPage.Register}").onclick = () =>
        run(async () => {
          const options = await post("/registration/options");
          options.challenge = toBytes(options.challenge);
          options.user.id = toBytes(options.user.id);
          const credential = await navigator.credentials.create({ publicKey: options });
          return post("/registration/verify", {
            id: credential.id,
            clientDataJSON: toB64Url(credential.response.clientDataJSON),
            attestationObject: toB64Url(credential.response.attestationObject),
          });
        });

      document.getElementById("${RelyingPartyPage.SignIn}").onclick = () =>
        run(async () => {
          const options = await post("/authentication/options");
          options.challenge = toBytes(options.challenge);
          options.allowCredentials = options.allowCredentials.map((c) => ({ ...c, id: toBytes(c.id) }));
          const credential = await navigator.credentials.get({ publicKey: options });
          return post("/authentication/verify", {
            id: credential.id,
            clientDataJSON: toB64Url(credential.response.clientDataJSON),
            authenticatorData: toB64Url(credential.response.authenticatorData),
            signature: toB64Url(credential.response.signature),
            userHandle: toB64Url(credential.response.userHandle),
          });
        });
    </script>
  </body>
</html>`;

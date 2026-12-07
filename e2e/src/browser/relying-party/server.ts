import { createHash, createPublicKey, KeyObject, randomBytes, verify } from "node:crypto";
import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { AddressInfo } from "node:net";

import { CborValue, decodeCbor } from "./cbor";
import { RELYING_PARTY_HTML } from "./page";

/** COSE algorithm identifiers. https://www.iana.org/assignments/cose/cose.xhtml#algorithms */
export const CoseAlgorithm = Object.freeze({
  ES256: -7,
  ES384: -35,
} as const);
export type CoseAlgorithm = (typeof CoseAlgorithm)[keyof typeof CoseAlgorithm];

/** A WebAuthn ceremony's outcome, as the server reports it to the page. */
export interface Verdict {
  verified: boolean;
  alg?: number;
  error?: string;
}

/** The page's registration result, base64url encoded. */
interface RegistrationResponse {
  id: string;
  clientDataJSON: string;
  attestationObject: string;
}

/** The page's assertion result, base64url encoded. */
interface AuthenticationResponse {
  id: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}

interface StoredCredential {
  publicKey: KeyObject;
  alg: CoseAlgorithm;
  signCount: number;
}

/**
 * ┌──────────┐ options ┌─────────────────┐  create/get  ┌───────────────────┐
 * │  Server  │────────▶│ Page (localhost)│─────────────▶│ Extension         │
 * │ (in-mem) │◀────────│                 │◀─────────────│ authenticator     │
 * └──────────┘ verify  └─────────────────┘  credential  └───────────────────┘
 *
 * A WebAuthn relying party on http://localhost. It offers `algorithms` as
 * `pubKeyCredParams`, keeps registered credentials in memory, and verifies registrations
 * (attestation format "none") and assertions.
 * https://www.w3.org/TR/webauthn-3/#sctn-rp-operations
 */
export class RelyingParty {
  /** Algorithms offered on registration, in order of preference. */
  algorithms: CoseAlgorithm[] = [CoseAlgorithm.ES256];

  private readonly credentials = new Map<string, StoredCredential>();
  private challenge: string | undefined;

  private readonly server: Server = createServer((req, res) => void this.handle(req, res));

  private constructor() {}

  /** Starts the server on a free port. */
  static async start(): Promise<RelyingParty> {
    const relyingParty = new RelyingParty();
    await new Promise<void>((resolve) => relyingParty.server.listen(0, RP_ID, resolve));
    return relyingParty;
  }

  /** The page's origin, e.g. `http://localhost:51234`. */
  get origin(): string {
    const { port } = this.server.address() as AddressInfo;
    return `http://${RP_ID}:${port}`;
  }

  async close() {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(HTTP_OK, { "Content-Type": "text/html" }).end(RELYING_PARTY_HTML);
      return;
    }

    const route = this.routes[`${req.method} ${req.url}`];
    if (route === undefined) {
      res.writeHead(HTTP_NOT_FOUND).end();
      return;
    }

    try {
      const body = JSON.parse((await readBody(req)) || "{}") as never;
      sendJson(res, HTTP_OK, route(body));
    } catch (error) {
      const verdict: Verdict = { verified: false, error: String(error) };
      sendJson(res, HTTP_BAD_REQUEST, verdict);
    }
  }

  private readonly routes: Record<string, (body: never) => unknown> = {
    "POST /config": (body: { algorithms: CoseAlgorithm[] }) => {
      this.algorithms = body.algorithms;
      return { algorithms: this.algorithms };
    },
    "POST /registration/options": () => this.registrationOptions(),
    "POST /registration/verify": (body: RegistrationResponse) => this.verifyRegistration(body),
    "POST /authentication/options": () => this.authenticationOptions(),
    "POST /authentication/verify": (body: AuthenticationResponse) =>
      this.verifyAuthentication(body),
  };

  private registrationOptions() {
    this.challenge = toB64Url(randomBytes(CHALLENGE_LENGTH));
    const userId = toB64Url(randomBytes(USER_ID_LENGTH));

    return {
      challenge: this.challenge,
      rp: { id: RP_ID, name: RP_NAME },
      user: { id: userId, name: `e2e-${userId}@example.com`, displayName: "E2E user" },
      pubKeyCredParams: this.algorithms.map((alg) => ({ type: "public-key", alg })),
      attestation: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "discouraged" },
    };
  }

  /** https://www.w3.org/TR/webauthn-3/#sctn-registering-a-new-credential */
  private verifyRegistration(body: RegistrationResponse): Verdict {
    this.verifyClientData(body.clientDataJSON, ClientDataType.Create);

    const attestation = asMap(decodeCbor(fromB64Url(body.attestationObject)).value);
    if (attestation.get("fmt") !== "none") {
      throw new Error(`Unexpected attestation format ${String(attestation.get("fmt"))}`);
    }

    const authData = parseAuthData(asBytes(attestation.get("authData")));
    if ((authData.flags & AuthDataFlag.AttestedCredentialData) === 0) {
      throw new Error("No attested credential data");
    }

    const { credentialId, coseKey } = parseAttestedCredential(authData.rest);
    if (toB64Url(credentialId) !== body.id) {
      throw new Error("Credential id does not match");
    }

    const alg = coseKey.get(CoseKeyLabel.Alg) as CoseAlgorithm;
    if (!this.algorithms.includes(alg)) {
      throw new Error(`Algorithm ${alg} was not offered`);
    }

    this.credentials.set(body.id, {
      publicKey: publicKeyFromCose(coseKey, alg),
      alg,
      signCount: authData.signCount,
    });
    return { verified: true, alg };
  }

  private authenticationOptions() {
    this.challenge = toB64Url(randomBytes(CHALLENGE_LENGTH));

    return {
      challenge: this.challenge,
      rpId: RP_ID,
      allowCredentials: [...this.credentials.keys()].map((id) => ({ type: "public-key", id })),
      userVerification: "discouraged",
    };
  }

  /** https://www.w3.org/TR/webauthn-3/#sctn-verifying-assertion */
  private verifyAuthentication(body: AuthenticationResponse): Verdict {
    const credential = this.credentials.get(body.id);
    if (credential === undefined) {
      throw new Error("Unknown credential");
    }

    const clientDataJSON = this.verifyClientData(body.clientDataJSON, ClientDataType.Get);
    const authenticatorData = fromB64Url(body.authenticatorData);
    const authData = parseAuthData(authenticatorData);

    // Spec: a non-zero counter must grow.
    if (
      (authData.signCount !== 0 || credential.signCount !== 0) &&
      authData.signCount <= credential.signCount
    ) {
      throw new Error("Signature counter did not increase");
    }

    const signedData = Buffer.concat([
      authenticatorData,
      createHash("sha256").update(clientDataJSON).digest(),
    ]);
    const signature = fromB64Url(body.signature);
    if (!verify(SignatureHash[credential.alg], signedData, credential.publicKey, signature)) {
      throw new Error("Invalid signature");
    }

    credential.signCount = authData.signCount;
    return { verified: true, alg: credential.alg };
  }

  /** Checks type, challenge and origin. Returns the raw client data. */
  private verifyClientData(clientDataJSON: string, type: ClientDataType): Buffer {
    const raw = fromB64Url(clientDataJSON);
    const clientData = JSON.parse(raw.toString("utf8"));

    if (clientData.type !== type) {
      throw new Error(`Unexpected client data type ${clientData.type}`);
    }
    if (this.challenge === undefined || clientData.challenge !== this.challenge) {
      throw new Error("Challenge does not match");
    }
    if (clientData.origin !== this.origin) {
      throw new Error(`Unexpected origin ${clientData.origin}`);
    }

    this.challenge = undefined;
    return raw;
  }
}

const RP_ID = "localhost";
const RP_NAME = "E2E relying party";
const CHALLENGE_LENGTH = 32;
const USER_ID_LENGTH = 16;

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;

const ClientDataType = Object.freeze({
  Create: "webauthn.create",
  Get: "webauthn.get",
} as const);
type ClientDataType = (typeof ClientDataType)[keyof typeof ClientDataType];

/** https://www.w3.org/TR/webauthn-3/#authdata-flags */
const AuthDataFlag = Object.freeze({
  UserPresent: 0x01,
  AttestedCredentialData: 0x40,
} as const);

/** COSE key labels. https://www.rfc-editor.org/rfc/rfc9052#section-7.1 */
const CoseKeyLabel = Object.freeze({
  Kty: 1,
  Alg: 3,
  Crv: -1,
  X: -2,
  Y: -3,
} as const);

/** COSE key types. https://www.iana.org/assignments/cose/cose.xhtml#key-type */
const CoseKeyType = Object.freeze({
  Ec2: 2,
} as const);

/** EC2 curve per algorithm. https://www.rfc-editor.org/rfc/rfc9053#section-7.1 */
const Ec2Curve: Record<CoseAlgorithm, { crv: number; name: string }> = {
  [CoseAlgorithm.ES256]: { crv: 1, name: "P-256" },
  [CoseAlgorithm.ES384]: { crv: 2, name: "P-384" },
};

/** Digest `crypto.verify` takes per algorithm. */
const SignatureHash: Record<CoseAlgorithm, string> = {
  [CoseAlgorithm.ES256]: "sha256",
  [CoseAlgorithm.ES384]: "sha384",
};

const RP_ID_HASH = createHash("sha256").update(RP_ID).digest();

/** https://www.w3.org/TR/webauthn-3/#sctn-authenticator-data */
function parseAuthData(authData: Uint8Array) {
  const rpIdHash = authData.slice(0, 32);
  if (!RP_ID_HASH.equals(rpIdHash)) {
    throw new Error("RP id hash does not match");
  }

  const flags = authData[32];
  if ((flags & AuthDataFlag.UserPresent) === 0) {
    throw new Error("User not present");
  }

  const signCount = Buffer.from(authData.slice(33, 37)).readUInt32BE();
  return { flags, signCount, rest: authData.slice(37) };
}

/** https://www.w3.org/TR/webauthn-3/#sctn-attested-credential-data */
function parseAttestedCredential(data: Uint8Array) {
  // AAGUID (16 bytes), then a 2-byte credential id length.
  const idLength = Buffer.from(data.slice(16, 18)).readUInt16BE();
  const credentialId = data.slice(18, 18 + idLength);
  const coseKey = asMap(decodeCbor(data.slice(18 + idLength)).value);
  return { credentialId, coseKey };
}

function publicKeyFromCose(coseKey: Map<number | string, CborValue>, alg: CoseAlgorithm) {
  const kty = coseKey.get(CoseKeyLabel.Kty);

  const curve = Ec2Curve[alg];
  if (kty !== CoseKeyType.Ec2 || curve === undefined) {
    throw new Error(`Unexpected key type ${String(kty)} for algorithm ${alg}`);
  }
  if (coseKey.get(CoseKeyLabel.Crv) !== curve.crv) {
    throw new Error(`Curve does not match algorithm ${alg}`);
  }

  const x = toB64Url(asBytes(coseKey.get(CoseKeyLabel.X)));
  const y = toB64Url(asBytes(coseKey.get(CoseKeyLabel.Y)));
  return createPublicKey({ key: { kty: "EC", crv: curve.name, x, y }, format: "jwk" });
}

function asMap(value: CborValue): Map<number | string, CborValue> {
  if (!(value instanceof Map)) {
    throw new Error("Expected a CBOR map");
  }
  return value;
}

function asBytes(value: CborValue | undefined): Uint8Array {
  if (!(value instanceof Uint8Array)) {
    throw new Error("Expected a CBOR byte string");
  }
  return value;
}

function toB64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function fromB64Url(value: string): Buffer {
  return Buffer.from(value, "base64url");
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
}

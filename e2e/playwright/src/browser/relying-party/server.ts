import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { AddressInfo } from "node:net";

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  WebAuthnCredential,
} from "@simplewebauthn/server";
import { cose, decodeCredentialPublicKey } from "@simplewebauthn/server/helpers";

import { RELYING_PARTY_HTML } from "./page";

/** COSE algorithm identifiers. https://www.iana.org/assignments/cose/cose.xhtml#algorithms */
export const CoseAlgorithm = Object.freeze({
  ES256: -7,
  ES384: -35,
  ES512: -36,
  MLDSA44: -48,
  MLDSA65: -49,
  MLDSA87: -50,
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
  userHandle: string;
}

/** A route's response body and its content type. */
interface Reply {
  contentType: string;
  body: string;
}

interface StoredCredential {
  credential: WebAuthnCredential;
  alg: number;
}

/**
 * ┌──────────┐ options ┌─────────────────┐  create/get  ┌───────────────────┐
 * │  Server  │────────▶│ Page (localhost)│─────────────▶│ Extension         │
 * │ (in-mem) │◀────────│                 │◀─────────────│ authenticator     │
 * └──────────┘ verify  └─────────────────┘  credential  └───────────────────┘
 *
 * A WebAuthn relying party on http://localhost. It offers `algorithms` as
 * `pubKeyCredParams`, keeps registered credentials in memory, and verifies registrations
 * (attestation format "none") and assertions, signatures included, with SimpleWebAuthn.
 * https://simplewebauthn.dev/docs/packages/server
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
    const route = this.routes[`${req.method} ${req.url}`];
    if (route === undefined) {
      res.writeHead(HTTP_NOT_FOUND).end();
      return;
    }

    try {
      const body = JSON.parse((await readBody(req)) || "{}") as never;
      send(res, HTTP_OK, await route(body));
    } catch (error) {
      const verdict: Verdict = { verified: false, error: String(error) };
      send(res, HTTP_BAD_REQUEST, json(verdict));
    }
  }

  private readonly routes: Record<string, (body: never) => Reply | Promise<Reply>> = {
    "GET /": () => html(RELYING_PARTY_HTML),
    "POST /config": (body: { algorithms: CoseAlgorithm[] }) => {
      this.algorithms = body.algorithms;
      return json({ algorithms: this.algorithms });
    },
    "POST /registration/options": async () => json(await this.registrationOptions()),
    "POST /registration/verify": async (body: RegistrationResponse) =>
      json(await this.verifyRegistration(body)),
    "POST /authentication/options": async () => json(await this.authenticationOptions()),
    "POST /authentication/verify": async (body: AuthenticationResponse) =>
      json(await this.verifyAuthentication(body)),
  };

  private async registrationOptions() {
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: RP_ID,
      userName: "e2e@example.com",
      userDisplayName: "E2E user",
      attestationType: "none",
      supportedAlgorithmIDs: this.algorithms,
      authenticatorSelection: { residentKey: "required", userVerification: "discouraged" },
    });

    this.challenge = options.challenge;
    return options;
  }

  private async verifyRegistration(body: RegistrationResponse): Promise<Verdict> {
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response: {
        id: body.id,
        rawId: body.id,
        type: "public-key",
        response: {
          clientDataJSON: body.clientDataJSON,
          attestationObject: body.attestationObject,
        },
        clientExtensionResults: {},
      },
      expectedChallenge: this.takeChallenge(),
      expectedOrigin: this.origin,
      expectedRPID: RP_ID,
      requireUserVerification: false,
      supportedAlgorithmIDs: this.algorithms,
    });
    if (!verified || registrationInfo === undefined) {
      return { verified: false };
    }

    const { credential } = registrationInfo;
    const alg = decodeCredentialPublicKey(credential.publicKey).get(cose.COSEKEYS.alg) as number;
    this.credentials.set(credential.id, { credential, alg });
    return { verified: true, alg };
  }

  private async authenticationOptions() {
    const options = await generateAuthenticationOptions({
      rpID: RP_ID,
      allowCredentials: [...this.credentials.keys()].map((id) => ({ id })),
      userVerification: "discouraged",
    });

    this.challenge = options.challenge;
    return options;
  }

  private async verifyAuthentication(body: AuthenticationResponse): Promise<Verdict> {
    const stored = this.credentials.get(body.id);
    if (stored === undefined) {
      throw new Error("Unknown credential");
    }

    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response: {
        id: body.id,
        rawId: body.id,
        type: "public-key",
        response: {
          clientDataJSON: body.clientDataJSON,
          authenticatorData: body.authenticatorData,
          signature: body.signature,
          userHandle: body.userHandle,
        },
        clientExtensionResults: {},
      },
      expectedChallenge: this.takeChallenge(),
      expectedOrigin: this.origin,
      expectedRPID: RP_ID,
      credential: stored.credential,
      requireUserVerification: false,
    });
    if (!verified) {
      return { verified: false };
    }

    stored.credential.counter = authenticationInfo.newCounter;
    return { verified: true, alg: stored.alg };
  }

  /** Returns the pending challenge and clears it, so each one verifies at most once. */
  private takeChallenge(): string {
    const challenge = this.challenge;
    this.challenge = undefined;
    if (challenge === undefined) {
      throw new Error("No pending challenge");
    }
    return challenge;
  }
}

const RP_ID = "localhost";
const RP_NAME = "E2E relying party";

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function json(value: unknown): Reply {
  return { contentType: "application/json", body: JSON.stringify(value) };
}

function html(text: string): Reply {
  return { contentType: "text/html", body: text };
}

function send(res: ServerResponse, status: number, reply: Reply) {
  res.writeHead(status, { "Content-Type": reply.contentType }).end(reply.body);
}

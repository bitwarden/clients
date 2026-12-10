import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** Key types the SSH agent supports. */
export const SshKeyType = Object.freeze({
  Ed25519: "ed25519",
  EcdsaP256: "ecdsa-p256",
  EcdsaP384: "ecdsa-p384",
  EcdsaP521: "ecdsa-p521",
  Rsa: "rsa",
  MlDsa44Ed25519: "mldsa44-ed25519",
} as const);
export type SshKeyType = (typeof SshKeyType)[keyof typeof SshKeyType];

// Maps the public key enum to the SSH public-key naming.
const ALGORITHM_PREFIXES: Record<SshKeyType, string> = {
  [SshKeyType.Ed25519]: "ssh-ed25519",
  [SshKeyType.EcdsaP256]: "ecdsa-sha2-nistp256",
  [SshKeyType.EcdsaP384]: "ecdsa-sha2-nistp384",
  [SshKeyType.EcdsaP521]: "ecdsa-sha2-nistp521",
  [SshKeyType.Rsa]: "ssh-rsa",
  [SshKeyType.MlDsa44Ed25519]: "ssh-mldsa44-ed25519",
};

// `ssh-keygen` arguments that generate a key of each type.
const KEYGEN_ARGS: Record<SshKeyType, string[]> = {
  [SshKeyType.Ed25519]: ["-t", "ed25519"],
  [SshKeyType.EcdsaP256]: ["-t", "ecdsa", "-b", "256"],
  [SshKeyType.EcdsaP384]: ["-t", "ecdsa", "-b", "384"],
  [SshKeyType.EcdsaP521]: ["-t", "ecdsa", "-b", "521"],
  [SshKeyType.Rsa]: ["-t", "rsa"],
  [SshKeyType.MlDsa44Ed25519]: ["-t", "mldsa44-ed25519"],
};

/**
 * Whether the local OpenSSH implements `type`, per `ssh -Q key`. Older builds cannot list, generate
 * or log in with it, e.g. `mldsa44-ed25519` needs OpenSSH 10.6.
 */
export function isSupportedBySsh(type: SshKeyType): boolean {
  const supported = execFileSync("ssh", ["-Q", "key"], { encoding: "utf8" }).split("\n");
  return supported.includes(ALGORITHM_PREFIXES[type]);
}

/** The `ssh-keygen` arguments that generate a `type` key, e.g. `-t ecdsa -b 384`. */
export function keygenArgs(type: SshKeyType): string[] {
  return KEYGEN_ARGS[type];
}

export type SshKey = {
  type: SshKeyType;
  /** The vault item's name, which the agent offers as the key's comment. */
  name: string;
  /** e.g. `ssh-ed25519 AAAA... mykey`. */
  publicKey: string;
  /** Selects the key from an agent, e.g. `ssh -o IdentityFile=<publicKeyPath>`. */
  publicKeyPath: string;
};

/**
 * Maps the ssh keys that are loaded in the agent to a map of key-type to key. The test account
 * should have exactly one key per key-type.
 */
export function prepareKeys(listed: string, dir: string): Map<SshKeyType, SshKey> {
  const keys = new Map<SshKeyType, SshKey>();

  for (const line of listed.split("\n")) {
    const [algorithm, , ...comment] = line.trim().split(" ");
    const type = Object.values(SshKeyType).find((t) => algorithm.startsWith(ALGORITHM_PREFIXES[t]));
    if (type == null || keys.has(type)) {
      continue;
    }

    const publicKey = line.trim();
    const publicKeyPath = join(dir, `${type}.pub`);
    writeFileSync(publicKeyPath, `${publicKey}\n`);

    keys.set(type, { type, name: comment.join(" "), publicKey, publicKeyPath });
  }

  return keys;
}

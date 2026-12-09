import { asn1, pem } from "node-forge";

import { FieldType } from "@bitwarden/common/vault/enums";
import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";

export const CERTIFICATE_EXPIRY_WARNING_DAYS = 30;

export const CertificateFieldNames = Object.freeze({
  Certificate: "certificate",
  PrivateKey: "privateKey",
  Chain: "certificateChain",
} as const);

const certificateFieldNames: string[] = Object.values(CertificateFieldNames);

export type CertificateData = {
  certificate: string;
  privateKey: string;
  chain: string;
};

export type CertificateInfo = {
  subject: string;
  issuer: string;
  serialNumber: string;
  notBefore: Date;
  notAfter: Date;
};

const NAME_ATTRIBUTES: Record<string, string> = {
  "2.5.4.3": "CN",
  "2.5.4.6": "C",
  "2.5.4.7": "L",
  "2.5.4.8": "ST",
  "2.5.4.10": "O",
  "2.5.4.11": "OU",
};

export function isCertificateCipher(cipher: CipherView | null | undefined): boolean {
  return (
    cipher?.type === CipherType.SecureNote &&
    certificateFieldNames.every((name) => cipher.fields?.some((f) => f.name === name))
  );
}

export function isCertificateField(field: FieldView): boolean {
  return certificateFieldNames.includes(field.name ?? "");
}

export function getCertificateData(cipher: CipherView): CertificateData {
  const value = (name: string) => cipher.fields?.find((f) => f.name === name)?.value ?? "";
  return {
    certificate: value(CertificateFieldNames.Certificate),
    privateKey: value(CertificateFieldNames.PrivateKey),
    chain: value(CertificateFieldNames.Chain),
  };
}

export function setCertificateData(cipher: CipherView, data: CertificateData): CipherView {
  const field = (name: string, value: string, type: FieldType) => {
    const f = new FieldView();
    f.name = name;
    f.value = value;
    f.type = type;
    return f;
  };
  cipher.fields = [
    field(CertificateFieldNames.Certificate, data.certificate, FieldType.Text),
    field(CertificateFieldNames.PrivateKey, data.privateKey, FieldType.Hidden),
    field(CertificateFieldNames.Chain, data.chain, FieldType.Text),
    ...(cipher.fields ?? []).filter((f) => !isCertificateField(f)),
  ];
  return cipher;
}

export function parseCertificate(value: string): CertificateInfo | null {
  try {
    const block = pem.decode(value).find((b) => b.type === "CERTIFICATE");
    if (block == null) {
      return null;
    }
    const tbs = (asn1.fromDer(block.body).value as asn1.Asn1[])[0].value as asn1.Asn1[];
    const offset = tbs[0].tagClass === asn1.Class.CONTEXT_SPECIFIC ? 1 : 0;
    const [serial, , issuer, validity, subject] = tbs.slice(offset);
    const [notBefore, notAfter] = validity.value as asn1.Asn1[];

    return {
      subject: formatName(subject),
      issuer: formatName(issuer),
      serialNumber: toHex(serial.value as string),
      notBefore: toDate(notBefore),
      notAfter: toDate(notAfter),
    };
  } catch {
    return null;
  }
}

export function daysUntil(date: Date, now = new Date()): number {
  return Math.ceil((date.getTime() - now.getTime()) / 86_400_000);
}

function formatName(name: asn1.Asn1): string {
  return (name.value as asn1.Asn1[])
    .flatMap((set) => set.value as asn1.Asn1[])
    .map((attr) => {
      const [oid, value] = attr.value as asn1.Asn1[];
      const id = asn1.derToOid(oid.value as string);
      return `${NAME_ATTRIBUTES[id] ?? id}=${decodeString(value)}`;
    })
    .join(", ");
}

function decodeString(value: asn1.Asn1): string {
  const raw = value.value as string;
  try {
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    const encoding = value.type === asn1.Type.BMPSTRING ? "utf-16be" : "utf-8";
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return raw;
  }
}

function toDate(value: asn1.Asn1): Date {
  return value.type === asn1.Type.UTCTIME
    ? asn1.utcTimeToDate(value.value as string)
    : asn1.generalizedTimeToDate(value.value as string);
}

function toHex(bytes: string): string {
  return Array.from(bytes, (c) => c.charCodeAt(0).toString(16).padStart(2, "0"))
    .join(":")
    .toUpperCase();
}

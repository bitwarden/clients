import { FieldType } from "@bitwarden/common/vault/enums";
import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";

import {
  CertificateFieldNames,
  daysUntil,
  getCertificateData,
  isCertificateCipher,
  parseCertificate,
  setCertificateData,
} from "./certificate";

const PEM = `-----BEGIN CERTIFICATE-----
MIIBqDCCAU+gAwIBAgICEjQwCgYIKoZIzj0EAwIwMzELMAkGA1UEBhMCRVMxDTAL
BgNVBAoMBEFjbWUxFTATBgNVBAMMDHRlc3QuZXhhbXBsZTAeFw0yNTAxMDEwMDAw
MDBaFw0yNjAxMDEwMDAwMDBaMDMxCzAJBgNVBAYTAkVTMQ0wCwYDVQQKDARBY21l
MRUwEwYDVQQDDAx0ZXN0LmV4YW1wbGUwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNC
AARXWHy44S+sF3zDrj5x6UrThToZk15uHiWDbmT1vY5zAF2D51PoYHpkxxelPMK0
xd+5ZaujILlkXBTDwIvTAFVTo1MwUTAdBgNVHQ4EFgQUb/vIrrLyTyOJs8tBnp6W
E0iOFJAwHwYDVR0jBBgwFoAUb/vIrrLyTyOJs8tBnp6WE0iOFJAwDwYDVR0TAQH/
BAUwAwEB/zAKBggqhkjOPQQDAgNHADBEAiA+Xo6E/8lr3UOxFPlHCwfLRBgAwRjn
DF38Ns9zY9N8iwIgRM41rYT9XqiTL/Q6nZF3nNPOSDi9COgFXa0xnUEZ8nw=
-----END CERTIFICATE-----`;

describe("certificate utils", () => {
  describe("parseCertificate", () => {
    it("reads the subject, issuer, serial number and validity", () => {
      expect(parseCertificate(PEM)).toEqual({
        subject: "C=ES, O=Acme, CN=test.example",
        issuer: "C=ES, O=Acme, CN=test.example",
        serialNumber: "12:34",
        notBefore: new Date("2025-01-01T00:00:00Z"),
        notAfter: new Date("2026-01-01T00:00:00Z"),
      });
    });

    it("returns null for text that is not a PEM certificate", () => {
      expect(parseCertificate("")).toBeNull();
      expect(parseCertificate("not a certificate")).toBeNull();
      expect(
        parseCertificate("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----"),
      ).toBeNull();
    });
  });

  describe("daysUntil", () => {
    it("counts whole days, negative once the date has passed", () => {
      const now = new Date("2025-12-22T12:00:00Z");
      expect(daysUntil(new Date("2026-01-01T00:00:00Z"), now)).toBe(10);
      expect(daysUntil(new Date("2025-12-20T00:00:00Z"), now)).toBe(-2);
    });
  });

  describe("certificate data", () => {
    it("stores the certificate in fields and keeps other custom fields", () => {
      const cipher = new CipherView();
      cipher.type = CipherType.SecureNote;
      const other = new FieldView();
      other.name = "Server";
      other.value = "vpn01";
      other.type = FieldType.Text;
      cipher.fields = [other];

      setCertificateData(cipher, { certificate: PEM, privateKey: "key", chain: "" });

      expect(isCertificateCipher(cipher)).toBe(true);
      expect(getCertificateData(cipher)).toEqual({
        certificate: PEM,
        privateKey: "key",
        chain: "",
      });
      expect(cipher.fields.find((f) => f.name === CertificateFieldNames.PrivateKey)?.type).toBe(
        FieldType.Hidden,
      );
      expect(cipher.fields).toContain(other);
    });

    it("does not treat other secure notes as certificates", () => {
      const cipher = new CipherView();
      cipher.type = CipherType.SecureNote;
      expect(isCertificateCipher(cipher)).toBe(false);

      const field = new FieldView();
      field.name = CertificateFieldNames.Certificate;
      field.value = PEM;
      field.type = FieldType.Text;
      cipher.fields = [field];
      expect(isCertificateCipher(cipher)).toBe(false);
    });
  });
});

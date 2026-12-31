import { SecretExpirationStatus } from "@bitwarden/bit-sm";

import {
  filterSmSecretsByExpiration,
  isSameSmExpiration,
  parseSmExpirationDate,
  parseSmSecretExpirationFilter,
  readSmSecretExpiresAt,
  smSecretExpirationStatus,
} from "./sm-secret-expiration";

describe("sm-secret-expiration", () => {
  describe("smSecretExpirationStatus", () => {
    it.each([
      [SecretExpirationStatus.Active, "active"],
      [SecretExpirationStatus.ExpiringSoon, "expiringSoon"],
      [SecretExpirationStatus.Expired, "expired"],
      [null, null],
      [undefined, null],
    ])("maps %s to %s", (status, expected) => {
      expect(smSecretExpirationStatus(status)).toBe(expected);
    });
  });

  describe("parseSmExpirationDate", () => {
    it.each([
      ["2027-01-31", Date.UTC(2027, 0, 31)],
      ["2027-01-31T17:00:00Z", Date.UTC(2027, 0, 31, 17)],
      ["2027-01-31T17:00:00", Date.UTC(2027, 0, 31, 17)],
      ["2027-01-31T17:00:00.1234567", Date.UTC(2027, 0, 31, 17, 0, 0, 123)],
      ["2027-01-31T17:00:00+02:00", Date.UTC(2027, 0, 31, 15)],
    ])("reads %s", (value, expected) => {
      expect(parseSmExpirationDate(value)).toBe(expected);
    });

    it.each(["", "tomorrow", "30", "2027-13-45", "01/31/2027"])("rejects `%s`", (value) => {
      expect(parseSmExpirationDate(value)).toBeUndefined();
    });
  });

  describe("readSmSecretExpiresAt", () => {
    it("is absent when the property is missing", () => {
      expect(readSmSecretExpiresAt({})).toEqual({});
    });

    it("reads null as a request to remove the date", () => {
      expect(readSmSecretExpiresAt({ expiresAt: null })).toEqual({ expiresAt: null });
    });

    it("returns the date as a UTC ISO string", () => {
      expect(readSmSecretExpiresAt({ expiresAt: "2027-01-31T17:00:00+02:00" })).toEqual({
        expiresAt: "2027-01-31T15:00:00.000Z",
      });
    });

    it.each(["next week", "", 1800000000000, true])("rejects %p", (expiresAt) => {
      const result = readSmSecretExpiresAt({ expiresAt });

      expect(result.error?.success).toBe(false);
      expect(result.error?.message).toContain("`expiresAt` must be an ISO 8601 date");
    });
  });

  describe("isSameSmExpiration", () => {
    it("treats two missing dates as the same", () => {
      expect(isSameSmExpiration(null, undefined)).toBe(true);
    });

    it("compares the moment, not the text", () => {
      expect(isSameSmExpiration("2027-01-31T00:00:00.000Z", "2027-01-31T00:00:00")).toBe(true);
    });

    it("tells a date from no date and from another date", () => {
      expect(isSameSmExpiration("2027-01-31", null)).toBe(false);
      expect(isSameSmExpiration("2027-01-31", "2027-02-01")).toBe(false);
    });
  });

  describe("parseSmSecretExpirationFilter", () => {
    it("has no filter by default", () => {
      expect(parseSmSecretExpirationFilter()).toEqual({ filter: { expired: false } });
    });

    it("reads the command line options", () => {
      expect(parseSmSecretExpirationFilter({ expiringWithin: "30", expired: true })).toEqual({
        filter: { expiringWithinDays: 30, expired: true },
      });
    });

    it.each([
      ["", true],
      ["true", true],
      ["false", false],
      [undefined, false],
    ])("reads the serve query value %p for expired as %s", (expired, expected) => {
      expect(parseSmSecretExpirationFilter({ expired }).filter?.expired).toBe(expected);
    });

    it.each(["0", "-1", "1.5", "soon", "1e2"])("rejects %s days", (expiringWithin) => {
      const result = parseSmSecretExpirationFilter({ expiringWithin });

      expect(result.error?.message).toBe(
        "`expiring-within` must be a whole number of days, 1 or more.",
      );
    });
  });

  describe("filterSmSecretsByExpiration", () => {
    const now = Date.UTC(2027, 0, 1);
    const none = { id: "none", expiresAt: null as string | null };
    const expired = { id: "expired", expiresAt: "2026-12-31T23:59:59Z" };
    const inFiveDays = { id: "five", expiresAt: "2027-01-06T00:00:00Z" };
    const inFortyDays = { id: "forty", expiresAt: "2027-02-10T00:00:00Z" };
    const all = [none, expired, inFiveDays, inFortyDays];
    const ids = (secrets: { id: string }[]) => secrets.map((s) => s.id);

    it("returns every secret when no filter is set", () => {
      expect(filterSmSecretsByExpiration(all, { expired: false }, now)).toBe(all);
    });

    it("returns only expired secrets for expired", () => {
      expect(ids(filterSmSecretsByExpiration(all, { expired: true }, now))).toEqual(["expired"]);
    });

    it("returns secrets expiring within the days, without expired ones", () => {
      const result = filterSmSecretsByExpiration(
        all,
        { expired: false, expiringWithinDays: 7 },
        now,
      );

      expect(ids(result)).toEqual(["five"]);
    });

    it("includes a secret expiring exactly at the end of the window", () => {
      const result = filterSmSecretsByExpiration(
        all,
        { expired: false, expiringWithinDays: 5 },
        now,
      );

      expect(ids(result)).toEqual(["five"]);
    });

    it("returns secrets matching either filter when both are set", () => {
      const result = filterSmSecretsByExpiration(
        all,
        { expired: true, expiringWithinDays: 30 },
        now,
      );

      expect(ids(result)).toEqual(["expired", "five"]);
    });
  });
});

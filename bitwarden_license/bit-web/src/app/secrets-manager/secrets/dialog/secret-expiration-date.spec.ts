import {
  expirationFromPreset,
  fromLocalInputValue,
  SECRET_EXPIRATION_PRESET_DAYS,
  toLocalInputValue,
} from "./secret-expiration-date";

describe("secret expiration dates", () => {
  it("offers 30, 60, 90, 180 and 365 days", () => {
    expect(SECRET_EXPIRATION_PRESET_DAYS).toEqual([30, 60, 90, 180, 365]);
  });

  describe("expirationFromPreset", () => {
    // 3:30 in the afternoon, local time, on 15 January 2027.
    const today = new Date(2027, 0, 15, 15, 30, 0, 0);

    it.each([
      [30, new Date(2027, 1, 14, 15, 30)],
      [60, new Date(2027, 2, 16, 15, 30)],
      [90, new Date(2027, 3, 15, 15, 30)],
      [180, new Date(2027, 6, 14, 15, 30)],
      [365, new Date(2028, 0, 15, 15, 30)],
    ])("adds %i days and keeps the local time of day", (days, expected) => {
      expect(expirationFromPreset(days, today)).toBe(expected.toISOString());
    });

    it("returns a UTC date string", () => {
      expect(expirationFromPreset(30, today)).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      );
    });

    it("does not change the date it starts from", () => {
      const before = today.getTime();
      expirationFromPreset(365, today);
      expect(today.getTime()).toBe(before);
    });

    it("counts from now when no start date is given", () => {
      jest.useFakeTimers().setSystemTime(today);
      try {
        expect(expirationFromPreset(30)).toBe(new Date(2027, 1, 14, 15, 30).toISOString());
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe("toLocalInputValue", () => {
    it("shows a UTC date in local time on a 24-hour clock", () => {
      const afternoon = new Date(2027, 2, 1, 15, 5);
      expect(toLocalInputValue(afternoon.toISOString())).toBe("2027-03-01T15:05");
    });

    it("keeps midnight and morning times apart from afternoon times", () => {
      expect(toLocalInputValue(new Date(2027, 2, 1, 0, 0).toISOString())).toBe("2027-03-01T00:00");
      expect(toLocalInputValue(new Date(2027, 2, 1, 3, 0).toISOString())).toBe("2027-03-01T03:00");
    });

    it.each([null, undefined, "", "not a date"])("returns an empty string for %p", (value) => {
      expect(toLocalInputValue(value)).toBe("");
    });
  });

  describe("fromLocalInputValue", () => {
    it("reads the text as local time and returns UTC", () => {
      expect(fromLocalInputValue("2027-03-01T15:05")).toBe(
        new Date(2027, 2, 1, 15, 5).toISOString(),
      );
    });

    it("round-trips with toLocalInputValue", () => {
      const utc = new Date(2027, 10, 30, 23, 59).toISOString();
      expect(fromLocalInputValue(toLocalInputValue(utc))).toBe(utc);
    });

    it.each([null, undefined, "", "not a date"])("returns null for %p", (value) => {
      expect(fromLocalInputValue(value)).toBeNull();
    });
  });
});

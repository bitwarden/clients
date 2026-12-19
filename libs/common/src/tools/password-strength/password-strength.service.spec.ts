import zxcvbn from "zxcvbn";

import { MAX_PASSWORD_STRENGTH_LENGTH, PasswordStrengthService } from "./password-strength.service";

describe("PasswordStrengthService", () => {
  const loadZxcvbn = async () => zxcvbn;

  test.each([
    ["password", "random@bitwarden.com", 0],
    ["password11", "random@bitwarden.com", 1],
    ["Weakpass2", "random@bitwarden.com", 2],
    ["GoodPass3!", "random@bitwarden.com", 3],
    ["VeryStrong123@#", "random@bitwarden.com", 4],
  ])("getPasswordStrength(%s, %s) should return %i", async (password, email, expected) => {
    const service = new PasswordStrengthService(loadZxcvbn);

    const result = await service.getPasswordStrength(password, email);

    expect(result.score).toBe(expected);
  });

  it("getPasswordStrength should penalize passwords that contain the email address", async () => {
    const service = new PasswordStrengthService(loadZxcvbn);

    const resultWithoutEmail = await service.getPasswordStrength(
      "asdfjkhkjwer!",
      "random@bitwarden.com",
    );
    expect(resultWithoutEmail.score).toBe(4);

    const result = await service.getPasswordStrength("asdfjkhkjwer!", "asdfjkhkjwer@bitwarden.com");
    expect(result.score).toBe(1);
  });

  describe("oversized passwords", () => {
    // Build a deterministic, non-repeating high-entropy string (like a cert/key/JWT pasted into a
    // password field). A short repeating pattern would be detected by zxcvbn and score weak, which
    // is not what we want to exercise here.
    const buildHighEntropy = (length: number): string => {
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
      let value = "";
      let state = 12345;
      for (let i = 0; i < length; i++) {
        // Linear congruential generator — long period, so no short repeat for zxcvbn to catch.
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        value += alphabet[state % alphabet.length];
      }
      return value;
    };

    // Longer than the scored cap. zxcvbn is ~O(n²), so scoring the full length freezes the tab.
    const oversizedPassword = buildHighEntropy(MAX_PASSWORD_STRENGTH_LENGTH * 4);

    it("scores an oversized high-entropy password as strong without hanging", async () => {
      const service = new PasswordStrengthService(loadZxcvbn);
      await service.passwordStrengthScorer();

      const start = Date.now();
      const result = await service.getPasswordStrength(oversizedPassword);
      const elapsedMs = Date.now() - start;

      expect(result.score).toBe(4);
      // Bounded work: full-length scoring took seconds in the bug report; the cap keeps it trivial.
      expect(elapsedMs).toBeLessThan(1000);
    });

    it("scores only the first MAX_PASSWORD_STRENGTH_LENGTH characters", async () => {
      const service = new PasswordStrengthService(loadZxcvbn);
      const prefix = oversizedPassword.substring(0, MAX_PASSWORD_STRENGTH_LENGTH);

      const oversizedResult = await service.getPasswordStrength(oversizedPassword);
      const prefixResult = await service.getPasswordStrength(prefix);

      // Truncation means appending more characters beyond the cap cannot change the result.
      expect(oversizedResult.score).toBe(prefixResult.score);
      expect(oversizedResult.guesses).toBe(prefixResult.guesses);
    });

    it("leaves passwords at or under the cap unchanged", async () => {
      const service = new PasswordStrengthService(loadZxcvbn);
      const atCap = buildHighEntropy(MAX_PASSWORD_STRENGTH_LENGTH); // exactly the cap length

      expect(atCap.length).toBe(MAX_PASSWORD_STRENGTH_LENGTH);
      // Weak short password still scores weak — the cap does not alter normal-length scoring.
      expect((await service.getPasswordStrength("password")).score).toBe(0);
      expect((await service.getPasswordStrength(atCap)).score).toBe(4);
    });
  });

  describe("loading zxcvbn", () => {
    it("loads zxcvbn once, on the first score", async () => {
      const load = jest.fn(async () => zxcvbn);
      const service = new PasswordStrengthService(load);

      expect(load).not.toHaveBeenCalled();
      await service.getPasswordStrength("password");
      const score = await service.passwordStrengthScorer();

      expect(score("GoodPass3!", "random@bitwarden.com").score).toBe(3);
      expect(load).toHaveBeenCalledTimes(1);
    });

    it("does not load zxcvbn for an empty password", async () => {
      const load = jest.fn(async () => zxcvbn);
      const service = new PasswordStrengthService(load);

      expect(await service.getPasswordStrength("")).toBeNull();
      expect(load).not.toHaveBeenCalled();
    });

    it("loads zxcvbn again after a failed load", async () => {
      const load = jest
        .fn<Promise<typeof zxcvbn>, []>()
        .mockRejectedValueOnce(new Error("chunk load failed"))
        .mockResolvedValue(zxcvbn);
      const service = new PasswordStrengthService(load);

      await expect(service.getPasswordStrength("password")).rejects.toThrow("chunk load failed");
      expect((await service.getPasswordStrength("password")).score).toBe(0);
      expect(load).toHaveBeenCalledTimes(2);
    });
  });
});

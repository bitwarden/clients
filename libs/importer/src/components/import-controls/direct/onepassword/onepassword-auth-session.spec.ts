import { mock, MockProxy } from "jest-mock-extended";

import { OnePasswordSsoBrowser } from "../../../onepassword/onepassword-sso-browser";

import { OnePasswordAuthSession, OnePasswordInlineStage } from "./onepassword-auth-session";

describe("OnePasswordAuthSession", () => {
  let stages: OnePasswordInlineStage[];
  let ssoBrowser: MockProxy<OnePasswordSsoBrowser>;
  let session: OnePasswordAuthSession;

  const lastStage = () => stages[stages.length - 1];

  beforeEach(() => {
    stages = [];
    ssoBrowser = mock<OnePasswordSsoBrowser>();
    session = new OnePasswordAuthSession((_, stage) => stages.push(stage), ssoBrowser);
  });

  describe("credentials", () => {
    it("shows the prompt with what was kept, and runs the sign-in once they are submitted", async () => {
      const asked = session.askCredentials({ secretKey: "kept" });
      expect(lastStage()).toEqual({ kind: "credentials", secretKey: "kept" });

      session.submitCredentials({ secretKey: "key", password: "password" });

      await expect(asked).resolves.toEqual({ secretKey: "key", password: "password" });
      expect(lastStage()).toEqual({ kind: "signingIn" });
    });

    it("shows a rejection on the prompt", () => {
      void session.askCredentials({
        secretKey: "kept",
        rejection: { field: "secretKey", message: "bad key" },
      });

      expect(lastStage()).toEqual({
        kind: "credentials",
        secretKey: "kept",
        rejection: { field: "secretKey", message: "bad key" },
      });
    });

    it("resolves with nothing when the user leaves, and calls the SSO sign-in off", async () => {
      const asked = session.askCredentials({ secretKey: "" });

      session.leave();

      await expect(asked).resolves.toBeUndefined();
      expect(ssoBrowser.cancel).toHaveBeenCalled();
      expect(session.userLeft).toBe(true);
    });

    it("does not ask once the user has left", async () => {
      session.leave();

      await expect(session.askCredentials({ secretKey: "" })).resolves.toBeUndefined();
      expect(stages).toEqual([]);
    });
  });

  describe("two-step code", () => {
    it("asks for the code and hands it to the SDK", async () => {
      const asked = session.twoFactorUi.provideTotp(0);
      expect(lastStage()).toEqual({ kind: "code", previousCodeRejected: false });
      expect(session.twoFactorShown).toBe(true);

      session.submitCode("123456");

      await expect(asked).resolves.toBe("123456");
      expect(lastStage()).toEqual({ kind: "signingIn" });
    });

    it("marks the code as refused when the SDK asks again", () => {
      void session.twoFactorUi.provideTotp(1);

      expect(lastStage()).toEqual({ kind: "code", previousCodeRejected: true });
    });

    it("declines the code when the user leaves", async () => {
      const asked = session.twoFactorUi.provideTotp(0);

      session.leave();

      await expect(asked).resolves.toBeUndefined();
    });

    it("has not shown the prompt until the SDK asks", () => {
      expect(session.twoFactorShown).toBe(false);
    });
  });

  describe("single sign-on sign-in", () => {
    it("shows the wait, then the running import, and returns the redirect", async () => {
      ssoBrowser.login.mockResolvedValue("https://redirected?code=1");

      const redirected = await session.ssoUi.performSsoLogin("https://login", "onepassword://r");

      expect(redirected).toBe("https://redirected?code=1");
      expect(ssoBrowser.login).toHaveBeenCalledWith("https://login", "onepassword://r");
      expect(stages.map((stage) => stage.kind)).toEqual(["ssoLogin", "signingIn"]);
    });

    it("keeps a failed sign-in to show, once, and tells the SDK the user gave up", async () => {
      const failure = new Error("closed");
      ssoBrowser.login.mockRejectedValue(failure);

      await expect(
        session.ssoUi.performSsoLogin("https://login", "onepassword://r"),
      ).resolves.toBeUndefined();

      expect(session.takeSsoLoginFailure()).toEqual({ error: failure });
      expect(session.takeSsoLoginFailure()).toBeUndefined();
    });

    it("does not open the sign-in once the user has left", async () => {
      session.leave();

      await expect(
        session.ssoUi.performSsoLogin("https://login", "onepassword://r"),
      ).resolves.toBeUndefined();
      expect(ssoBrowser.login).not.toHaveBeenCalled();
    });
  });

  describe("device approval", () => {
    it("shows the code field when the enrollment begins and hands over the code once asked", async () => {
      const enrollment = await session.ssoUi.beginSsoEnrollment();
      expect(lastStage()).toEqual({ kind: "ssoCode", previousCodeRejected: false });

      const asked = enrollment.provideVerificationCode(0);
      session.submitCode("999999");

      await expect(asked).resolves.toBe("999999");
    });

    it("marks the code as refused when the SDK asks again", async () => {
      const enrollment = await session.ssoUi.beginSsoEnrollment();

      void enrollment.provideVerificationCode(1);

      expect(lastStage()).toEqual({ kind: "ssoCode", previousCodeRejected: true });
    });

    it("holds a code sent before the SDK asks and answers with it when asked", async () => {
      const enrollment = await session.ssoUi.beginSsoEnrollment();

      session.submitCode("999999");

      expect(lastStage()).toEqual({ kind: "ssoCode", previousCodeRejected: false, held: true });

      await expect(enrollment.provideVerificationCode(0)).resolves.toBe("999999");
      expect(lastStage()).toEqual({ kind: "signingIn" });
    });

    it("does not cancel the enrollment when a code is sent early", async () => {
      const enrollment = await session.ssoUi.beginSsoEnrollment();
      const cancelled = jest.fn();
      void enrollment.cancelled().then(cancelled);

      session.submitCode("999999");
      await Promise.resolve();

      expect(cancelled).not.toHaveBeenCalled();
    });

    it("asks for a new code, marked refused, when the SDK asks again after a held one", async () => {
      const enrollment = await session.ssoUi.beginSsoEnrollment();
      session.submitCode("000000");
      await enrollment.provideVerificationCode(0);

      void enrollment.provideVerificationCode(1);

      expect(lastStage()).toEqual({ kind: "ssoCode", previousCodeRejected: true });
    });

    it("drops a held code when the user leaves", async () => {
      const enrollment = await session.ssoUi.beginSsoEnrollment();
      session.submitCode("999999");

      session.leave();

      await expect(enrollment.provideVerificationCode(0)).resolves.toBeUndefined();
    });

    it("calls the enrollment off when the user leaves", async () => {
      const enrollment = await session.ssoUi.beginSsoEnrollment();

      session.leave();

      await expect(enrollment.cancelled()).resolves.toBeUndefined();
    });

    it("releases the enrollment when it ends", async () => {
      const enrollment = await session.ssoUi.beginSsoEnrollment();

      await enrollment.endEnrollment("Success");

      await expect(enrollment.cancelled()).resolves.toBeUndefined();
    });

    it("gives the SDK an enrollment that is already canceled once the user has left", async () => {
      session.leave();

      const enrollment = await session.ssoUi.beginSsoEnrollment();

      await expect(enrollment.cancelled()).resolves.toBeUndefined();
      await expect(enrollment.provideVerificationCode(0)).resolves.toBeUndefined();
      expect(stages).toEqual([]);
    });
  });
});

import { EmergencyAccessInvite, EmergencyAccessInviteUrlParams } from "./emergency-access-invite";

describe("EmergencyAccessInvite", () => {
  describe("fromUrlParams", () => {
    const validParams: EmergencyAccessInviteUrlParams = {
      id: "6c6d7e1a-8f3b-4d2e-9a4b-1f2e3d4c5b6a",
      name: "Jane Doe",
      email: "grantee@example.com",
      token: "invite-token",
    };

    it("returns an invite with every field for valid params", () => {
      const invite = EmergencyAccessInvite.fromUrlParams({ ...validParams });

      expect(invite).toEqual(new EmergencyAccessInvite(validParams));
    });

    it("returns null when params are null", () => {
      expect(EmergencyAccessInvite.fromUrlParams(null)).toBeNull();
    });

    it.each(["id", "name", "email", "token"] as const)("returns null when %s is missing", (key) => {
      const params: Record<string, string | undefined> = { ...validParams };
      delete params[key];

      expect(EmergencyAccessInvite.fromUrlParams(params)).toBeNull();
    });

    it.each(["id", "name", "email", "token"] as const)("returns null when %s is empty", (key) => {
      expect(EmergencyAccessInvite.fromUrlParams({ ...validParams, [key]: "" })).toBeNull();
    });

    it("returns null when id is not a valid ID", () => {
      expect(EmergencyAccessInvite.fromUrlParams({ ...validParams, id: "abc" })).toBeNull();
    });

    it("changes each + in name to a space", () => {
      const invite = EmergencyAccessInvite.fromUrlParams({ ...validParams, name: "Jane+Q+Doe" });

      expect(invite?.name).toBe("Jane Q Doe");
    });
  });
});

import { TestBed } from "@angular/core/testing";

import { DesktopWebAuthnCapabilityService } from "./desktop-webauthn-capability.service";

describe("DesktopWebAuthnCapabilityService", () => {
  it("reports that the renderer cannot run WebAuthn credential creation or PRF assertion", () => {
    const service = TestBed.inject(DesktopWebAuthnCapabilityService);

    expect(service.credentialCreation).toBe(false);
    expect(service.prfAssertion).toBe(false);
  });
});

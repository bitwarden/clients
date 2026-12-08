import { PolicyType } from "@bitwarden/common/admin-console/enums";

import { SimpleTogglePolicyComponent } from "./simple-toggle-policy.component";
import { SingleOrgPolicy } from "./single-org.component";

describe("SingleOrgPolicy", () => {
  const policy = new SingleOrgPolicy();

  it("should have correct attributes", () => {
    expect(policy.name).toBe("singleOrgVfo1");
    expect(policy.description).toBe("singleOrgPolicyDescListVfo1");
    expect(policy.type).toBe(PolicyType.SingleOrg);
    expect(policy.component).toBe(SimpleTogglePolicyComponent);
  });
});

import { OrgIntegrationTemplate } from "../../integration-builder";
import { OrganizationIntegrationServiceName } from "../../organization-integration-service-type";

/**
 * Template for Splunk HTTP Event Collector integrations, sent to `/services/collector/event`.
 *
 * Splunk rejects unknown top-level keys on this endpoint, so the envelope only contains HEC
 * metadata (`source`, `sourcetype`, `index`) and the `event` itself. Splunk indexes the
 * contents of `event` as the event, so its fields arrive flat.
 *
 * The event fields match what the Bitwarden Splunk app indexes from the public events API,
 * so the app's dashboards and props.conf apply unchanged. Push-only fields (organization,
 * provider, and domain details) are included as an added benefit of pushed events.
 */
export class SplunkTemplate implements OrgIntegrationTemplate {
  readonly bw_serviceName = OrganizationIntegrationServiceName.Splunk;
  index: string;

  constructor(index: string) {
    this.index = index;
  }

  private toJSON() {
    const template: Record<string, any> = {
      source: "bitwarden",
      sourcetype: "bitwarden:events",
      event: {
        object: "event",
        type: "#TypeId#",
        itemId: "#CipherId#",
        collectionId: "#CollectionId#",
        groupId: "#GroupId#",
        policyId: "#PolicyId#",
        memberId: "#OrganizationUserId#",
        actingUserId: "#ActingUserId#",
        installationId: "#InstallationId#",
        date: "#DateIso8601#",
        device: "#DeviceTypeId#",
        ipAddress: "#IpAddress#",
        secretId: "#SecretId#",
        projectId: "#ProjectId#",
        serviceAccountId: "#ServiceAccountId#",
        actingUserName: "#ActingUserName#",
        actingUserEmail: "#ActingUserEmail#",
        memberName: "#UserName#",
        memberEmail: "#UserEmail#",
        groupName: "#GroupName#",
        userId: "#UserId#",
        organizationId: "#OrganizationId#",
        organizationName: "#OrganizationName#",
        providerId: "#ProviderId#",
        providerUserId: "#ProviderUserId#",
        providerOrganizationId: "#ProviderOrganizationId#",
        systemUser: "#SystemUser#",
        domainName: "#DomainName#",
      },
    };

    // Only include index if it's provided
    if (this.index && this.index.trim() !== "") {
      template.index = this.index;
    }

    return template;
  }

  toString(): string {
    return JSON.stringify(this.toJSON());
  }
}

import { EventSystemUser } from "@bitwarden/common/dirt/event-logs";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

const EVENT_SYSTEM_USER_TO_TRANSLATION: Record<EventSystemUser, string | null> = {
  [EventSystemUser.SCIM]: null, // SCIM acronym not able to be translated so just display SCIM
  [EventSystemUser.DomainVerification]: "domainVerification",
  [EventSystemUser.PublicApi]: "publicApi",
  [EventSystemUser.BitwardenPortal]: "system",
  [EventSystemUser.Pam]: "privilegedControls",
  [EventSystemUser.ScheduledJob]: "system",
  [EventSystemUser.Billing]: "billing",
};

/**
 * The Member column entry for an event whose actor is a system user rather than a person.
 * Used by the provider events page; the organization events page keeps its own copy.
 */
export function getSystemUserName(
  systemUser: EventSystemUser,
  i18nService: I18nService,
): { name: string } {
  const key = EVENT_SYSTEM_USER_TO_TRANSLATION[systemUser];
  return { name: key ? i18nService.t(key) : EventSystemUser[systemUser] };
}

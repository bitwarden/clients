import { BaseResponse } from "../../../models/response/base.response";
import { CollectionId, OrganizationId } from "../../../types/guid";
import { SelectionReadOnlyResponse } from "../response/selection-read-only.response";

import { CollectionType, CollectionTypes } from ".";

export class CollectionResponse extends BaseResponse {
  id: CollectionId;
  organizationId: OrganizationId;
  name: string;
  defaultUserCollectionEmail: string | undefined;
  externalId: string | undefined;
  type: CollectionType = CollectionTypes.SharedCollection;

  constructor(response: any) {
    super(response);
    this.id = this.getResponseProperty("Id");
    this.organizationId = this.getResponseProperty("OrganizationId");
    this.name = this.getResponseProperty("Name");
    this.externalId = this.getResponseProperty("ExternalId");
    this.defaultUserCollectionEmail = this.getResponseProperty("DefaultUserCollectionEmail");
    this.type = this.getResponseProperty("Type") ?? CollectionTypes.SharedCollection;
  }
}

export class CollectionDetailsResponse extends CollectionResponse {
  readOnly: boolean;
  manage: boolean;
  hidePasswords: boolean;
  /** True when an enabled PAM access rule gates the collection's items. Derived by the server. */
  hasEnabledAccessRule: boolean;

  /**
   * Flag indicating the user has been explicitly assigned to this Collection
   */
  assigned: boolean;

  constructor(response: any) {
    super(response);
    this.readOnly = this.getResponseProperty("ReadOnly") || false;
    this.manage = this.getResponseProperty("Manage") || false;
    this.hidePasswords = this.getResponseProperty("HidePasswords") || false;
    this.hasEnabledAccessRule = this.getResponseProperty("HasEnabledAccessRule") || false;

    // Temporary until the API is updated to return this property in AC-2084
    // For now, we can assume that if the object is 'collectionDetails' then the user is assigned
    this.assigned = this.getResponseProperty("object") == "collectionDetails";
  }
}

export class CollectionAccessDetailsResponse extends CollectionDetailsResponse {
  groups: SelectionReadOnlyResponse[] = [];
  users: SelectionReadOnlyResponse[] = [];
  unmanaged: boolean;

  constructor(response: any) {
    super(response);
    this.assigned = this.getResponseProperty("Assigned") || false;
    this.unmanaged = this.getResponseProperty("Unmanaged") || false;

    const groups = this.getResponseProperty("Groups");
    if (groups != null) {
      this.groups = groups.map((g: any) => new SelectionReadOnlyResponse(g));
    }

    const users = this.getResponseProperty("Users");
    if (users != null) {
      this.users = users.map((g: any) => new SelectionReadOnlyResponse(g));
    }
  }
}

/**
 * A collection and the users and groups assigned to it, as returned by
 * `GET /organizations/{id}/collections/access`.
 *
 * It does not include the caller's own permissions on the collection. It stands on its own and
 * does not extend {@link CollectionResponse}, so the two can change independently.
 */
export class CollectionAssignmentsResponse extends BaseResponse {
  id: CollectionId;
  organizationId: OrganizationId;
  /** The encrypted collection name. */
  name: string;
  externalId: string | undefined;
  type: CollectionType;
  /** The email of the member who owns a My Items collection. Undefined for shared collections. */
  defaultUserCollectionEmail: string | undefined;
  users: SelectionReadOnlyResponse[] = [];
  groups: SelectionReadOnlyResponse[] = [];

  constructor(response: any) {
    super(response);
    this.id = this.getResponseProperty("Id");
    this.organizationId = this.getResponseProperty("OrganizationId");
    this.name = this.getResponseProperty("Name");
    this.externalId = this.getResponseProperty("ExternalId") ?? undefined;
    this.type = this.getResponseProperty("Type") ?? CollectionTypes.SharedCollection;
    this.defaultUserCollectionEmail =
      this.getResponseProperty("DefaultUserCollectionEmail") ?? undefined;

    const users = this.getResponseProperty("Users");
    if (users != null) {
      this.users = users.map((u: any) => new SelectionReadOnlyResponse(u));
    }

    const groups = this.getResponseProperty("Groups");
    if (groups != null) {
      this.groups = groups.map((g: any) => new SelectionReadOnlyResponse(g));
    }
  }
}

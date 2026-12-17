import { filter, firstValueFrom, map, Subject, switchMap } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { ListResponse } from "@bitwarden/common/models/response/list.response";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { DECRYPT_ERROR, EncryptService, EncString } from "@bitwarden/legacy-crypto";

import { TrustPolicyCreateRequest } from "../models/requests/trust-policy-create.request";
import { TrustPolicyResponse } from "../models/responses/trust-policy.response";
import { TrustPolicyView } from "../models/view/trust-policy.view";

export const KUBERNETES_TRUST_POLICY_TEMPLATE = "kubernetes";

export interface KubernetesTrustPolicyInput {
  name: string;
  issuerUrl: string;
  namespace: string;
  serviceAccount: string;
}

/** Cloud only. Routes are served behind the SmOidcWorkloadIdentity flag. */
export class TrustPolicyService {
  protected _trustPolicy = new Subject<void>();

  trustPolicy$ = this._trustPolicy.asObservable();

  constructor(
    private apiService: ApiService,
    private encryptService: EncryptService,
    private keyService: KeyService,
    private accountService: AccountService,
    private logService: LogService,
  ) {}

  async getTrustPolicies(
    organizationId: string,
    serviceAccountId: string,
  ): Promise<TrustPolicyView[]> {
    const r = await this.apiService.send("GET", this.route(serviceAccountId), null, true, true);
    const results = new ListResponse(r, TrustPolicyResponse);
    return await Promise.all(results.data.map((p) => this.toView(organizationId, p)));
  }

  async createKubernetesTrustPolicy(
    organizationId: string,
    serviceAccountId: string,
    input: KubernetesTrustPolicyInput,
  ): Promise<TrustPolicyView> {
    const orgKey = await this.getOrganizationKey(organizationId);
    const request = new TrustPolicyCreateRequest();
    request.name = await this.encryptService.encryptString(input.name, orgKey);
    request.issuerUrl = input.issuerUrl;
    request.template = KUBERNETES_TRUST_POLICY_TEMPLATE;
    request.namespace = input.namespace;
    request.serviceAccount = input.serviceAccount;

    const r = await this.apiService.send("POST", this.route(serviceAccountId), request, true, true);
    this._trustPolicy.next();
    return await this.toView(organizationId, new TrustPolicyResponse(r));
  }

  async deleteTrustPolicy(serviceAccountId: string, trustPolicyId: string): Promise<void> {
    await this.apiService.send(
      "DELETE",
      this.route(serviceAccountId) + "/" + trustPolicyId,
      null,
      true,
      false,
    );
    this._trustPolicy.next();
  }

  private route(serviceAccountId: string) {
    return "/service-accounts/" + serviceAccountId + "/trust-policies";
  }

  private async getOrganizationKey(organizationId: string) {
    return await firstValueFrom(
      this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) => this.keyService.orgKeys$(userId)),
        filter((orgKeys) => !!orgKeys),
        map((orgKeys) => orgKeys[organizationId as OrganizationId]),
      ),
    );
  }

  private async toView(
    organizationId: string,
    response: TrustPolicyResponse,
  ): Promise<TrustPolicyView> {
    const orgKey = await this.getOrganizationKey(organizationId);
    const view = new TrustPolicyView();
    view.id = response.id;
    try {
      view.name = await this.encryptService.decryptString(new EncString(response.name), orgKey);
    } catch (error) {
      this.logService.error("Error decrypting trust policy name", error);
      view.name = DECRYPT_ERROR;
    }
    view.issuerUrl = response.issuerUrl;
    view.template = response.template;
    view.namespace = response.namespace ?? undefined;
    view.serviceAccount = response.serviceAccount ?? undefined;
    view.creationDate = new Date(response.creationDate);
    view.revisionDate = new Date(response.revisionDate);
    return view;
  }
}

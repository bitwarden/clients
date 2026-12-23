import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import {
  OrganizationUserBulkPublicKeyResponse,
  OrganizationUserBulkResponse,
} from "@bitwarden/admin-console/common";
import { ListResponse } from "@bitwarden/common/models/response/list.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, EncString, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { Fingerprint, PureCrypto, UnsignedSharedKeyNamespace } from "@bitwarden/sdk-internal";

import { BaseBulkConfirmComponent } from "./base-bulk-confirm.component";
import { BulkUserDetails } from "./bulk-status.component";

const VALID = { id: "valid", userId: "valid-user", key: "dmFsaWQ=" };
const MALFORMED = { id: "malformed", userId: "malformed-user", key: "bWFsZm9ybWVk" };

class TestBulkConfirmComponent extends BaseBulkConfirmComponent {
  readonly errorMessage = this.error;
  readonly phrases = this.fingerprints;
  readonly postConfirmRequest = jest
    .fn()
    .mockResolvedValue({ data: [] } as unknown as ListResponse<OrganizationUserBulkResponse>);
  protected readonly keyNamespace = UnsignedSharedKeyNamespace.OrganizationKey;

  constructor() {
    super();
    this.users.set([{ id: MALFORMED.id }, { id: VALID.id }] as BulkUserDetails[]);
  }

  protected getCryptoKey = async () => mock<SymmetricCryptoKey>();
  protected getPublicKeys = async () =>
    ({
      data: [MALFORMED, VALID],
    }) as unknown as ListResponse<OrganizationUserBulkPublicKeyResponse>;
  protected isAccepted = () => true;
}

describe("BaseBulkConfirmComponent", () => {
  let encryptService: MockProxy<EncryptService>;
  let component: TestBulkConfirmComponent;

  beforeEach(async () => {
    Object.defineProperty(SdkLoadService, "Ready", {
      value: Promise.resolve(),
      configurable: true,
    });
    jest.spyOn(PureCrypto, "calculate_fingerprint").mockImplementation((userId) => {
      if (userId === MALFORMED.userId) {
        throw new Error("The provided key is not the expected type");
      }
      return "sticky-kettle-mural" as Fingerprint;
    });
    encryptService = mock<EncryptService>();
    encryptService.encapsulateKeyUnsigned.mockResolvedValue({
      encryptedString: "4.wrapped",
    } as EncString);

    TestBed.configureTestingModule({
      providers: [
        { provide: KeyService, useValue: mock<KeyService>() },
        { provide: EncryptService, useValue: encryptService },
        { provide: I18nService, useValue: mock<I18nService>() },
      ],
    });
    component = TestBed.runInInjectionContext(() => new TestBulkConfirmComponent());
    await component.ngOnInit();
  });

  it("shows the other members' fingerprints when a public key is malformed", () => {
    expect(component.errorMessage()).toBeUndefined();
    expect(component.phrases()).toEqual(new Map([[VALID.id, "sticky-kettle-mural"]]));
  });

  it("confirms only the members whose fingerprint was shown", async () => {
    await component.submit();

    expect(component.postConfirmRequest).toHaveBeenCalledWith([{ id: VALID.id, key: "4.wrapped" }]);
  });
});

import { TestBed } from "@angular/core/testing";
import { ActivatedRoute } from "@angular/router";
import { mock } from "jest-mock-extended";
import { firstValueFrom, of, Subject } from "rxjs";

import {
  AccessService,
  AccessTokenView,
  ApiKeyKind,
  ServiceAccountService,
} from "@bitwarden/bit-sm";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogService, ToastService } from "@bitwarden/components";

import { AccessTokenComponent } from "./access-tokens.component";

describe("AccessTokenComponent", () => {
  it("excludes decrypt-only keys from the list", async () => {
    const accessService = { accessToken$: new Subject<void>(), getAccessTokens: jest.fn() };
    accessService.getAccessTokens.mockResolvedValue([
      { id: "a", kind: ApiKeyKind.AccessToken } as AccessTokenView,
      { id: "b", kind: ApiKeyKind.DecryptOnly } as AccessTokenView,
    ]);
    await TestBed.configureTestingModule({
      declarations: [AccessTokenComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { params: of({ organizationId: "o", serviceAccountId: "s" }) },
        },
        { provide: AccessService, useValue: accessService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: I18nService, useValue: mock<I18nService>() },
        {
          provide: ServiceAccountService,
          useValue: { serviceAccount$: new Subject<void>(), getByServiceAccountId: jest.fn() },
        },
        { provide: ToastService, useValue: mock<ToastService>() },
      ],
    })
      .overrideTemplate(AccessTokenComponent, "")
      .compileComponents();

    const component = TestBed.createComponent(AccessTokenComponent).componentInstance;
    component.ngOnInit();

    const tokens = await firstValueFrom(component.accessTokens$);
    expect(tokens.map((t) => t.id)).toEqual(["a"]);
  });
});

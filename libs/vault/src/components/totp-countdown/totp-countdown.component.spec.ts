import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";

import { BitTotpCountdownComponent } from "./totp-countdown.component";

describe("BitTotpCountdownComponent", () => {
  let fixture: ComponentFixture<BitTotpCountdownComponent>;
  let totpService: jest.Mocked<TotpService>;
  let sendCopyCode: jest.Mock;

  const totp1 = "totp-secret";
  const totp2 = "totp-secret-2";

  const mockTotpResponse1 = {
    code: "123456",
    period: 30,
  };

  const mockTotpResponse2 = {
    code: "987654",
    period: 10,
  };

  const setTotp = (totpKey: string | undefined) => {
    fixture.componentRef.setInput("totpKey", totpKey);
    fixture.detectChanges();
  };

  const totpInfo = () => (fixture.componentInstance as any).totpInfo();

  beforeEach(async () => {
    totpService = mock<TotpService>({
      getCode$: jest.fn().mockImplementation((totp) => {
        if (totp === totp1) {
          return of(mockTotpResponse1);
        }

        return of(mockTotpResponse2);
      }),
    });

    await TestBed.configureTestingModule({
      providers: [{ provide: TotpService, useValue: totpService }],
    }).compileComponents();

    fixture = TestBed.createComponent(BitTotpCountdownComponent);
    sendCopyCode = jest.fn();
    fixture.componentInstance.sendCopyCode.subscribe(sendCopyCode);
  });

  it("shows no countdown and emits nothing for an empty key", () => {
    setTotp("");

    expect(totpInfo()).toBeUndefined();
    expect(totpService.getCode$).not.toHaveBeenCalled();
    expect(sendCopyCode).not.toHaveBeenCalled();
  });

  it("shows no countdown when the key is undefined", () => {
    setTotp(undefined);

    expect(totpInfo()).toBeUndefined();
    expect(totpService.getCode$).not.toHaveBeenCalled();
  });

  it("sets totpInfo and emits sendCopyCode for a valid key", () => {
    setTotp(totp1);

    expect(totpService.getCode$).toHaveBeenCalledWith(totp1);
    expect(totpInfo().totpCode).toBe(mockTotpResponse1.code);
    expect(totpInfo().totpCodeFormatted).toBe("123 456");
    expect(sendCopyCode).toHaveBeenCalledWith({
      totpCode: "123456",
      totpCodeFormatted: "123 456",
    });
  });

  it("updates totpInfo and emits the new code when the key changes", () => {
    setTotp(totp1);
    sendCopyCode.mockClear();

    setTotp(totp2);

    expect(totpInfo().totpCode).toBe(mockTotpResponse2.code);
    expect(totpInfo().totpCodeFormatted).toBe("987 654");
    expect(sendCopyCode).toHaveBeenCalledWith({
      totpCode: "987654",
      totpCodeFormatted: "987 654",
    });
  });

  it("clears totpInfo when the key is cleared", () => {
    setTotp(totp1);

    setTotp("");

    expect(totpInfo()).toBeUndefined();
  });
});

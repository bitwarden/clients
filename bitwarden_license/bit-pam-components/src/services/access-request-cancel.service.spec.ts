import { mock, MockProxy } from "jest-mock-extended";
import { NEVER } from "rxjs";

import {
  AccessRequestSdkService,
  DefaultAccessRefreshService,
  PamUnreachableError,
} from "@bitwarden/bit-pam";
import type { AccessRequestId, CipherAccessStateView } from "@bitwarden/bit-pam";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessageSender } from "@bitwarden/common/platform/messaging";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService, ToastService } from "@bitwarden/components";

import { AccessRequestCancelService } from "./access-request-cancel.service";

const CIPHER_ID = "cipher-1";
const REQUEST_ID = "request-1" as unknown as AccessRequestId;

function state(overrides: Partial<CipherAccessStateView> = {}): CipherAccessStateView {
  return {
    cipherId: CIPHER_ID,
    activeLease: undefined,
    pendingRequest: undefined,
    approvedRequest: undefined,
    ...overrides,
  } as unknown as CipherAccessStateView;
}

describe("AccessRequestCancelService", () => {
  let requestsApi: MockProxy<AccessRequestSdkService>;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let i18nService: MockProxy<I18nService>;
  let logService: MockProxy<LogService>;
  let accessRefresh: DefaultAccessRefreshService;
  let service: AccessRequestCancelService;

  beforeEach(() => {
    requestsApi = mock<AccessRequestSdkService>();
    dialogService = mock<DialogService>();
    dialogService.openSimpleDialog.mockResolvedValue(true);
    toastService = mock<ToastService>();
    i18nService = mock<I18nService>();
    logService = mock<LogService>();
    // No push in these tests: the flow is exercised through local mutations only.
    accessRefresh = new DefaultAccessRefreshService(
      {
        accessChanged$: () => NEVER,
        approverInboxChanged$: () => NEVER,
      },
      mockAccountServiceWith("user-id" as UserId),
      mock<MessageSender>(),
    );
    i18nService.t.mockImplementation((key) => key);
    service = new AccessRequestCancelService(
      requestsApi,
      accessRefresh,
      dialogService,
      toastService,
      i18nService,
      logService,
    );
  });

  it("cancels the pending request, toasts success, and announces the change", async () => {
    requestsApi.getCipherAccessState.mockResolvedValue(
      state({ pendingRequest: { id: REQUEST_ID } as never }),
    );
    const announced = jest.spyOn(accessRefresh, "notifyAccessChanged");

    await service.cancelOutstandingRequest(CIPHER_ID);

    expect(requestsApi.cancelAccessRequest).toHaveBeenCalledWith(REQUEST_ID);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "pamCancelRequestCanceledToast" }),
    );
    expect(announced).toHaveBeenCalledWith(CIPHER_ID);
  });

  it("cancels an approved-but-unactivated request too", async () => {
    requestsApi.getCipherAccessState.mockResolvedValue(
      state({ approvedRequest: { id: REQUEST_ID } as never }),
    );

    await service.cancelOutstandingRequest(CIPHER_ID);

    expect(requestsApi.cancelAccessRequest).toHaveBeenCalledWith(REQUEST_ID);
  });

  it("describes the pending case in the confirmation", async () => {
    requestsApi.getCipherAccessState.mockResolvedValue(
      state({ pendingRequest: { id: REQUEST_ID } as never }),
    );

    await service.cancelOutstandingRequest(CIPHER_ID);

    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        title: { key: "pamCancelRequestTitle" },
        content: { key: "pamCancelRequestPendingConfirm" },
        cancelButtonText: { key: "pamKeepRequest" },
        type: "danger",
      }),
    );
  });

  it("describes the approved case in the confirmation", async () => {
    requestsApi.getCipherAccessState.mockResolvedValue(
      state({ approvedRequest: { id: REQUEST_ID } as never }),
    );

    await service.cancelOutstandingRequest(CIPHER_ID);

    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
      expect.objectContaining({ content: { key: "pamCancelRequestApprovedConfirm" } }),
    );
  });

  it("withdraws nothing when the confirmation is dismissed", async () => {
    requestsApi.getCipherAccessState.mockResolvedValue(
      state({ pendingRequest: { id: REQUEST_ID } as never }),
    );
    dialogService.openSimpleDialog.mockResolvedValue(false);

    await service.cancelOutstandingRequest(CIPHER_ID);

    expect(requestsApi.cancelAccessRequest).not.toHaveBeenCalled();
    expect(toastService.showToast).not.toHaveBeenCalled();
  });

  it("does nothing when no request is outstanding anymore", async () => {
    requestsApi.getCipherAccessState.mockResolvedValue(state());

    await service.cancelOutstandingRequest(CIPHER_ID);

    expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
    expect(requestsApi.cancelAccessRequest).not.toHaveBeenCalled();
    expect(toastService.showToast).not.toHaveBeenCalled();
  });

  it("toasts an error and still announces the change when the cancel fails", async () => {
    requestsApi.getCipherAccessState.mockResolvedValue(
      state({ pendingRequest: { id: REQUEST_ID } as never }),
    );
    requestsApi.cancelAccessRequest.mockRejectedValue(new Error("boom"));
    const announced = jest.spyOn(accessRefresh, "notifyAccessChanged");

    await service.cancelOutstandingRequest(CIPHER_ID);

    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error", message: "pendingStateCancelError" }),
    );
    expect(announced).toHaveBeenCalledWith(CIPHER_ID);
  });

  it("toasts the connectivity failure when the cancel never reaches the server", async () => {
    requestsApi.getCipherAccessState.mockResolvedValue(
      state({ pendingRequest: { id: REQUEST_ID } as never }),
    );
    requestsApi.cancelAccessRequest.mockRejectedValue(new PamUnreachableError("timeout"));

    await service.cancelOutstandingRequest(CIPHER_ID);

    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "pamServerUnreachable",
    });
  });

  it("keeps its own message when the server refuses the cancel", async () => {
    requestsApi.getCipherAccessState.mockResolvedValue(
      state({ pendingRequest: { id: REQUEST_ID } as never }),
    );
    requestsApi.cancelAccessRequest.mockRejectedValue(
      new Error("Received error message from server: [409] "),
    );

    await service.cancelOutstandingRequest(CIPHER_ID);

    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      message: "pendingStateCancelError",
    });
  });
});

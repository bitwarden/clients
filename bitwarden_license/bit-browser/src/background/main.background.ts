import { AccessLeasesSdkService, PamRevealedCipherService } from "@bitwarden/bit-pam";
import OssMainBackground from "@bitwarden/browser/background/main.background";

import { BrowserPamLeaseRefreshService } from "../pam/background/browser-pam-lease-refresh.service";
import { PamFillCipherPolicy } from "../pam/pam-fill-cipher-policy";

export default class MainBackground {
  private ossMain = new OssMainBackground({
    revealedCipherService: ({
      stateProvider,
      authService,
      cipherService,
      messageSender,
      logService,
    }) =>
      new PamRevealedCipherService(
        stateProvider,
        authService,
        cipherService,
        messageSender,
        logService,
      ),
    fillCipherPolicy: ({ cipherService, revealedCipherService }) =>
      new PamFillCipherPolicy(cipherService, revealedCipherService),
  });

  private pamLeaseRefreshService = new BrowserPamLeaseRefreshService(
    this.ossMain.stateProvider,
    this.ossMain.authService,
    this.ossMain.configService,
    this.ossMain.organizationService,
    new AccessLeasesSdkService(
      this.ossMain.sdkService,
      this.ossMain.accountService,
      this.ossMain.logService,
    ),
    this.ossMain.cipherService,
    this.ossMain.serverNotificationsService,
    this.ossMain.syncService,
    this.ossMain.messageListener,
    this.ossMain.taskSchedulerService,
    this.ossMain.logService,
  );

  async bootstrap() {
    await this.ossMain.bootstrap();
    this.pamLeaseRefreshService.start();
  }
}

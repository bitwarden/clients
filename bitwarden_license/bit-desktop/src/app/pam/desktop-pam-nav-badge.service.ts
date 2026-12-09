import { PamPendingCountService } from "@bitwarden/bit-pam-components";
import { PamNavBadgeService } from "@bitwarden/desktop/app/pam/pam-nav-badge.service";

export class DesktopPamNavBadgeService
  extends PamPendingCountService
  implements PamNavBadgeService {}

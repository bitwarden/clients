import { Injectable, inject } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ExportHelper, toSafeCsv } from "@bitwarden/vault-export-core";

import { AuditRow, auditDeviceLabel } from "./access-audit-row";
import { AuditExport } from "./audit.export";

const FILE_NAME_PREFIX = "pam_audit";

/** ISO 8601 in the exporter's time zone, with its offset: "2026-11-04T15:30:05.000+05:30". */
function toLocalIsoString(date: Date): string {
  const offsetMinutes = -date.getTimezoneOffset();
  const wallClock = new Date(date.getTime() + offsetMinutes * 60_000).toISOString().slice(0, -1);
  const sign = offsetMinutes < 0 ? "-" : "+";
  const absMinutes = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absMinutes / 60)).padStart(2, "0");
  const minutes = String(absMinutes % 60).padStart(2, "0");
  return `${wallClock}${sign}${hours}:${minutes}`;
}

/** Builds the CSV in memory from rows the caller has already fetched. */
@Injectable({ providedIn: "root" })
export class AuditExportService {
  private readonly i18nService = inject(I18nService);

  getAuditExport(rows: AuditRow[]): string {
    return toSafeCsv(rows.map((row) => this.toAuditExport(row)));
  }

  getFileName(): string {
    return ExportHelper.getFileName(FILE_NAME_PREFIX, "csv");
  }

  toAuditExport(row: AuditRow): AuditExport {
    return {
      timestamp: toLocalIsoString(row.occurredAt),
      event: this.i18nService.t(row.kindLabelKey),
      actorName: row.actor ?? "",
      actorEmail: row.actorEmail ?? "",
      requesterName: row.requester ?? "",
      requesterEmail: row.requesterEmail ?? "",
      itemName: row.cipherName ?? "",
      collectionName: row.collectionName ?? "",
      ruleName: row.ruleName ?? "",
      targetSystemName: row.targetSystemName ?? "",
      accessConnectorName: row.accessConnectorName ?? "",
      grantedDuration: row.duration ?? "",
      extendedUntil: row.extendedUntil == null ? "" : toLocalIsoString(new Date(row.extendedUntil)),
      detail: row.detail ?? "",
      automated: row.automated,
      incomplete: row.inDoubt,
      ipAddress: row.ipAddress ?? "",
      device: auditDeviceLabel(row.deviceType, this.i18nService) ?? "",
      requestId: row.requestId ?? "",
      leaseId: row.leaseId ?? "",
    };
  }
}

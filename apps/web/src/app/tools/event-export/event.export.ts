import { EventView, EventType } from "@bitwarden/common/dirt/event-logs";

export class EventExport {
  message: string;
  appIcon: string;
  appName: string;
  userId: string;
  userName: string;
  userEmail: string;
  date: string;
  ip: string;
  type: string;
  installationId: string;
  // Appended last so existing CSV imports that rely on column order keep working.
  itemName: string | undefined;

  constructor(event: EventView, itemName?: string) {
    this.message = event.humanReadableMessage;
    this.appIcon = event.appIcon;
    this.appName = event.appName;
    this.userId = event.userId;
    this.userName = event.userName;
    this.userEmail = event.userEmail;
    this.date = event.date;
    this.ip = event.ip;
    this.type = EventType[event.type];
    this.installationId = event.installationId;
    this.itemName = itemName;
  }
}

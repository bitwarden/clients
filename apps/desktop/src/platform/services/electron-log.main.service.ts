// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import * as path from "path";

import { ipcMain } from "electron";
import log from "electron-log/main";

import { LogLevelType } from "@bitwarden/common/platform/enums/log-level-type.enum";
import { ConsoleLogService as BaseLogService } from "@bitwarden/common/platform/services/console-log.service";
import { logging } from "@bitwarden/desktop-napi";
import { LogRecorder } from "@bitwarden/logging";

import { isDev } from "../../utils";

export class ElectronLogMainService extends BaseLogService {
  constructor(
    protected filter: (level: LogLevelType) => boolean = null,
    private logDir: string = null,
    recorder: LogRecorder = null,
  ) {
    super(isDev(), filter, recorder);

    if (log.transports == null) {
      return;
    }

    log.transports.file.level = isDev() ? "debug" : "info";
    if (this.logDir != null) {
      log.transports.file.resolvePathFn = () => path.join(this.logDir, "app.log");
    }
    log.initialize();

    ipcMain.handle("ipc.log", (_event, { level, message, optionalParams }) => {
      // The renderer has already recorded this event in its own buffer.
      this.writeToLog(level, message, ...optionalParams);
    });

    logging.initNapiLog((error, level, message) => this.writeNapiLog(level, message));
  }

  private writeNapiLog(level: logging.LogLevel, message: string) {
    let levelType: LogLevelType;

    switch (level) {
      // There's no trace level here, so trace lines are logged as debug, the closest level
      case logging.LogLevel.Trace:
      case logging.LogLevel.Debug:
        levelType = LogLevelType.Debug;
        break;
      case logging.LogLevel.Warn:
        levelType = LogLevelType.Warning;
        break;
      case logging.LogLevel.Error:
        levelType = LogLevelType.Error;
        break;
      default:
        levelType = LogLevelType.Info;
        break;
    }

    this.write(levelType, "[NAPI] " + message);
  }

  write(level: LogLevelType, message?: any, ...optionalParams: any[]) {
    this.tee(level, message, ...optionalParams);
    this.writeToLog(level, message, ...optionalParams);
  }

  private writeToLog(level: LogLevelType, message?: any, ...optionalParams: any[]) {
    if (this.filter != null && this.filter(level)) {
      return;
    }

    switch (level) {
      case LogLevelType.Debug:
        log.debug(message, ...optionalParams);
        break;
      case LogLevelType.Info:
        log.info(message, ...optionalParams);
        break;
      case LogLevelType.Warning:
        log.warn(message, ...optionalParams);
        break;
      case LogLevelType.Error:
        log.error(message, ...optionalParams);
        break;
      default:
        break;
    }
  }
}

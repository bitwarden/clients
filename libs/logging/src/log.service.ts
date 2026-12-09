import { LogLevel } from "./log-level";
import { Measurement } from "./measurement";

export abstract class LogService {
  abstract debug(message?: any, ...optionalParams: any[]): void;
  abstract info(message?: any, ...optionalParams: any[]): void;
  abstract warning(message?: any, ...optionalParams: any[]): void;
  abstract error(message?: any, ...optionalParams: any[]): void;
  abstract write(level: LogLevel, message?: any, ...optionalParams: any[]): void;

  /**
   * Enables or disables the attached recorder. Only the first call has an effect.
   * No-op if no recorder is attached.
   */
  enableRecorder(enabled: boolean): void {
    // Nothing to record into by default.
  }

  /**
   * Resolves with whether the attached recorder records, once that has been decided
   * (see {@link enableRecorder}). Resolves `false` if no recorder is attached.
   *
   * Stays pending until the decision is made, which may be never (for example when the
   * server config can't be fetched), so don't await it on startup or another critical path.
   *
   * This only says whether logs are recorded, not that they are safe to log: everything
   * written still goes to the console and, on desktop, to the log file.
   */
  recorderEnabled(): Promise<boolean> {
    return Promise.resolve(false);
  }

  /**
   * Helper wrapper around `performance.measure` to log a measurement. Should also debug-log the data.
   *
   * @param start Start time of the measurement.
   * @param trackGroup A track-group for the measurement, should generally be the domain or flow, e.g. `"Unlock"`.
   * @param track A track for the measurement, should be the sub-area within the group, e.g. `"Crypto"`.
   * @param measureName A descriptive name for the measurement.
   * @param properties Additional properties to include.
   */
  abstract measure(
    start: DOMHighResTimeStamp,
    trackGroup: string,
    track: string,
    measureName: string,
    properties?: [string, any][],
  ): PerformanceMeasure;

  /**
   * Starts a measurement now. Call {@link Measurement.finish} to record it as a DevTools track
   * entry and debug-log it.
   *
   * @param trackGroup A track-group for the measurement, should generally be the domain or flow, e.g. `"Unlock"`.
   * @param track A track for the measurement, should be the sub-area within the group, e.g. `"Crypto"`.
   * @param measureName The entry name shown on the track, without a track prefix, e.g. `"Decrypt User Keys"`.
   */
  abstract startMeasurement(trackGroup: string, track: string, measureName: string): Measurement;

  /**
   * Helper wrapper around `performance.mark` to log a mark. Should also debug-log the data.
   *
   * @param name Name of the mark to create.
   */
  abstract mark(name: string): PerformanceMark;
}

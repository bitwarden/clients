import { LogLevel } from "./log-level";

/**
 * A framework-agnostic sink that receives every log event teed from
 * {@link ConsoleLogService.write}. Implementations forward events to an external
 * store (e.g. the SDK Flight Recorder buffer) without changing the `LogService`
 * public API.
 */
export interface LogRecorder {
  /**
   * Records a single log event. Fire-and-forget: this must never throw and must
   * not log via `LogService` (doing so risks a feedback loop). Callers guard the
   * call regardless, so a throwing implementation drops events rather than
   * breaking the log call.
   */
  record(level: LogLevel, message?: any, ...optionalParams: any[]): void;

  /**
   * Enables or disables recording. Only the first call has an effect. Events are
   * queued until then, so a recorder that is never enabled records nothing.
   */
  setEnabled(enabled: boolean): void;

  /**
   * Resolves once it is known whether this recorder records: with the value of the
   * first {@link setEnabled} call, or `false` if the recorder fails before that call (for
   * example when the SDK can't load). Stays pending until then. A failure after the first
   * call doesn't change the result.
   */
  whenDecided(): Promise<boolean>;
}

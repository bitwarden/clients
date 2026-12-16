/**
 * One line of the operation dialog. A handler fills every value from what the desktop looked up
 * itself, except a value the agent supplied: those carry `fromAgent`, and the dialog labels them
 * as an unverified description.
 */
export type AgentOperationRow = {
  /** Already translated. */
  label: string;
  value?: string;
  /** For a change: what it is now and what it becomes. */
  before?: string;
  after?: string;
  /** Shown as dots until the user reveals it. */
  masked?: boolean;
  fromAgent?: boolean;
  /** A list shown in full under one label, such as collection names. */
  values?: string[];
  /**
   * "consequence": what allowing does, in plain words. Shown first.
   * "withheld": what the request does not give the app. Shown right under the consequence.
   * Never set either on a value the agent supplied.
   */
  kind?: "consequence" | "withheld";
};

export type AgentOperationSeverity = "info" | "warn" | "danger";

/** What the dialog shows for one operation. Every string is already translated and cleaned. */
export type AgentOperationSummary = {
  severity: AgentOperationSeverity;
  title: string;
  rows: AgentOperationRow[];
  /** True when a master password prompt follows the approval. */
  reprompts?: boolean;
  /**
   * Text the user has to type before Allow works, for a change that cannot be taken back easily.
   * It comes from what the desktop looked up, never from the agent.
   */
  confirmText?: string;
};

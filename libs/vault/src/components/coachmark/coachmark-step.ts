import { PositionIdentifier } from "@bitwarden/components";

/** Identifies a specific step in the coachmark tour */
export type CoachmarkStepId =
  | "importData"
  | "addItem"
  | "shareWithCollections"
  | "monitorSecurity"
  | "switchProducts"
  | "vaultList"
  /** Used by the VFO1 walkthrough and extension vault tour. The new-user tour uses `shareWithCollections`. */
  | "sharedFolders"
  | "filters"
  //extension vault tour
  | "switchVaults";

/** Configuration for a single coachmark step */
export interface CoachmarkStep {
  /** Unique identifier for this step */
  id: CoachmarkStepId;

  /** Title displayed in the coachmark popover */
  titleKey: string;

  /** Description/content displayed in the coachmark popover */
  descriptionKey: string;

  /** Position of the popover relative to the anchor */
  position: PositionIdentifier;

  /** Optional URL for "Learn more" link */
  learnMoreUrl?: string;

  /** Whether this step is only shown to organizational users */
  requiresOrganization?: boolean;

  /** Whether this step is only shown to users with at least one collection */
  requiresCollections?: boolean;

  /** Route to navigate to before showing this step */
  route?: string;

  /**
   * Whether this step anchors a side-nav entry. A collapsed rail renders none, so the tour opens
   * the nav before the step starts.
   */
  opensSideNav?: boolean;
}

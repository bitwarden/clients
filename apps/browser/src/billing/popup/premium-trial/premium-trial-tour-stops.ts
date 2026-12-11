import {
  BitSvg,
  PremiumTrialTourArchive,
  PremiumTrialTourFileAttachments,
  PremiumTrialTourHealth,
  PremiumTrialTourSendFiles,
  PremiumTrialTourShareViaLink,
} from "@bitwarden/assets/svg";
import { PositionIdentifier } from "@bitwarden/components";

import { PremiumTrialFeature } from "./premium-trial-progress.service";
import { PremiumTrialCoachMark, PremiumTrialExploreCoachMark } from "./premium-trial-tour.service";

/**
 * Something set into a coach mark's body where its translation has a placeholder: the name of a
 * menu option in bold, or the icon of an item's "More options" button.
 */
export type BodyInsert = { bold: string } | "moreOptionsIcon";

/** A piece of a coach mark's body. A bold part carries the key of the text to translate. */
export type BodyPart =
  { kind: "text"; text: string } | { kind: "bold"; key: string } | { kind: "moreOptionsIcon" };

export type TourStop = {
  titleKey: string;
  bodyKey: string;
  /** What goes at the body's placeholders, in their order. At most three. */
  bodyInserts?: BodyInsert[];
  /** The design's illustration, shown above the title. Decorative. */
  illustration: BitSvg;
  /** Finds the element in the popup that the coach mark points at. */
  anchorSelector: string;
  position: PositionIdentifier;
};

/**
 * Stand in for the inserts while a body is translated, to find where each goes. From the private
 * use area, so none can be part of a translation.
 */
export const INSERT_MARKS = ["\uE000", "\uE001", "\uE002"];
const INSERT_MARK_PATTERN = /([\uE000-\uE002])/;

/** The first item in the list stands for "any item". */
const FIRST_ITEM_MORE_OPTIONS = "app-item-more-options button";

export const TOUR_STOPS: Record<PremiumTrialCoachMark, TourStop> = {
  [PremiumTrialFeature.Health]: {
    titleKey: "premiumTrialTourHealthTitle",
    bodyKey: "premiumTrialTourHealthBody",
    illustration: PremiumTrialTourHealth,
    anchorSelector: 'bit-bottom-navigation [data-nav-page="/tabs/health"]',
    // Health is the fourth of five tabs. Centred on it, the coach mark would run off the popup
    // and be pushed back in, which leaves its arrow, fixed at the middle, off the tab. Opening
    // towards the start keeps the arrow on Health at the popup's default and wide widths. At the
    // narrow width the coach mark fills the popup and no placement puts the arrow on the tab.
    position: "above-end",
  },
  [PremiumTrialFeature.ShareViaLink]: {
    titleKey: "premiumTrialTourShareTitle",
    bodyKey: "premiumTrialTourShareBody",
    bodyInserts: [{ bold: "shareViaLink" }],
    illustration: PremiumTrialTourShareViaLink,
    anchorSelector: FIRST_ITEM_MORE_OPTIONS,
    position: "above-end",
  },
  [PremiumTrialFeature.SendFiles]: {
    titleKey: "premiumTrialTourSendTitle",
    bodyKey: "premiumTrialTourSendBody",
    illustration: PremiumTrialTourSendFiles,
    anchorSelector: 'bit-bottom-navigation [data-nav-page="/tabs/send"]',
    position: "above-center",
  },
  [PremiumTrialExploreCoachMark.FileAttachments]: {
    titleKey: "premiumTrialTourAttachmentsTitle",
    bodyKey: "premiumTrialTourAttachmentsBody",
    bodyInserts: ["moreOptionsIcon", { bold: "edit" }, { bold: "attachments" }],
    illustration: PremiumTrialTourFileAttachments,
    anchorSelector: FIRST_ITEM_MORE_OPTIONS,
    position: "above-end",
  },
  [PremiumTrialExploreCoachMark.Archive]: {
    titleKey: "premiumTrialTourArchiveTitle",
    bodyKey: "premiumTrialTourArchiveBody",
    bodyInserts: ["moreOptionsIcon", { bold: "archiveVerb" }],
    illustration: PremiumTrialTourArchive,
    anchorSelector: FIRST_ITEM_MORE_OPTIONS,
    position: "above-end",
  },
};

/**
 * Splits a translated body where its insert marks are, so a menu option's name can be set in bold
 * and an icon set inline without markup in the translation. `text` is the body translated with
 * `INSERT_MARKS` as its placeholders; the nth mark is replaced by the nth insert.
 */
export function splitBody(text: string, inserts: BodyInsert[]): BodyPart[] {
  return text
    .split(INSERT_MARK_PATTERN)
    .filter((part) => part !== "")
    .map((part): BodyPart => {
      const insert = inserts[INSERT_MARKS.indexOf(part)];
      if (insert == null) {
        return { kind: "text", text: part };
      }
      return insert === "moreOptionsIcon"
        ? { kind: "moreOptionsIcon" }
        : { kind: "bold", key: insert.bold };
    });
}

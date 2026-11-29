import { BitwardenIcon } from "@bitwarden/components";

export const PERSONAL_FOLDER_ICONS = [
  { id: "star", icon: "bwi-star", label: "folderIconStar" },
  { id: "family", icon: "bwi-family", label: "folderIconFamily" },
  { id: "globe", icon: "bwi-globe", label: "folderIconGlobe" },
  { id: "card", icon: "bwi-credit-card", label: "folderIconCard" },
  { id: "key", icon: "bwi-key", label: "folderIconKey" },
] as const satisfies readonly { id: string; icon: BitwardenIcon; label: string }[];

export function resolveFolderIcon(id?: string): BitwardenIcon {
  return PERSONAL_FOLDER_ICONS.find((option) => option.id === id)?.icon ?? "bwi-folder";
}

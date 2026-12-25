import { css } from "@emotion/css";
import { html } from "lit";

import { Theme } from "@bitwarden/common/platform/enums";

import { Globe } from "../../../content/components/icons";

export type CipherIconProps = {
  color: string;
  size: string;
  theme: Theme;
  uri?: string;
};

/**
 * @param {string} props.color contextual color override if no icon URI is available
 * @param {string} props.size valid CSS `width` value, represents the width-basis of the graphic, with height maintaining original aspect-ratio
 */
export function CipherIcon({ color, size, theme, uri }: CipherIconProps) {
  const iconClass = cipherIconStyle({ width: size });

  if (!uri) {
    return html`<span class=${iconClass}>${Globe({ color, theme })}</span>`;
  }

  return html`
    <img
      class=${iconClass}
      src=${uri}
      alt=""
      @error=${handleCipherImageError}
      @load=${handleCipherImageLoad}
    />
    <span class=${iconClass} style="display: none;">${Globe({ color, theme })}</span>
  `;
}

/**
 * Hides a favicon that failed to load and reveals the globe fallback rendered
 * next to it. The image stays hidden until a later `load` event (e.g. a new
 * `src`) proves the icon is available again.
 */
function handleCipherImageError(event: Event) {
  const image = event.target as HTMLImageElement;
  image.style.display = "none";
  const fallback = image.nextElementSibling as HTMLElement | null;
  if (fallback) {
    fallback.style.display = "";
  }
}

/**
 * Restores a favicon that loaded successfully and hides the globe fallback.
 * This also resets the state after a previous failure when the `src` changes
 * to a different icon.
 */
function handleCipherImageLoad(event: Event) {
  const image = event.target as HTMLImageElement;
  image.style.display = "";
  const fallback = image.nextElementSibling as HTMLElement | null;
  if (fallback) {
    fallback.style.display = "none";
  }
}

const cipherIconStyle = ({ width }: { width: string }) => css`
  width: ${width};
  height: fit-content;
  max-height: 24px; /* fallback for Safari */
`;

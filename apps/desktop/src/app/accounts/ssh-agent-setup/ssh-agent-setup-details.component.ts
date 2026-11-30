import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

import {
  DisclosureComponent,
  DisclosureTriggerForDirective,
  LinkModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SshAgentFact } from "./ssh-agent-setup-text";

/** A piece of text, and whether a line may break inside it or after it. */
export interface SshAgentPathToken {
  text: string;
  /** A word, such as a file name, stays on one line, so it doesn't break at its hyphens. */
  nowrap: boolean;
  /** A line may break after this token, which is a slash. */
  breakAfter: boolean;
}

/**
 * Splits text into words and spaces, and marks where a line may break: at spaces and after each
 * slash, never inside a word. A browser would otherwise break a file name such as
 * ".bitwarden-ssh-agent.sock" at its hyphens.
 */
export function toPathTokens(text: string): SshAgentPathToken[] {
  return text.split(/(?<=\/)/).flatMap((part) => {
    const tokens = part.split(/(\s+)/).filter((token) => token !== "");
    return tokens.map((token, i) => ({
      text: token,
      nowrap: !/^\s+$/.test(token),
      breakAfter: i === tokens.length - 1 && token.endsWith("/"),
    }));
  });
}

/** Renders text unchanged but lets long paths wrap after each slash instead of inside a name. */
@Component({
  selector: "app-ssh-agent-setup-path",
  template: `@for (token of tokens(); track $index) {
    <span [class.tw-whitespace-nowrap]="token.nowrap">{{ token.text }}</span>
    @if (token.breakAfter) {
      <wbr />
    }
  }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SshAgentSetupPathComponent {
  readonly text = input.required<string>();
  protected readonly tokens = computed(() => toPathTokens(this.text()));
}

/** A collapsed "Technical details" disclosure with one wrapped label and value per fact. Only the values are monospace. */
@Component({
  selector: "app-ssh-agent-setup-details",
  templateUrl: "ssh-agent-setup-details.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DisclosureComponent,
    DisclosureTriggerForDirective,
    I18nPipe,
    LinkModule,
    SshAgentSetupPathComponent,
    TypographyModule,
  ],
})
export class SshAgentSetupDetailsComponent {
  readonly facts = input.required<SshAgentFact[]>();
  /** Keeps element ids unique when several disclosures are on screen. */
  readonly scope = input.required<string>();
}

import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";

import { SshAgentSetupPathComponent, toPathTokens } from "./ssh-agent-setup-details.component";

@Component({
  selector: "app-test-host",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SshAgentSetupPathComponent],
  template: `<app-ssh-agent-setup-path [text]="text" />`,
})
class TestHostComponent {
  text = "";
}

describe("toPathTokens", () => {
  it("keeps a file name with hyphens in one word that does not wrap", () => {
    const tokens = toPathTokens("~/.bitwarden-ssh-agent.sock");

    expect(tokens.map((t) => t.text)).toEqual(["~/", ".bitwarden-ssh-agent.sock"]);
    expect(tokens.every((t) => t.nowrap)).toBe(true);
  });

  it("allows a break after each slash and nowhere else in a path", () => {
    const tokens = toPathTokens("/Users/jane/.bitwarden-ssh-agent.sock");

    expect(tokens.filter((t) => t.breakAfter).map((t) => t.text)).toEqual(["/", "Users/", "jane/"]);
  });

  it("splits the export line into words that can't break, with breaking spaces between them", () => {
    const tokens = toPathTokens(
      "export SSH_AUTH_SOCK=~/.bitwarden-ssh-agent.sock # Added by Bitwarden",
    );

    expect(tokens.map((t) => t.text).join("")).toBe(
      "export SSH_AUTH_SOCK=~/.bitwarden-ssh-agent.sock # Added by Bitwarden",
    );
    expect(tokens.map((t) => t.text)).toContain(".bitwarden-ssh-agent.sock");
    expect(tokens.filter((t) => !t.nowrap).every((t) => t.text.trim() === "")).toBe(true);
    expect(tokens.find((t) => t.text === ".bitwarden-ssh-agent.sock")?.nowrap).toBe(true);
  });
});

describe("SshAgentSetupPathComponent", () => {
  let fixture: ComponentFixture<TestHostComponent>;

  beforeEach(() => {
    fixture = TestBed.createComponent(TestHostComponent);
  });

  it("renders the text unchanged, with the file name in a nowrap span and a break after slashes", () => {
    fixture.componentInstance.text = "export A=~/.bitwarden-ssh-agent.sock # x";
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.textContent).toBe("export A=~/.bitwarden-ssh-agent.sock # x");
    const nowrap = Array.from(el.querySelectorAll("span.tw-whitespace-nowrap")).map(
      (span) => span.textContent,
    );
    expect(nowrap).toContain(".bitwarden-ssh-agent.sock");
    expect(el.querySelectorAll("wbr")).toHaveLength(1);
  });
});

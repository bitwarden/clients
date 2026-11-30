import { readdirSync, readFileSync } from "fs";
import { join } from "path";

import { TranslationService } from "@bitwarden/common/platform/services/translation.service";

interface Message {
  message: string;
  placeholders?: Record<string, { content: string }>;
}

const MESSAGES_PATH = join(__dirname, "../../../locales/en/messages.json");
const messages: Record<string, Message> = JSON.parse(readFileSync(MESSAGES_PATH, "utf8"));
const setupKeys = Object.keys(messages).filter((key) => key.startsWith("sshAgentSetup"));

class TestTranslationService extends TranslationService {
  translationLocale = "en";
}

/** Runs messages through the same loader and substitution as the app. */
async function createTranslationService() {
  const service = new TestTranslationService("en", "locales", async () => messages);
  await service.init();
  return service;
}

const placeholderCount = (message: Message) => Object.keys(message.placeholders ?? {}).length;

describe("ssh agent setup messages", () => {
  it("has messages to check", () => {
    expect(setupKeys.length).toBeGreaterThan(0);
  });

  it.each(setupKeys)("%s defines a placeholder for every $TOKEN$ in its text", (key) => {
    const tokens = [...messages[key].message.matchAll(/\$([A-Za-z0-9_]+)\$/g)].map((m) => m[1]);
    const defined = Object.keys(messages[key].placeholders ?? {}).map((name) => name.toUpperCase());

    expect([...new Set(tokens)].sort()).toEqual([...defined].sort());
  });

  it.each(setupKeys)("%s numbers its placeholders $1, $2, $3 in order", (key) => {
    const contents = Object.values(messages[key].placeholders ?? {}).map((p) => p.content);

    expect(contents.sort()).toEqual(
      Array.from({ length: contents.length }, (_, index) => `$${index + 1}`),
    );
  });

  it.each(setupKeys)("%s renders without leftover tokens when given its values", async (key) => {
    const service = await createTranslationService();
    const values = ["one", "two", "three"].slice(0, placeholderCount(messages[key]));

    const rendered = service.t(key, ...(values as [string?, string?, string?]));

    expect(rendered).not.toBe("");
    expect(rendered).not.toMatch(/\$[A-Z0-9_]+\$|__\$\d__|\$\d/);
    values.forEach((value) => expect(rendered).toContain(value));
  });

  it("shows the value of a path placeholder in the review bullets", async () => {
    const service = await createTranslationService();

    expect(service.t("sshAgentSetupChangeAddSshConfig", "~/.ssh/config")).toBe(
      "Update ~/.ssh/config so ssh and git use your vault keys.",
    );
    expect(service.t("sshAgentSetupChangeAddShell", "~/.zshrc")).toContain("~/.zshrc");
  });

  it("shows the agent name in the choice", async () => {
    const service = await createTranslationService();

    expect(service.t("sshAgentSetupChoiceCurrent", "your current agent")).toBe(
      "Keep your current agent",
    );
    expect(service.t("sshAgentSetupChoiceBitwardenHint", "your current agent")).toContain(
      "instead of your current agent",
    );
  });

  describe("attention copy", () => {
    const attentionKeys = setupKeys.filter((key) =>
      /^sshAgentSetup(Attention\w+Title|Detail|AgentOff|Verify\w+Title)/.test(key),
    );
    const sentence = (text: string) =>
      text
        .trim()
        .toLowerCase()
        .replace(/[.\s]+$/, "");

    it.each([
      ["sshAgentSetupAgentOffTitle", "sshAgentSetupDetailAgentOff"],
      ["sshAgentSetupVerifyNoResponseTitle", "sshAgentSetupDetailNotResponding"],
      ["sshAgentSetupVerifySshOtherAgentTitle", "sshAgentSetupDetailSshOtherAgent"],
      ["sshAgentSetupAttentionShellOtherAgentTitle", "sshAgentSetupDetailShellOtherAgent"],
      ["sshAgentSetupVerifySshNotConnectedTitle", "sshAgentSetupDetailNotConnected"],
      ["sshAgentSetupVerifyShellNotConnectedTitle", "sshAgentSetupDetailShellNotConnected"],
      ["sshAgentSetupAttentionStartAddressInUseTitle", "sshAgentSetupDetailStartAddressInUse"],
      ["sshAgentSetupAttentionStartBridgeTitle", "sshAgentSetupDetailStartBridge"],
    ])("%s is not repeated in the first sentence of its body %s", async (titleKey, bodyKey) => {
      const service = await createTranslationService();
      const title = sentence(service.t(titleKey));
      const firstSentence = sentence(service.t(bodyKey).split(/(?<=\.)\s/)[0]);

      expect(firstSentence).not.toBe(title);
    });

    it("says the agent is not running or not responding, and what to do", async () => {
      const service = await createTranslationService();

      expect(service.t("sshAgentSetupVerifyNoResponseTitle")).toBe(
        "SSH agent isn't running or responding",
      );
      expect(service.t("sshAgentSetupDetailNotResponding")).toContain(
        "turn the SSH agent off and on",
      );
    });

    it.each(["sshAgentSetupDetailStartAddressInUseMas", "sshAgentSetupDetailStartBridgeMas"])(
      "%s tells the user to quit and open Bitwarden, and never mentions a restart button",
      async (key) => {
        const service = await createTranslationService();
        const text = service.t(key);

        expect(text.toLowerCase()).toContain("quit bitwarden");
        expect(text.toLowerCase()).not.toContain("restart");
      },
    );

    it("tells the user to select the Restart Bitwarden button only in the standard wording", async () => {
      const service = await createTranslationService();

      expect(service.t("sshAgentSetupDetailStartBridge")).toContain("Restart Bitwarden");
      expect(service.t("sshAgentSetupDetailStartAddressInUse")).toContain(
        "select Restart Bitwarden",
      );
    });

    it("has no two attention messages with the same text", async () => {
      const service = await createTranslationService();
      const texts = attentionKeys.map((key) => service.t(key, "one", "two", "three"));

      expect(new Set(texts).size).toBe(texts.length);
    });
  });

  describe("keys defined for the feature", () => {
    const sourceDirectories = [
      join(__dirname),
      join(__dirname, "../../../autofill/main"),
      join(__dirname, "../../../autofill/models"),
    ];
    const sources = sourceDirectories
      .flatMap((dir) => readdirSync(dir).map((file) => join(dir, file)))
      .filter((file) => /ssh-agent-setup.*\.(ts|html)$/.test(file) && !file.endsWith(".spec.ts"));
    const sourceText = sources.map((file) => readFileSync(file, "utf8")).join("\n");
    const definedKeys = Object.keys(messages).filter((key) => key.startsWith("sshAgentSetup"));

    it("finds the keys", () => {
      expect(definedKeys.length).toBeGreaterThan(0);
    });

    it.each(definedKeys)("%s is used by the feature", (key) => {
      expect(sourceText).toMatch(new RegExp(`\\b${key}\\b`));
    });
  });
});

import { cache } from "@emotion/css";

import { ThemeTypes } from "@bitwarden/common/platform/enums";

import { litValues } from "../../lit-stories/lit-values";
import { mockI18n, mockPasswordGeneratorI18n } from "../../lit-stories/mock-data";
import { ColorizedPassword } from "../colorized-password";

jest.mock("lit", () => jest.requireActual("../../lit-stories/lit-jest-mocks").litMock);

describe("ColorizedPassword", () => {
  const ARIA_LABEL_SLOT = 1;
  const CHARACTERS_SLOT = 2;

  it("builds an aria-label describing letters, numbers, and special characters", () => {
    const values = litValues(
      ColorizedPassword({
        password: "aB1#",
        theme: ThemeTypes.Light,
        i18n: mockPasswordGeneratorI18n,
      }),
    );

    expect(values[ARIA_LABEL_SLOT]).toBe(
      `${mockI18n.generatedPassword}: ${mockI18n.lowercaseAriaLabel} a ${mockI18n.uppercaseAriaLabel} B 1 ${mockI18n.hashSignCharacterDescriptor} `,
    );
  });

  it("falls back to the raw character when no descriptor exists", () => {
    const values = litValues(
      ColorizedPassword({
        password: "?",
        theme: ThemeTypes.Light,
        i18n: { ...mockPasswordGeneratorI18n, characterDescriptors: {} },
      }),
    );

    expect(values[ARIA_LABEL_SLOT]).toBe(`${mockI18n.generatedPassword}: ? `);
  });

  it("preserves spaces with white-space: pre so flex character items do not collapse", () => {
    const values = litValues(
      ColorizedPassword({
        password: "a b",
        theme: ThemeTypes.Light,
        i18n: {
          ...mockPasswordGeneratorI18n,
          characterDescriptors: {
            ...mockPasswordGeneratorI18n.characterDescriptors,
            spaceCharacterDescriptor: "space",
          },
        },
      }),
    );

    const characters = values[CHARACTERS_SLOT] as [string, string][];
    const [spaceClass, spaceChar] = characters[1];

    expect(spaceChar).toBe(" ");
    expect(cache.registered[spaceClass]).toMatch(/white-space:\s*pre;/);
    expect(values[ARIA_LABEL_SLOT]).toBe(
      `${mockI18n.generatedPassword}: ${mockI18n.lowercaseAriaLabel} a space ${mockI18n.lowercaseAriaLabel} b `,
    );
  });
});

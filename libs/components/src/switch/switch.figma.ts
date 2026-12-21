// url=https://www.figma.com/design/Zt3YSeb6E6lebAffrNLa0h/Tailwind-Component-Library?node-id=30193-3688
// source=libs/components/src/switch/switch.component.ts
// component=SwitchComponent
import figma from "figma";

const instance = figma.selectedInstance;

const selected = instance.getEnum("Selected", { Off: false, On: true });
// Default, Hover and Focus are interaction states with no input; only Disabled maps.
const disabled = instance.getEnum("State", {
  Default: false,
  Hover: false,
  Focus: false,
  Disabled: true,
});

const label = instance.findText("Label");
const labelText = label.type === "TEXT" ? label.textContent : "";
const hint = instance.findText("Message", { traverseInstances: true });
const hintText = hint.type === "TEXT" ? hint.textContent : "";

export default {
  example: figma.code`<bit-form-control>
  <bit-switch${selected ? ' [selected]="true"' : ""}${disabled ? " disabled" : ""}></bit-switch>
  <bit-label>${labelText}</bit-label>${
    hintText
      ? figma.code`
  <bit-hint>${hintText}</bit-hint>`
      : ""
  }
</bit-form-control>`,
  imports: ['import { FormControlModule, SwitchComponent } from "@bitwarden/components";'],
  id: "bit-switch",
  metadata: { nestable: true },
};

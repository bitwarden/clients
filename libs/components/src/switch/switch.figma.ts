// url=https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/Bitwarden-Product-Design-System?node-id=40001048-6323
// source=libs/components/src/switch/switch.component.ts
// component=SwitchComponent
import figma from "figma";

const instance = figma.selectedInstance;

const selected = instance.getEnum("Status", { Unselected: false, Selected: true });
// Default, Hover and Focus are interaction states with no input; only Inactive maps.
const disabled = instance.getEnum("State", {
  Default: false,
  Hover: false,
  Focus: false,
  Inactive: true,
});

const label = instance.findText("Label");
const labelText = label.type === "TEXT" ? label.textContent : "";
// The hint's text layer is also named "Label", so look inside the Hint instance.
const hintInstance = instance.getBoolean("Show hint") ? instance.findInstance("Hint") : null;
const hint = hintInstance?.type === "INSTANCE" ? hintInstance.findText("Label") : null;
const hintText = hint?.type === "TEXT" ? hint.textContent : "";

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

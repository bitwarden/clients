import { importProvidersFrom } from "@angular/core";
import { FormControl, FormGroup, ReactiveFormsModule } from "@angular/forms";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { CheckboxModule, FormFieldModule } from "@bitwarden/components";

import { PreloadedEnglishI18nModule } from "../../../../../core/tests";

import { NestedCheckboxComponent } from "./nested-checkbox.component";

export default {
  title: "Admin Console/Organizations/Members/Nested Checkbox",
  decorators: [
    moduleMetadata({
      imports: [NestedCheckboxComponent, ReactiveFormsModule, CheckboxModule, FormFieldModule],
    }),
    applicationConfig({
      providers: [importProvidersFrom(PreloadedEnglishI18nModule)],
    }),
  ],
} as Meta;

type Story = StoryObj;

const makeGroup = (parentChecked: boolean, childValues: boolean[]) =>
  new FormGroup({
    manageAllCollections: new FormControl<boolean>(parentChecked, { nonNullable: true }),
    createNewCollections: new FormControl<boolean>(childValues[0], { nonNullable: true }),
    editAnyCollection: new FormControl<boolean>(childValues[1], { nonNullable: true }),
    deleteAnyCollection: new FormControl<boolean>(childValues[2], { nonNullable: true }),
  } as Record<string, FormControl<boolean>>);

function makeRender(parentChecked: boolean, childValues: boolean[]): Story["render"] {
  return () => ({
    props: {
      parentId: "manageAllCollections",
      checkboxes: makeGroup(parentChecked, childValues),
    },
    template: `
      <app-nested-checkbox
        parentId="manageAllCollections"
        [checkboxes]="checkboxes"
      ></app-nested-checkbox>
    `,
  });
}

export const AllUnchecked: Story = {
  render: makeRender(false, [false, false, false]),
};

export const AllChecked: Story = {
  render: makeRender(true, [true, true, true]),
};

export const Indeterminate: Story = {
  render: makeRender(false, [true, false, false]),
};

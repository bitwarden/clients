import { Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { CollectionAccessRestrictedComponent } from "./collection-access-restricted.component";

export default {
  title: "Admin Console/Organizations/Collections/Collection Access Restricted",
  component: CollectionAccessRestrictedComponent,
  decorators: [
    moduleMetadata({
      imports: [CollectionAccessRestrictedComponent],
    }),
  ],
} as Meta<CollectionAccessRestrictedComponent>;

type Story = StoryObj<CollectionAccessRestrictedComponent>;

/**
 * The member can edit the collection — shows the "Edit shared folder" button.
 */
export const CanEdit: Story = {
  args: {
    canEditCollection: true,
    canViewCollectionInfo: false,
  },
};

/**
 * The member can only view collection access — shows the "View access" button instead of an
 * edit action.
 */
export const CanViewAccessOnly: Story = {
  args: {
    canEditCollection: false,
    canViewCollectionInfo: true,
  },
};

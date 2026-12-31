import { AutofillExtensionMessageParam } from "../../../content/abstractions/autofill-init";
import type { AutofillSensor, Sensor } from "../../../content/monitoring";

export type InlineMenuExtensionMessageHandlers = {
  [key: string]: CallableFunction;
  closeAutofillInlineMenu: ({ message }: AutofillExtensionMessageParam) => void;
  appendAutofillInlineMenuToDom: ({ message }: AutofillExtensionMessageParam) => Promise<void>;
};

export interface AutofillInlineMenuContentService extends AutofillSensor<
  typeof Sensor.FillTargeting
> {
  messageHandlers: InlineMenuExtensionMessageHandlers;
  isElementInlineMenu(element: Element): boolean;
  getUnownedTopLayerItems: (includeCandidates?: boolean) => Element[];
  refreshTopLayerPosition: () => void;
  destroy(): void;
}

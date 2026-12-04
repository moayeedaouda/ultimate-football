import { type Capability, capabilityMessage } from '@ufa/core';

export function capabilityText(c: Capability): string {
  return capabilityMessage(c);
}

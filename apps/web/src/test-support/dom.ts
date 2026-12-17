import { fireEvent, screen } from '@testing-library/react';

/** Types `value` into the field labelled `label`, then leaves it, as a user would. */
export function typeInto(label: string, value: string): void {
  const field = screen.getByLabelText(label);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
}

export function clickButton(name: string): void {
  fireEvent.click(screen.getByRole('button', { name }));
}

/** Opens a Radix dropdown menu with the keyboard (Enter on its trigger). */
export function openMenu(triggerName: string): void {
  const trigger = screen.getByRole('button', { name: triggerName });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
}

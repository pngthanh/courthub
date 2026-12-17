'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';

/**
 * Moves the keyboard focus to a field once the running submit has finished. The forms disable
 * their fields while a request runs, and a disabled field cannot take the focus, so the focus is
 * applied when the form is enabled again. Keyboard and screen-reader users then land on the
 * field that needs fixing.
 */
export function useFocusAfterSubmit<T extends FieldValues>(
  form: UseFormReturn<T, unknown, unknown>,
): (field: Path<T> | undefined) => void {
  const target = useRef<Path<T> | undefined>(undefined);
  const { isSubmitting } = form.formState;
  const { setFocus } = form;

  useEffect(() => {
    if (!isSubmitting && target.current !== undefined) {
      setFocus(target.current);
      target.current = undefined;
    }
  }, [isSubmitting, setFocus]);

  return useCallback((field: Path<T> | undefined) => {
    target.current = field;
  }, []);
}

import type { FieldErrors, FieldValues, Resolver } from 'react-hook-form';
import type { z } from 'zod';

/**
 * Connects a zod schema to react-hook-form: the form is validated by the schema, and the first
 * message of each invalid field is shown under that field.
 *
 * Written here instead of adding @hookform/resolvers: the forms of CourtHub are flat (one level
 * of fields), and these few lines avoid a dependency that has to follow every zod release.
 */
export function zodResolver<Input extends FieldValues, Output>(
  schema: z.ZodType<Output, Input>,
): Resolver<Input, unknown, Output> {
  return async (values) => {
    const result = await schema.safeParseAsync(values);
    if (result.success) {
      return { values: result.data, errors: {} };
    }
    const errors: Record<string, { type: string; message: string }> = {};
    for (const issue of result.error.issues) {
      const field = issue.path.join('.');
      // The first problem of a field is the one to fix first; later ones would only add noise.
      if (field !== '' && !(field in errors)) {
        errors[field] = { type: issue.code, message: issue.message };
      }
    }
    return { values: {}, errors: errors as FieldErrors<Input> };
  };
}

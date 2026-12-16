import { z } from 'zod';
import { zodResolver } from './zod-resolver';

const schema = z.object({
  name: z.string().trim().min(1, 'Required'),
  age: z.string().regex(/^\d+$/, 'Digits only').min(2, 'Too short'),
});

const options = { fields: {}, shouldUseNativeValidation: false };

describe('zodResolver', () => {
  it('returns the transformed values when valid', async () => {
    await expect(
      zodResolver(schema)({ name: '  An ', age: '30' }, undefined, options),
    ).resolves.toEqual({
      values: { name: 'An', age: '30' },
      errors: {},
    });
  });

  it('returns the first message of every invalid field', async () => {
    const result = await zodResolver(schema)({ name: ' ', age: 'x' }, undefined, options);
    expect(result.values).toEqual({});
    expect(result.errors).toEqual({
      name: { type: 'too_small', message: 'Required' },
      age: { type: 'invalid_format', message: 'Digits only' },
    });
  });
});

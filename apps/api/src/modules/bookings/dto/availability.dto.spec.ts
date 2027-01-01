import { AppException } from '../../../common/errors/app.exception';
import { createValidationPipe } from '../../../common/validation/create-validation-pipe';
import { AvailabilityQueryDto } from './availability.dto';

function validate(query: unknown): Promise<AvailabilityQueryDto> {
  return createValidationPipe().transform(query, {
    type: 'query',
    metatype: AvailabilityQueryDto,
  }) as Promise<AvailabilityQueryDto>;
}

async function invalidFields(query: unknown): Promise<string[]> {
  try {
    await validate(query);
  } catch (error) {
    if (error instanceof AppException) {
      return (error.details as { field: string }[]).map((entry) => entry.field);
    }
    throw error;
  }
  return [];
}

describe('AvailabilityQueryDto', () => {
  it('keeps the M6 query unchanged: no q means every active court', async () => {
    const query = await validate({ date: '2027-01-06', page: '2', pageSize: '10' });
    expect(query).toMatchObject({ date: '2027-01-06', page: 2, pageSize: 10 });
    expect(query.q).toBeUndefined();
  });

  it('trims and normalises the search text (since M7), and treats blank as no search', async () => {
    // "mái" written with a combining accent becomes the composed form the database stores.
    await expect(validate({ date: '2027-01-06', q: '  ma\u0301i che ' })).resolves.toMatchObject({
      q: 'mái che',
    });
    await expect(validate({ date: '2027-01-06', q: '   ' })).resolves.not.toHaveProperty(
      'q',
      expect.anything(),
    );
  });

  it('refuses a search text over 50 characters or given twice', async () => {
    await expect(invalidFields({ date: '2027-01-06', q: 'x'.repeat(51) })).resolves.toEqual(['q']);
    await expect(invalidFields({ date: '2027-01-06', q: ['a', 'b'] })).resolves.toEqual(['q']);
    await expect(invalidFields({ date: '2027-01-06', q: 'x'.repeat(50) })).resolves.toEqual([]);
  });
});

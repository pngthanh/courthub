import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601 } from 'class-validator';
import { CourtDescriptionField, CourtNameField, Omittable, SortOrderField } from './court-fields';

/** Send only what changes. The code and the status are not edited here. */
export class UpdateCourtDto {
  @CourtNameField({ required: false })
  name?: string;

  @CourtDescriptionField()
  description?: string | null;

  @SortOrderField({ required: false })
  sortOrder?: number;

  @ApiPropertyOptional({
    example: '2027-01-05T10:00:00.000Z',
    description: 'updatedAt of the court the form was loaded from; a newer save answers 409',
  })
  @Omittable()
  @IsISO8601({ strict: true, strictSeparator: true })
  expectedUpdatedAt?: string;
}

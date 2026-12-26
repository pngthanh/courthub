import {
  CourtCodeField,
  CourtDescriptionField,
  CourtNameField,
  SortOrderField,
} from './court-fields';

/** A new court; it starts ACTIVE. */
export class CreateCourtDto {
  @CourtCodeField()
  code!: string;

  @CourtNameField({ required: true })
  name!: string;

  @CourtDescriptionField()
  description?: string | null;

  @SortOrderField({ required: true })
  sortOrder!: number;
}

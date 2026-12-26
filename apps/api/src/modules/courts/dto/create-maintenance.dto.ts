import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { normalizeName } from '../../users/user-input';
import { MAINTENANCE_REASON_MAX_LENGTH } from '../court-rules';
import { InstantField } from './instant-field';

/**
 * A maintenance window [startAt, endAt) on one court. Instants with an offset or Z, on the half
 * hour; the window may cross midnight and last up to 31 days. The author comes from the session.
 */
export class CreateMaintenanceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  courtId!: string;

  @InstantField('2027-01-10T08:00:00+07:00')
  startAt!: string;

  @InstantField('2027-01-10T12:00:00+07:00')
  endAt!: string;

  @ApiProperty({ example: 'Thay lưới và sơn lại vạch', maxLength: MAINTENANCE_REASON_MAX_LENGTH })
  @Transform(normalizeName)
  @IsString()
  @MinLength(1, { message: 'reason must not be empty' })
  @MaxLength(MAINTENANCE_REASON_MAX_LENGTH)
  reason!: string;
}

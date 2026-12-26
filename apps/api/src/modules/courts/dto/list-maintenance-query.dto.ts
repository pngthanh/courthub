import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID, Validate } from 'class-validator';
import { PageQueryDto } from '../../../common/pagination/pagination';
import { MaintenanceState } from '../court-rules';
import { IsCalendarDate } from './calendar-date.validator';

export class ListMaintenanceQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  courtId?: string;

  @ApiPropertyOptional({
    example: '2027-01-10',
    description: 'Vietnam date: windows that share a moment with that day',
  })
  @IsOptional()
  @Validate(IsCalendarDate)
  date?: string;

  @ApiPropertyOptional({ enum: MaintenanceState, enumName: 'MaintenanceState' })
  @IsOptional()
  @IsEnum(MaintenanceState)
  state?: MaintenanceState;
}

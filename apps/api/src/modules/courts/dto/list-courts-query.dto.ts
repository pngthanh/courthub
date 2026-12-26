import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../../common/pagination/pagination';
import { CourtStatus } from '../../../generated/prisma/enums';

function blankToUndefined({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.normalize('NFC').trim();
  return trimmed === '' ? undefined : trimmed;
}

export class ListCourtsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    description: 'Part of the code or the name, case-insensitive',
    example: 'c0',
  })
  @IsOptional()
  @Transform(blankToUndefined)
  @IsString()
  @MaxLength(50)
  q?: string;

  @ApiPropertyOptional({ enum: CourtStatus, enumName: 'CourtStatus' })
  @IsOptional()
  @IsEnum(CourtStatus)
  status?: CourtStatus;
}

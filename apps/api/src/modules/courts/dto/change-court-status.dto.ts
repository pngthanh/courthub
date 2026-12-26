import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { CourtStatus } from '../../../generated/prisma/enums';

export class ChangeCourtStatusDto {
  @ApiProperty({
    enum: CourtStatus,
    enumName: 'CourtStatus',
    example: CourtStatus.INACTIVE,
    description: 'INACTIVE takes the court out of service until it is activated again',
  })
  @IsEnum(CourtStatus)
  status!: CourtStatus;
}

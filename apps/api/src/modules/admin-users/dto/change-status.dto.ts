import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { UserStatus } from '../../../generated/prisma/enums';

export class ChangeStatusDto {
  @ApiProperty({
    enum: UserStatus,
    enumName: 'UserStatus',
    example: UserStatus.LOCKED,
    description: 'LOCKED ends every session of the account at once; ACTIVE unlocks it',
  })
  @IsEnum(UserStatus)
  status!: UserStatus;
}

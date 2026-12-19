import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { Role } from '../../../generated/prisma/enums';

export class ChangeRoleDto {
  @ApiProperty({ enum: Role, enumName: 'Role', example: Role.STAFF })
  @IsEnum(Role)
  role!: Role;
}

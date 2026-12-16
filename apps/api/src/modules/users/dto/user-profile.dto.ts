import { ApiProperty } from '@nestjs/swagger';
import { Role } from '../../../generated/prisma/enums';

/** What the API tells a user about their own account. Never includes the password hash. */
export class UserProfileDto {
  @ApiProperty({ format: 'uuid', example: '2f1b6c8e-5c4b-4d1f-9a43-7d0c2f1e9b6a' })
  id!: string;

  @ApiProperty({ example: 'khach@example.com' })
  email!: string;

  @ApiProperty({ example: 'Nguyễn Văn An' })
  fullName!: string;

  @ApiProperty({ example: '0912345678' })
  phone!: string;

  @ApiProperty({ enum: Role, enumName: 'Role', example: Role.CUSTOMER })
  role!: Role;

  @ApiProperty({ format: 'date-time', example: '2026-12-14T03:00:00.000Z' })
  createdAt!: string;
}

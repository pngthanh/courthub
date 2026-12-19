import { ApiProperty } from '@nestjs/swagger';
import { PageInfoDto } from '../../../common/pagination/pagination';
import { Role, UserStatus } from '../../../generated/prisma/enums';
import type { AdminUserRecord } from '../../users/user-profile';

/** An account as the user management shows it. No password hash, token version or sessions. */
export class AdminUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'nhanvien@example.com' })
  email!: string;

  @ApiProperty({ example: 'Lê Thị Nhân' })
  fullName!: string;

  @ApiProperty({ example: '0912345678' })
  phone!: string;

  @ApiProperty({ enum: Role, enumName: 'Role' })
  role!: Role;

  @ApiProperty({ enum: UserStatus, enumName: 'UserStatus' })
  status!: UserStatus;

  @ApiProperty({ example: '2027-01-05T10:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: '2027-01-06T08:30:00.000Z' })
  updatedAt!: string;
}

export class AdminUserPageDto {
  @ApiProperty({ type: [AdminUserDto] })
  items!: AdminUserDto[];

  @ApiProperty({ type: PageInfoDto })
  pagination!: PageInfoDto;
}

export function toAdminUserDto(user: AdminUserRecord): AdminUserDto {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

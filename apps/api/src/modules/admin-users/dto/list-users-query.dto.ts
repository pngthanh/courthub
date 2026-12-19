import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../../common/pagination/pagination';
import { Role, UserStatus } from '../../../generated/prisma/enums';

export const USER_SEARCH_MAX_LENGTH = 100;

/** API-42 `?role=&status=&q=&page=&pageSize=`. */
export class ListUsersQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: Role, enumName: 'Role' })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @ApiPropertyOptional({ enum: UserStatus, enumName: 'UserStatus' })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({
    description: 'Part of the email, full name or phone number; case-insensitive',
    example: 'nguyen',
    maxLength: USER_SEARCH_MAX_LENGTH,
  })
  @IsOptional()
  // Blank search text means "no search", like an empty search box.
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') {
      return value;
    }
    const trimmed = value.normalize('NFC').trim();
    return trimmed === '' ? undefined : trimmed;
  })
  @IsString()
  @MaxLength(USER_SEARCH_MAX_LENGTH)
  q?: string;
}

import { ApiProperty } from '@nestjs/swagger';
import { UserProfileDto } from '../../users/dto/user-profile.dto';
import { ACCESS_TOKEN_TTL_SECONDS } from '../auth.constants';

/**
 * Returned by register, login, refresh and password change. The refresh token is not in the
 * body: it is set as an HttpOnly cookie, out of reach of page scripts.
 */
export class AuthSessionDto {
  @ApiProperty({
    description: 'JWT for the Authorization header. Keep it in memory only, never in storage.',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIuLi4ifQ.c2lnbmF0dXJl',
  })
  accessToken!: string;

  @ApiProperty({ enum: ['Bearer'], example: 'Bearer' })
  tokenType!: 'Bearer';

  @ApiProperty({
    description: 'Lifetime of the access token in seconds',
    example: ACCESS_TOKEN_TTL_SECONDS,
  })
  expiresIn!: number;

  @ApiProperty({ type: UserProfileDto })
  user!: UserProfileDto;
}

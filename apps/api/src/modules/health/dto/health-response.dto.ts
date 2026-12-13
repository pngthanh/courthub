import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export type ComponentStatus = 'up' | 'down';

export class ComponentCheckDto {
  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  status!: ComponentStatus;

  @ApiPropertyOptional({ description: 'Round-trip time of the check in milliseconds', example: 3 })
  latencyMs?: number;
}

export class HealthChecksDto {
  @ApiProperty({ type: ComponentCheckDto })
  database!: ComponentCheckDto;
}

export class HealthResponseDto {
  @ApiProperty({ enum: ['ok'], example: 'ok' })
  status!: 'ok';

  @ApiProperty({ type: HealthChecksDto })
  checks!: HealthChecksDto;

  @ApiProperty({ description: 'Seconds since the API process started', example: 120 })
  uptimeSeconds!: number;

  @ApiProperty({
    format: 'date-time',
    description: 'UTC time with milliseconds, always in the form produced by Date.toISOString()',
    example: '2027-01-05T10:00:00.000Z',
  })
  timestamp!: string;
}

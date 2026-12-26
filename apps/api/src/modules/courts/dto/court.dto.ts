import { ApiProperty } from '@nestjs/swagger';
import { PageInfoDto } from '../../../common/pagination/pagination';
import { CourtStatus } from '../../../generated/prisma/enums';

export class CourtDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'C01', description: 'Fixed once the court is created' })
  code!: string;

  @ApiProperty({ example: 'Sân 1' })
  name!: string;

  @ApiProperty({ example: 'Sàn gỗ, gần cửa ra vào', nullable: true, type: String })
  description!: string | null;

  @ApiProperty({ enum: CourtStatus, enumName: 'CourtStatus' })
  status!: CourtStatus;

  @ApiProperty({ example: 1, description: 'Column order on the schedule grid' })
  sortOrder!: number;

  @ApiProperty({ example: '2027-01-05T10:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({
    example: '2027-01-05T10:00:00.000Z',
    description: 'Send it back as expectedUpdatedAt to detect a concurrent change',
  })
  updatedAt!: string;
}

export class CourtPageDto {
  @ApiProperty({ type: [CourtDto] })
  items!: CourtDto[];

  @ApiProperty({ type: PageInfoDto })
  pagination!: PageInfoDto;
}

export interface CourtRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: CourtStatus;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export function toCourtDto(court: CourtRecord): CourtDto {
  return {
    id: court.id,
    code: court.code,
    name: court.name,
    description: court.description,
    status: court.status,
    sortOrder: court.sortOrder,
    createdAt: court.createdAt.toISOString(),
    updatedAt: court.updatedAt.toISOString(),
  };
}

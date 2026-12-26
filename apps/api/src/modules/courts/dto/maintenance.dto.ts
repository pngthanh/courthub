import { ApiProperty } from '@nestjs/swagger';
import { PageInfoDto } from '../../../common/pagination/pagination';
import { MaintenanceState } from '../court-rules';

class MaintenanceCourtDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'C01' })
  code!: string;

  @ApiProperty({ example: 'Sân 1' })
  name!: string;
}

class MaintenanceAuthorDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Quản trị viên Demo' })
  fullName!: string;
}

export class MaintenanceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: MaintenanceCourtDto })
  court!: MaintenanceCourtDto;

  @ApiProperty({ example: '2027-01-10T01:00:00.000Z', description: 'Inclusive' })
  startAt!: string;

  @ApiProperty({ example: '2027-01-10T05:00:00.000Z', description: 'Exclusive' })
  endAt!: string;

  @ApiProperty({ example: 'Thay lưới và sơn lại vạch' })
  reason!: string;

  @ApiProperty({
    enum: MaintenanceState,
    enumName: 'MaintenanceState',
    description: 'At the time of the request, by the database clock',
  })
  state!: MaintenanceState;

  @ApiProperty({ type: MaintenanceAuthorDto })
  createdBy!: MaintenanceAuthorDto;

  @ApiProperty({ example: '2027-01-05T10:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: null, nullable: true, type: String })
  cancelledAt!: string | null;
}

export class MaintenancePageDto {
  @ApiProperty({ type: [MaintenanceDto] })
  items!: MaintenanceDto[];

  @ApiProperty({ type: PageInfoDto })
  pagination!: PageInfoDto;
}

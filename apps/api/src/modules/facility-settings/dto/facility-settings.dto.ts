import { ApiProperty } from '@nestjs/swagger';

class SettingsEditorDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Quản trị viên Demo' })
  fullName!: string;
}

/**
 * The single facility settings row (id 1). Times of day are minutes after midnight in the
 * facility's time zone (Asia/Ho_Chi_Minh): 300 = 05:00, 1440 = 24:00 (end of the day).
 */
export class FacilitySettingsDto {
  @ApiProperty({ example: 'CourtHub' })
  name!: string;

  @ApiProperty({ example: '12 Nguyễn Văn Cừ, Ninh Kiều, Cần Thơ' })
  address!: string;

  @ApiProperty({ example: '0292 3888 999' })
  phone!: string;

  @ApiProperty({ example: 'Asia/Ho_Chi_Minh', description: 'Fixed; not editable' })
  timezone!: string;

  @ApiProperty({ example: 300, description: 'Opening time, minutes after midnight (05:00)' })
  openMinute!: number;

  @ApiProperty({ example: 1380, description: 'Closing time, minutes after midnight (23:00)' })
  closeMinute!: number;

  @ApiProperty({ example: 60 })
  minDurationMinutes!: number;

  @ApiProperty({ example: 180 })
  maxDurationMinutes!: number;

  @ApiProperty({ example: 30, description: 'Online bookings start at least this long after now' })
  minLeadMinutes!: number;

  @ApiProperty({ example: 14 })
  maxAdvanceDays!: number;

  @ApiProperty({ example: 2, description: 'Unpaid holds a customer may have at the same time' })
  maxPendingPerCustomer!: number;

  @ApiProperty({ example: 30 })
  depositPercent!: number;

  @ApiProperty({ example: 10, description: 'How long an unpaid hold keeps the court' })
  holdMinutes!: number;

  @ApiProperty({
    example: 24,
    description: 'Customers may cancel until this long before the start',
  })
  cancelCutoffHours!: number;

  @ApiProperty({ example: 15 })
  earlyCheckInMinutes!: number;

  @ApiProperty({ example: 15 })
  noShowGraceMinutes!: number;

  @ApiProperty({
    example: '2027-01-05T10:00:00.000Z',
    description: 'Send it back as expectedUpdatedAt to detect a concurrent change',
  })
  updatedAt!: string;

  @ApiProperty({ type: SettingsEditorDto, nullable: true, description: 'Null before any edit' })
  updatedBy!: SettingsEditorDto | null;
}

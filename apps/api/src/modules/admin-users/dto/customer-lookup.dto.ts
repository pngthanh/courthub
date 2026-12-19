import { ApiProperty } from '@nestjs/swagger';
import { PhoneField } from '../../users/dto/validation-decorators';

export class CustomerLookupQueryDto {
  @PhoneField()
  phone!: string;
}

/** Only what the counter needs to attach a booking to the account (BR-32). */
export class CustomerMatchDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Nguyễn Văn An' })
  fullName!: string;

  @ApiProperty({ example: '0912345678' })
  phone!: string;
}

export class CustomerLookupDto {
  @ApiProperty({
    type: [CustomerMatchDto],
    description: 'The active customer account with this phone number; empty when there is none',
  })
  items!: CustomerMatchDto[];
}

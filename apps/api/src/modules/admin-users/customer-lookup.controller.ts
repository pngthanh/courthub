import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/roles.decorator';
import { CommonErrors } from '../../common/errors/common-errors';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { Role } from '../../generated/prisma/enums';
import { UsersService } from '../users/users.service';
import { CustomerLookupDto, CustomerLookupQueryDto } from './dto/customer-lookup.dto';

/**
 * API-23: find a customer account by its full phone number, for the counter (BR-32). An exact
 * match only, and only id, name and phone: staff can attach a booking to an existing account
 * without browsing the customer list.
 */
@ApiTags('Admin · Customers')
@Roles(Role.STAFF, Role.ADMIN)
@Controller('admin/customers')
export class CustomerLookupController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Find a customer by phone number (API-23)' })
  @ApiOkResponse({ type: CustomerLookupDto })
  @ApiAuthenticated(
    { error: CommonErrors.forbidden, summary: 'Signed in as a customer' },
    {
      error: CommonErrors.validationFailed,
      summary: 'Missing phone number or not 10 digits starting with 0',
      details: [{ field: 'phone', messages: ['phone must be 10 digits starting with 0'] }],
    },
  )
  async find(@Query() query: CustomerLookupQueryDto): Promise<CustomerLookupDto> {
    const match = await this.users.findActiveCustomerByPhone(query.phone);
    return { items: match === null ? [] : [match] };
  }
}

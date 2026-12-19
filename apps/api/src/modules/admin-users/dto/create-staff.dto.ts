import {
  EmailField,
  FullNameField,
  NewPasswordField,
  PhoneField,
} from '../../users/dto/validation-decorators';

/**
 * Staff account created by an Admin (API-43, FR-24). The role is not a field: this endpoint
 * always creates STAFF. The Admin passes the first password on to the employee, who changes it
 * from their account page.
 */
export class CreateStaffDto {
  @EmailField()
  email!: string;

  @PhoneField()
  phone!: string;

  @FullNameField()
  fullName!: string;

  @NewPasswordField('First password of the account, given to the employee')
  password!: string;
}

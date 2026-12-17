import {
  EmailField,
  FullNameField,
  NewPasswordField,
  PhoneField,
} from '../../users/dto/validation-decorators';

/**
 * Registration of a customer account (API-02, FR-01). There is no `role` field: the global
 * validation pipe rejects unknown fields with 400, so nobody can register as staff or admin.
 */
export class RegisterDto {
  @EmailField()
  email!: string;

  @PhoneField()
  phone!: string;

  @FullNameField()
  fullName!: string;

  @NewPasswordField('Password of the new account')
  password!: string;
}

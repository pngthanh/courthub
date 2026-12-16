import { EmailField, ExistingPasswordField } from '../../users/dto/validation-decorators';

export class LoginDto {
  @EmailField()
  email!: string;

  @ExistingPasswordField('Password of the account')
  password!: string;
}

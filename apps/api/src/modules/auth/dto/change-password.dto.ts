import { ExistingPasswordField, NewPasswordField } from '../../users/dto/validation-decorators';

export class ChangePasswordDto {
  @ExistingPasswordField('The password used today')
  currentPassword!: string;

  @NewPasswordField('The new password; must differ from the current one')
  newPassword!: string;
}

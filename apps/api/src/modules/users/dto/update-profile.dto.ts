import { FullNameField, PhoneField } from './validation-decorators';

/**
 * PATCH /me. Only these two fields can change here: email, role and status are not accepted
 * (any other property is rejected with 400 by the global validation pipe). An empty body changes
 * nothing and returns the profile.
 */
export class UpdateProfileDto {
  @FullNameField({ required: false })
  fullName?: string;

  @PhoneField({ required: false })
  phone?: string;
}

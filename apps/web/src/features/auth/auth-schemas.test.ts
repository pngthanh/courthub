import { changePasswordSchema, loginSchema, profileSchema, registerSchema } from './auth-schemas';

function messages(result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) {
  return Object.fromEntries(
    (result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]),
  );
}

const registration = {
  fullName: '  Nguyễn   Văn An ',
  email: ' An@Example.COM ',
  phone: ' 0912345678 ',
  password: 'CauLong2027',
  confirmPassword: 'CauLong2027',
};

describe('registerSchema (same rules as the API)', () => {
  it('normalises like the API: lower-case email, trimmed phone, collapsed name', () => {
    expect(registerSchema.parse(registration)).toEqual({
      fullName: 'Nguyễn Văn An',
      email: 'an@example.com',
      phone: '0912345678',
      password: 'CauLong2027',
      confirmPassword: 'CauLong2027',
    });
  });

  it.each([
    ['letters only', 'CauLongHay', 'Mật khẩu cần có ít nhất một chữ số.'],
    ['digits only', '12345678', 'Mật khẩu cần có ít nhất một chữ cái.'],
    ['7 characters', 'Cau2027', 'Mật khẩu cần ít nhất 8 ký tự.'],
  ])('refuses a password with %s', (_label, password, message) => {
    expect(
      messages(registerSchema.safeParse({ ...registration, password, confirmPassword: password }))
        .password,
    ).toBe(message);
  });

  it('accepts letters of any script, as the API does', () => {
    expect(
      registerSchema.safeParse({
        ...registration,
        password: 'sâncầulông1',
        confirmPassword: 'sâncầulông1',
      }).success,
    ).toBe(true);
  });

  it('reports a confirmation that does not match under confirmPassword', () => {
    expect(
      messages(registerSchema.safeParse({ ...registration, confirmPassword: 'CauLong2028' })),
    ).toEqual({
      confirmPassword: 'Mật khẩu nhập lại không khớp.',
    });
  });

  it.each([
    ['phone', '912345678'],
    ['phone', '+84912345678'],
    ['email', 'an@'],
    ['fullName', '   '],
  ])('refuses an invalid %s (%j)', (field, value) => {
    expect(messages(registerSchema.safeParse({ ...registration, [field]: value }))).toHaveProperty(
      field,
    );
  });
});

describe('loginSchema', () => {
  it('does not apply the password policy to existing passwords', () => {
    expect(loginSchema.safeParse({ email: 'an@example.com', password: 'x' }).success).toBe(true);
  });
});

describe('changePasswordSchema', () => {
  it('refuses a new password equal to the current one', () => {
    expect(
      messages(
        changePasswordSchema.safeParse({
          currentPassword: 'CauLong2027',
          newPassword: 'CauLong2027',
          confirmPassword: 'CauLong2027',
        }),
      ),
    ).toEqual({ newPassword: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
  });
});

describe('profileSchema', () => {
  it('normalises name and phone', () => {
    expect(profileSchema.parse({ fullName: ' Lê  Văn  B ', phone: ' 0987654321' })).toEqual({
      fullName: 'Lê Văn B',
      phone: '0987654321',
    });
  });
});

import { screen, waitFor } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import { ADMIN, apiError, FakeApi, sessionReply } from '@/test-support/fake-api';
import { COURT } from '@/test-support/m5-fixtures';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { CreateCourtForm } from './create-court-form';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

function fill(): void {
  typeInto('Mã sân', ' s-07 ');
  typeInto('Thứ tự hiển thị', '7');
  typeInto('Tên sân', ' Sân  7 ');
}

describe('CreateCourtForm', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/admin/courts/new');
  });

  it('creates the court with a normalized code and opens it', async () => {
    const fake = new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on('POST /admin/courts', { status: 201, body: { ...COURT, code: 'S-07' } });
    await renderSettled(<CreateCourtForm />);
    fill();
    clickButton('Tạo sân');
    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(`/admin/courts/${COURT.id}?created=1`);
    });
    expect(fake.callsTo('POST /admin/courts')[0]?.body).toEqual({
      code: 'S-07',
      name: 'Sân 7',
      sortOrder: 7,
    });
  });

  it('checks the code before sending', async () => {
    const fake = new FakeApi().on('POST /auth/refresh', sessionReply(ADMIN));
    await renderSettled(<CreateCourtForm />);
    fill();
    typeInto('Mã sân', 'SÂN-1');
    clickButton('Tạo sân');
    expect(await screen.findByText(/chỉ gồm chữ không dấu/)).toBeInTheDocument();
    typeInto('Mã sân', 'S12345678901');
    expect(await screen.findByText('Mã sân tối đa 10 ký tự.')).toBeInTheDocument();
    expect(fake.callsTo('POST /admin/courts')).toHaveLength(0);
  });

  it('shows a taken code under the code field', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on('POST /admin/courts', apiError(409, 'COURT_CODE_TAKEN'));
    await renderSettled(<CreateCourtForm />);
    fill();
    clickButton('Tạo sân');
    expect(
      await screen.findByText('Mã sân này đã được dùng cho một sân khác.'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText('Mã sân')).toHaveFocus();
    });
  });
});

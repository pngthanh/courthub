import { screen } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import { FakeApi, sessionReply, STAFF } from '@/test-support/fake-api';
import { renderSettled } from '@/test-support/render';
import { CustomerLookupView } from './customer-lookup-view';

describe('CustomerLookupView', () => {
  beforeEach(() => {
    resetSessionStore();
  });

  it('shows the name and number of the customer with that phone number', async () => {
    const fake = new FakeApi()
      .on('POST /auth/refresh', sessionReply(STAFF))
      .on('GET /admin/customers?phone=0912345678', {
        status: 200,
        body: { items: [{ id: 'c1', fullName: 'Nguyễn Văn An', phone: '0912345678' }] },
      });
    await renderSettled(<CustomerLookupView />);
    typeInto('Số điện thoại khách hàng', ' 0912345678 ');
    clickButton('Tìm');
    expect(await screen.findByTestId('customer-match')).toHaveTextContent('Nguyễn Văn An');
    expect(fake.callsTo('GET /admin/customers?phone=0912345678')).toHaveLength(1);
  });

  it('says when no customer account uses the number', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(STAFF))
      .on('GET /admin/customers', { status: 200, body: { items: [] } });
    await renderSettled(<CustomerLookupView />);
    typeInto('Số điện thoại khách hàng', '0999999999');
    clickButton('Tìm');
    expect(
      await screen.findByText('Không có tài khoản khách hàng nào dùng số 0999999999.'),
    ).toBeInTheDocument();
  });

  it('only looks up a complete number', async () => {
    const fake = new FakeApi().on('POST /auth/refresh', sessionReply(STAFF));
    await renderSettled(<CustomerLookupView />);
    typeInto('Số điện thoại khách hàng', '0912');
    clickButton('Tìm');
    expect(
      await screen.findByText('Số điện thoại gồm 10 chữ số và bắt đầu bằng 0.'),
    ).toBeInTheDocument();
    expect(fake.calls.filter((call) => call.path.startsWith('/admin/customers'))).toHaveLength(0);
  });
});

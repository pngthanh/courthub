import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ApiError } from '@/lib/api/api-error';
import { fetchHealth, type HealthResponse } from './system-health';
import { SystemStatusCard } from './system-status-card';

jest.mock('./system-health', () => {
  const actual = jest.requireActual<typeof import('./system-health')>('./system-health');
  return { ...actual, fetchHealth: jest.fn() };
});

const fetchHealthMock = jest.mocked(fetchHealth);

const healthy: HealthResponse = {
  status: 'ok',
  checks: { database: { status: 'up', latencyMs: 3 } },
  uptimeSeconds: 125,
  timestamp: '2027-01-05T10:00:00.000Z',
};

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <SystemStatusCard />
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

function componentRow(name: string): HTMLElement {
  const row = screen.getByText(name).closest('li');
  if (row === null) {
    throw new Error(`No status row named ${name}`);
  }
  return row;
}

describe('SystemStatusCard', () => {
  afterEach(() => {
    fetchHealthMock.mockReset();
  });

  it('announces the check while the first request is running', () => {
    fetchHealthMock.mockReturnValue(new Promise(() => undefined));

    renderCard();

    expect(screen.getByText('Đang kiểm tra trạng thái hệ thống…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đang kiểm tra…' })).toBeDisabled();
  });

  it('shows every component as working when the API and database answer', async () => {
    fetchHealthMock.mockResolvedValue(healthy);

    renderCard();

    expect(
      await screen.findByText('Tất cả thành phần đang hoạt động bình thường.'),
    ).toBeInTheDocument();
    expect(within(componentRow('API')).getByText('Hoạt động')).toBeInTheDocument();
    expect(within(componentRow('API')).getByText('Đã chạy 2 phút')).toBeInTheDocument();
    expect(within(componentRow('Cơ sở dữ liệu')).getByText('Hoạt động')).toBeInTheDocument();
    expect(screen.getByText('PostgreSQL · độ trễ 3 ms')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('points at the database and shows the reference id when PostgreSQL is down', async () => {
    fetchHealthMock.mockRejectedValue(
      new ApiError(503, 'SERVICE_UNAVAILABLE', 'Unavailable', 'req-503', {
        checks: { database: { status: 'down' } },
      }),
    );

    renderCard();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Hệ thống đang tạm gián đoạn. Vui lòng thử lại sau ít phút.');
    expect(alert).toHaveTextContent('req-503');
    expect(within(componentRow('API')).getByText('Hoạt động')).toBeInTheDocument();
    expect(within(componentRow('Cơ sở dữ liệu')).getByText('Không phản hồi')).toBeInTheDocument();
  });

  it('explains in Vietnamese when the API does not answer', async () => {
    fetchHealthMock.mockRejectedValue(new ApiError(500, 'API_UNREACHABLE', 'No answer'));

    renderCard();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Máy chủ CourtHub đang không phản hồi. Vui lòng thử lại sau ít phút.',
    );
    expect(within(componentRow('API')).getByText('Không phản hồi')).toBeInTheDocument();
    expect(within(componentRow('Cơ sở dữ liệu')).getByText('Chưa xác định')).toBeInTheDocument();
  });

  it('does not claim the API is down when the failure happened in the web app itself', async () => {
    fetchHealthMock.mockRejectedValue(new TypeError('bug in the web app'));

    renderCard();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Đã xảy ra lỗi không mong muốn. Vui lòng thử lại sau.',
    );
    expect(within(componentRow('API')).getByText('Chưa xác định')).toBeInTheDocument();
    expect(within(componentRow('Cơ sở dữ liệu')).getByText('Chưa xác định')).toBeInTheDocument();
  });

  it('checks again when the user asks for it', async () => {
    fetchHealthMock.mockResolvedValue(healthy);
    renderCard();
    const button = await screen.findByRole('button', { name: 'Kiểm tra lại' });

    fireEvent.click(button);

    expect(await screen.findByRole('button', { name: 'Kiểm tra lại' })).toBeEnabled();
    expect(fetchHealthMock).toHaveBeenCalledTimes(2);
  });
});

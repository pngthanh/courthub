import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { SystemStatusCard } from './system-status-card';

/*
 * Unlike system-status-card.test.tsx, nothing in the feature is mocked here: the card runs the real
 * fetchHealth -> apiGet -> parseHealthResponse path, and only the network answer is replaced.
 */

function jsonAnswer(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name === 'content-type' ? 'application/json' : null) },
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <SystemStatusCard />
    </QueryClientProvider>,
  );
}

function componentRow(name: string): HTMLElement {
  const row = screen.getByText(name).closest('li');
  if (row === null) {
    throw new Error(`No status row named ${name}`);
  }
  return row;
}

const validBody = {
  status: 'ok',
  checks: { database: { status: 'up', latencyMs: 3 } },
  uptimeSeconds: 125,
  timestamp: '2027-01-05T10:00:00.000Z',
};

describe('SystemStatusCard with a malformed health response', () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('renders a valid answer through the real request path', async () => {
    fetchMock.mockResolvedValue(jsonAnswer(200, validBody));

    renderCard();

    expect(
      await screen.findByText('Tất cả thành phần đang hoạt động bình thường.'),
    ).toBeInTheDocument();
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['an empty object', {}],
    ['an array', []],
    ['a body without checks', { ...validBody, checks: undefined }],
    ['a body without checks.database', { ...validBody, checks: {} }],
    ['a database entry that is a string', { ...validBody, checks: { database: 'up' } }],
    ['uptimeSeconds as a string', { ...validBody, uptimeSeconds: '125' }],
    ['a negative latency', { ...validBody, checks: { database: { status: 'up', latencyMs: -1 } } }],
    ['an unreadable timestamp', { ...validBody, timestamp: 'yesterday' }],
    [
      'status "ok" with the database reported down',
      { ...validBody, checks: { database: { status: 'down' } } },
    ],
  ])('shows a warning instead of crashing for %s', async (_label, body) => {
    fetchMock.mockResolvedValue(jsonAnswer(200, body));

    renderCard();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Máy chủ trả về dữ liệu không hợp lệ. Vui lòng thử lại.',
    );
    expect(screen.getByText('Một số thành phần đang gặp sự cố.')).toBeInTheDocument();
    expect(within(componentRow('API')).getByText('Gặp sự cố')).toBeInTheDocument();
    expect(within(componentRow('Cơ sở dữ liệu')).getByText('Chưa xác định')).toBeInTheDocument();
  });
});

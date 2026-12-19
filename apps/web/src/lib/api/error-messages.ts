import { ClientErrorCode } from './api-error';

const DEFAULT_MESSAGE = 'Đã xảy ra lỗi không mong muốn. Vui lòng thử lại sau.';

/**
 * Vietnamese messages shown to users, keyed by error code.
 * Business modules add their codes here together with the API change (e.g. BOOKING_CONFLICT).
 */
const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  [ClientErrorCode.NetworkError]:
    'Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
  [ClientErrorCode.ApiUnreachable]:
    'Máy chủ CourtHub đang không phản hồi. Vui lòng thử lại sau ít phút.',
  [ClientErrorCode.UnexpectedResponse]: 'Máy chủ trả về dữ liệu không hợp lệ. Vui lòng thử lại.',
  [ClientErrorCode.UnknownError]: DEFAULT_MESSAGE,
  BAD_REQUEST: 'Yêu cầu không hợp lệ. Vui lòng kiểm tra lại thông tin.',
  VALIDATION_ERROR: 'Thông tin chưa hợp lệ. Vui lòng kiểm tra các trường được đánh dấu.',
  UNAUTHORIZED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này.',
  NOT_FOUND: 'Không tìm thấy dữ liệu yêu cầu.',
  CONFLICT: 'Dữ liệu vừa được thay đổi bởi thao tác khác. Vui lòng tải lại và thử lại.',
  PAYLOAD_TOO_LARGE: 'Dữ liệu gửi lên quá lớn.',
  UNPROCESSABLE_ENTITY: 'Không thể xử lý yêu cầu với thông tin hiện tại.',
  RATE_LIMITED: 'Bạn thao tác quá nhanh. Vui lòng đợi một chút rồi thử lại.',
  INTERNAL_ERROR: DEFAULT_MESSAGE,
  SERVICE_UNAVAILABLE: 'Hệ thống đang tạm gián đoạn. Vui lòng thử lại sau ít phút.',
  SERVICE_BUSY: 'Hệ thống đang bận xử lý. Vui lòng thử lại.',

  // Authentication and accounts (M3)
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu không đúng.',
  TOKEN_REVOKED: 'Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại.',
  REFRESH_TOKEN_REUSED:
    'Phiên đăng nhập đã bị thu hồi để bảo vệ tài khoản. Vui lòng đăng nhập lại.',
  ACCOUNT_LOCKED: 'Tài khoản đã bị khóa. Vui lòng liên hệ quản lý sân để được hỗ trợ.',
  ORIGIN_NOT_ALLOWED: 'Yêu cầu không đến từ trang CourtHub nên đã bị chặn.',
  EMAIL_TAKEN: 'Email này đã được đăng ký.',
  PHONE_TAKEN: 'Số điện thoại này đã được đăng ký.',
  CURRENT_PASSWORD_INCORRECT: 'Mật khẩu hiện tại không đúng.',

  // User management and facility settings (M4)
  LAST_ADMIN:
    'Không thể thực hiện vì hệ thống phải luôn còn ít nhất một quản trị viên đang hoạt động.',
  SELF_ACTION_NOT_ALLOWED: 'Bạn không thể tự khóa hoặc tự đổi vai trò của chính mình.',
  OPENING_HOURS_CONFLICT:
    'Giờ mở cửa mới làm một số lịch đặt sắp tới nằm ngoài giờ hoạt động. Hãy dời hoặc hủy các lịch đó trước.',
  PRICE_TABLE_INCOMPLETE:
    'Bảng giá chưa có giá cho toàn bộ giờ mở cửa mới. Hãy cập nhật bảng giá trước khi đổi giờ.',
};

export function getErrorMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? DEFAULT_MESSAGE;
}

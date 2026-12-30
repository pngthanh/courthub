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

  // Courts, maintenance, prices, holidays and quotes (M5)
  COURT_CODE_TAKEN: 'Mã sân này đã được dùng cho một sân khác.',
  COURT_HAS_BOOKINGS:
    'Sân đang có lịch đặt hiện tại hoặc sắp tới nên chưa thể ngừng hoạt động. Hãy xử lý các lịch đó trước.',
  MAINTENANCE_OVERLAP: 'Khung bảo trì này trùng với một khung bảo trì khác của sân.',
  MAINTENANCE_BOOKING_CONFLICT:
    'Khung bảo trì này trùng với lịch đặt đang giữ sân. Hãy chọn giờ khác hoặc xử lý các lịch đó trước.',
  MAINTENANCE_IN_PAST: 'Không thể tạo bảo trì bắt đầu trong quá khứ.',
  MAINTENANCE_ENDED: 'Khung bảo trì này đã kết thúc nên không thể hủy.',
  HOLIDAY_EXISTS: 'Ngày này đã có trong danh sách ngày lễ.',
  PRICE_TABLE_INVALID: 'Bảng giá đang có khung giờ không hợp lệ. Vui lòng liên hệ quản trị viên.',
  OUTSIDE_OPENING_HOURS: 'Khung giờ đã chọn nằm ngoài giờ mở cửa của cơ sở.',
  DURATION_OUT_OF_RANGE: 'Thời lượng đã chọn ngắn hơn mức tối thiểu hoặc dài hơn mức tối đa.',
  QUOTE_DATE_OUT_OF_RANGE: 'Chỉ xem giá được từ hôm nay đến tối đa một năm tới.',

  // Online booking (M6)
  IDEMPOTENCY_KEY_INVALID: 'Yêu cầu đặt sân không hợp lệ. Vui lòng tải lại trang và thử lại.',
  IDEMPOTENCY_KEY_REUSED:
    'Yêu cầu đặt sân này trùng với một yêu cầu khác. Vui lòng kiểm tra lại lựa chọn và xác nhận lần nữa.',
  BOOKING_SLOT_TAKEN: 'Khung giờ này vừa có người khác đặt. Vui lòng chọn sân hoặc giờ khác.',
  COURT_UNDER_MAINTENANCE: 'Sân này đang bảo trì trong khung giờ đã chọn. Vui lòng chọn sân khác.',
  COURT_NOT_BOOKABLE: 'Sân này hiện không nhận đặt. Vui lòng chọn sân khác.',
  PRICE_CHANGED:
    'Giá của khung giờ này vừa thay đổi. Vui lòng xem lại giá mới và xác nhận lần nữa.',
  PENDING_LIMIT_REACHED:
    'Bạn đang có số lượt giữ chỗ chờ đặt cọc tối đa. Hãy đợi các lượt đó được đặt cọc hoặc hết hạn rồi đặt tiếp.',
  BOOKING_TOO_SOON: 'Giờ bắt đầu quá gần hiện tại. Vui lòng chọn giờ muộn hơn.',
  BOOKING_DATE_OUT_OF_RANGE: 'Ngày đã chọn nằm ngoài khoảng thời gian được đặt trước.',
};

export function getErrorMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? DEFAULT_MESSAGE;
}

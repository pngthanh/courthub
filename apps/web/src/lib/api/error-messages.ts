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
};

export function getErrorMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? DEFAULT_MESSAGE;
}

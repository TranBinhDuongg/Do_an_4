export const stages = {
  cho_xac_minh: 'Chờ xác minh', da_xac_minh: 'Đã xác minh', tu_choi: 'Không tiếp nhận',
  cho_phan_cong: 'Chờ phân công', da_phan_cong: 'Chờ xuất phát', dang_di_chuyen: 'Đang di chuyển',
  dang_xu_ly: 'Đang cứu hộ', hoan_thanh: 'Hoàn thành', da_huy: 'Đã hủy ca',
};
export const priorities = { binh_thuong: 'Thông thường', cao: 'Ưu tiên cao', khan_cap: 'Khẩn cấp' };
export const sources = { app: 'App báo tin', cuoc_goi_internet: 'Cuộc gọi Internet', cuoc_goi_sim: 'Cuộc gọi SIM' };
export const hasCoordinates = report => typeof report?.latitude === 'number' && Number.isFinite(report.latitude) && typeof report?.longitude === 'number' && Number.isFinite(report.longitude);
export const stateOf = report => report.rescue?.status || report.status;
export const isClosed = report => ['tu_choi', 'hoan_thanh', 'da_huy'].includes(stateOf(report));
export const needsAttention = report => !isClosed(report) && (['cho_xac_minh', 'cho_phan_cong'].includes(stateOf(report)) || report.priority === 'khan_cap');
export const dateTime = value => value ? new Date(value).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
export function filterReports(reports, section, status, search) {
  const term = search.trim().toLocaleLowerCase('vi');
  return reports.filter(report => {
    const inSection = section === 'Lịch sử'
      ? isClosed(report)
      : section === 'Tin báo cứu hộ'
        ? !isClosed(report)
        : section === 'Tổng quan'
          ? needsAttention(report)
          : true;
    return inSection &&
      (status === 'all' || stateOf(report) === status) &&
      `${report.code || ''} ${report.description || ''} ${report.phone || ''} ${report.locationText || ''} ${hasCoordinates(report) ? `${report.latitude} ${report.longitude}` : ''}`.toLocaleLowerCase('vi').includes(term);
  });
}

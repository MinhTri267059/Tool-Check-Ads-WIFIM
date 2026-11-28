# Seline Ads Monitor & Report Studio (WIFIM)

Công cụ giám sát tình trạng chạy quảng cáo Meta Ads đa tài khoản & đa dự án, bảng điện tử chứng khoán Ads (Top Mã Xanh tích cực / Top Mã Đỏ cảnh báo), báo cáo biểu đồ trực quan và trình xuất báo cáo PDF theo mẫu chuẩn `MASTER_PANDA_27-11.pdf`.

## Tính năng chính
1. **Kho Quản lý nhiều Tài khoản Ads (Độc lập)**:
   - Hỗ trợ xác thực qua **Session Cookies (`c_user`, `xs`)** hoặc **Access Token (`EAAB...` / `EAAG...`)**.
   - Hỗ trợ gia hạn/cập nhật lại Cookie & Token tại chỗ khi hết hạn mà không mất dự án hay lịch sử đã lưu.
2. **Quản lý Dự án & Bắt buộc nối Tài khoản Ads**:
   - Ràng buộc khóa ngoại `FOREIGN KEY` trong SQLite giữa Dự án và Tài khoản Ads.
   - Chế độ **100% Chỉ Xem (Read-Only Monitoring)**: Chỉ đọc dữ liệu về phân tích và làm báo cáo, tuyệt đối không gửi lệnh can thiệp ngược vào tài khoản quảng cáo.
3. **Sàn Chứng Khoán Ads Toàn Hệ Thống & Bộ lọc Mốc thời gian kiểu FB Ads**:
   - Chọn mốc thời gian và **Kỳ so sánh** linh hoạt, nhấn **Cập nhật (Quét dữ liệu mới)** để đồng bộ trực tiếp từ Meta Graph API hoặc nạp file CSV từ Ads Manager.
   - Tự động gom toàn bộ Tài khoản & Dự án thành bảng điện tử: **▲ Top Camp Chỉ số Tích cực (Màu Xanh lá — Khoe khách)** và **▼ Top Camp Chỉ số Tiêu cực (Màu Đỏ — Phát hiện nhanh để xử lý)**.
4. **Báo cáo Biểu đồ Trực quan & Xuất PDF chuẩn Master Panda**:
   - 3 chế độ biểu đồ: *So sánh các Chiến dịch*, *Xu hướng theo Ngày*, *Kỳ này vs Kỳ so sánh*.
   - Bản xem trước A4 trực tiếp, cho phép Admin nhập nhận xét (*Kết quả*, *Đánh giá*, *Thực hiện tối ưu*), lưu bản nháp và nhấn **OK · Xuất PDF**.
5. **Cơ sở dữ liệu Quan hệ SQLite 3 (`ads_monitor.db`)**:
   - Lưu trữ chuẩn hóa 8 bảng (`business_managers`, `ads_accounts`, `projects`, `campaigns`, `campaign_daily_insights`, `scan_snapshots`, `printed_reports`, `sync_logs`).

## Cách chạy trên máy cục bộ

```bash
python3 server.py
```

Sau đó mở trình duyệt truy cập: `http://localhost:8765`

# Đặc tả Thiết kế Giao diện Dashboard Chuyên nghiệp (Tailwind v4 + Be Vietnam Pro)

Tài liệu này khóa các quyết định thiết kế đã được phê duyệt dựa trên báo cáo nghiên cứu UI/UX cho **Tool Check Ads WIFIM**:

1. **Kiến trúc Điều hướng (`Fixed Left Sidebar 232px` + `Slim Contextual Topbar 52px`):**
   - Bỏ thanh Top-Nav ngang nhiều tầng và thanh Filter Bar 8 ô lộ thiên.
   - **Sidebar trái (`232px`, ẩn khi in PDF `.no-print`):** Đỉnh đặt Logo + Bộ chuyển Không gian/Dự án (`#global-project-select`); Thân chia 2 nhóm điều hướng (`Giám sát`: `/dashboard`, `/accounts`; `Báo cáo`: `/reports`, `/batch`, `/history`) và danh sách ghim nhanh dự án; Đáy đặt trạng thái `SQLite · Read-Only`, nút tạo nhanh và `Hướng dẫn`.
   - **Topbar mỏng (`52px`, khóa cứng 1 dòng duy nhất):** Trái hiển thị Breadcrumb ngữ cảnh (`14px–15px SemiBold`); Phải hiển thị đúng công cụ của route đang mở — trên `/dashboard` & `/projects/:id` chỉ gồm **1 nút Popover chọn kỳ ngày/giờ** (`#btn-date-popover` mở khung `#date-filter-popover`) + **1 nút Primary CTA `Cập nhật số liệu`** (`#btn-manual-sync`).

2. **Giảm tải Trường dữ liệu (Progressive Disclosure) & Lưới Bento `12 cột`:**
   - **Dải KPI:** Giữ **4 thẻ KPI cốt lõi** trên 1 hàng (`Chi phí`, `Tin nhắn`, `CP/KQ`, `Tiếp cận & CTR/Tần suất`; tự hiện thẻ thứ 5 `GMV & ROAS` khi dự án có phát sinh `GMV > 0`). Mỗi thẻ chỉ gồm 3 dòng (`Nhãn 12px` → `Số chính 24px SemiBold tabular-nums` → `1 dòng phụ so sánh kỳ trước`), bỏ footer 2 cột rườm rà.
   - **Biểu đồ Bento `12 cột` bất đối xứng:** Thay lưới `2x2` đều nhau bằng cặp `8/4` và `7/5` để biểu đồ cột/xu hướng rộng thoáng; bỏ tiền tố `A1.`, `A2.`, `B1.`, `B2.`; căn lại `legend` sang trái (`left: 0, top: 0`), tăng `grid.top` và bật `containLabel: true` trên biểu đồ thanh ngang để triệt tiêu 100% lỗi đè chữ trục và cắt tên Nhóm QC.
   - **Bảng 14 cột trên `/projects/:id`:** Gom toàn bộ chip bật/tắt cột vào **1 nút Dropdown `Cột hiển thị (7/14)`**; mặc định chỉ bật 7 cột thiết yếu (`Ngân sách`, `Chi phí`, `Tin nhắn`, `CP/KQ`, `Tiếp cận`, `CTR`, `CPC`) và gộp `Tên Chiến dịch` nằm ngay dưới `Tên Nhóm QC` ở cột đầu tiên (Cell Stacking).
   - **Khối Cảnh báo & Điểm sáng trên `/dashboard`:** Sửa lỗi lặp chuỗi `Lỗi thanh toán` khi `0đ`, mặc định hiển thị **Top 5 mục** kèm nút `Xem tất cả X mục` / `Thu gọn`.

3. **Bố cục Chuyên biệt cho 4 Module còn lại:**
   - `/accounts`: Ẩn cẩm nang 3 bước vào `<details>` thu gọn ở cuối trang; làm sạch thẻ Tài khoản & bảng Liên kết Dự án.
   - `/reports`: Bàn chế bản 2 cột cuộn độc lập (`calc(100vh - 52px)`): cột trái `380px` chia 4 nhóm Accordion `<details>`, cột phải nền xám đá làm nổi bật tờ giấy A4.
   - `/batch`: Các dự án ở trạng thái `Đã duyệt OK` tự thu gọn thành 1 dòng tóm tắt sạch sẽ; chỉ bung 3 ô nhận xét khi bấm mở sửa hoặc đang chờ duyệt.
   - `/history`: 1 thẻ bảng thống nhất có 3 tab lọc + ô tìm kiếm nhanh + dòng trạng thái SQLite tối giản dưới đáy.

4. **Phối màu `85-10-5`, Quy hoạch Icon (`<= 22` vị trí) & Thang chữ 6 bậc (`Be Vietnam Pro`):**
   - **Phối màu:** 85% nền đá ấm `#fafaf9` / thẻ trắng `#ffffff` viền `1px #e7e5e4`; 10% chữ mực `#0c0a09` / tab active đen than `#1c1917`; 5% màu nhấn `#3ba6f1` chỉ dành cho **1 nút Primary CTA duy nhất** trên màn hình. **Loại bỏ hoàn toàn `.btn-outline-cyan`** trên toàn bộ nút phụ (chuyển hết về nút trắng viền xám `#e7e5e4`).
   - **Icon (`104` → `<= 22`):** Chỉ giữ icon ở 5 mục menu Sidebar, nút icon-only (kính lúp ô search, mũi tên cây `▸/▾`, đóng modal `✕`, lịch trên nút Popover), nút CTA chính (`↻ Cập nhật`, `Xuất PDF/ZIP`) và 1 icon khung trống. Xóa 100% icon ở các nút chữ phụ, tiêu đề card, tab/preset lọc, badge trạng thái và pill `%`.
   - **Thang chữ 6 bậc cố định:** `24px` (Số KPI), `18px` (Tiêu đề trang), `14px` (Tiêu đề Card/Modal), `13px` (Chữ chủ đạo UI/Sidebar/Button/Table `<td>`), `12px` (Header bảng `<th>` viết chữ thường Sentence case & nhãn phụ), `11px` (Badge/Pill/Trục biểu đồ). Xóa toàn bộ dòng `CAPTION IN HOA` thừa nằm đè trên các tiêu đề.

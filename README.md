# Seline Ads Monitor & Report Studio (WIFIM)

Công cụ giám sát hiệu quả quảng cáo **Meta / Facebook Ads** đa tài khoản & đa dự án, hoạt động ở chế độ **100% Chỉ Xem (Read-Only Monitoring — không can thiệp vào Ads Manager)**, tích hợp cơ sở dữ liệu **SQLite 3**, bảng điện tử chứng khoán Ads (Xanh/Đỏ), báo cáo biểu đồ trực quan, xuất báo cáo PDF chuẩn **Master Panda** và **Báo cáo Hàng loạt đa dự án xuất file ZIP**.

---

## 1. Yêu cầu hệ thống (Cài đặt trên máy mới)

Công cụ chạy hoàn toàn bằng **Python tiêu chuẩn (không cần cài `pip` hay `npm`!)**:

- **Python 3.9+** (đã tích hợp sẵn `sqlite3`, `http.server`, `zipfile`).
  - **Windows**: Tải tại https://www.python.org/downloads/ *(lưu ý tích chọn **"Add Python to PATH"** khi cài)*.
  - **macOS**: Thường có sẵn `python3` (hoặc cài qua `brew install python`).
- **Google Chrome** hoặc **Microsoft Edge** *(khuyến nghị có sẵn trên máy để tính năng Báo cáo Hàng loạt tự động xuất từng dự án ra file `.pdf` chuẩn A4 bên trong file `.zip`)*.

---

## 2. Hướng dẫn tải về & khởi chạy trên máy khác

### Cách A: Tải bằng Git (Khuyên dùng — dễ cập nhật sau này)

```bash
git clone https://github.com/MinhTri267059/Tool-Check-Ads-WIFIM.git
cd Tool-Check-Ads-WIFIM
```

### Cách B: Tải trực tiếp file ZIP từ GitHub
1. Truy cập: https://github.com/MinhTri267059/Tool-Check-Ads-WIFIM
2. Bấm nút màu xanh **`<> Code`** → chọn **`Download ZIP`**.
3. Giải nén thư mục `Tool-Check-Ads-WIFIM-main` vào máy.

### Khởi chạy ứng dụng

Mở **Terminal** (macOS/Linux) hoặc **Command Prompt / PowerShell** (Windows) bên trong thư mục vừa tải và chạy:

- **Trên macOS / Linux:**
  ```bash
  python3 server.py
  ```
- **Trên Windows:**
  ```powershell
  python server.py
  ```

Khi thấy dòng sau là đã chạy thành công:
```text
Serving Seline Ads Monitor & Report Studio (SQLite DB) on http://localhost:8765
```

Mở trình duyệt (Chrome / Edge / Safari) và truy cập: **http://localhost:8765**

*(Để tắt ứng dụng: quay lại cửa sổ Terminal/PowerShell và nhấn `Ctrl + C`.)*

---

## 3. Hướng dẫn sử dụng chi tiết từng bước

### Bước 1: Thêm Tài khoản Quảng cáo (Kho Tài khoản Độc lập)
1. Bấm **`+ Thêm tài khoản Ads`** trên thanh menu trên cùng (hoặc vào tab **Tài khoản Ads & Dự án**).
2. Nhập **ID Tài khoản Ads** (`act_...` hoặc dãy số ID) và **Tên gợi nhớ**.
3. Chọn phương thức kết nối:
   - **Session Cookie** *(khuyên dùng)*: Mở Meta Ads Manager trên trình duyệt → nhấn `F12` → tab **Network** → chọn 1 request bất kỳ → copy dòng **`Cookie`** (có chứa `c_user=...; xs=...`) và dán vào ô Cookie.
   - **Hoặc Access Token (`EAAB...` / `EAAG...`)**: Dán thêm Token nếu muốn truy vấn Graph API trực tiếp.
4. Bấm **Lưu tài khoản Ads**.
   - *Khi Cookie hết hạn sau một thời gian*: Vào tab **Tài khoản Ads & Dự án** → bấm **`↻ Cập nhật Cookie / Token`** trên thẻ tài khoản đó để dán Cookie mới. Toàn bộ dự án, số liệu cũ và lịch sử báo cáo trong SQLite vẫn giữ nguyên 100%.

### Bước 2: Tạo Dự án mới & nối với Tài khoản Ads
1. Bấm **`+ Tạo dự án mới`**.
2. Nhập **Tên dự án** (VD: `CHÂU PHẠM`, `LEA`, `TEST IZI HOME`...) và **chọn Tài khoản Ads bắt buộc nối**.
3. Chọn mốc ngày mặc định và bấm **Tạo dự án**.

### Bước 3: Quét dữ liệu & Xem Bảng dữ liệu chung (Xem Tổng & Từng Dự án)
1. Trên thanh lọc **Kỳ phân tích** (kiểu Facebook Ads Manager):
   - Chọn mốc thời gian nhanh (*Hôm nay, 3 ngày qua, 7 ngày qua, 30 ngày qua, Toàn thời gian...*) hoặc nhập **Từ ngày / Từ giờ** → **Đến ngày / Đến giờ** và **Kỳ so sánh**.
2. Bấm nút xanh **`Cập nhật (Quét dữ liệu mới)`**:
   - Nếu đang ở chế độ **`📊 Xem Tổng (Tất cả dự án)`**: hệ thống tự động quét lần lượt tất cả các dự án.
   - Nếu đang chọn **1 dự án cụ thể**: hệ thống quét dữ liệu cho đúng dự án đó.
   - *(Mỗi lần quét tự động lưu 1 bản chụp bất biến vào Kho Lưu Trữ SQLite; cũng hỗ trợ bấm **`📥 Tải file CSV từ Ads Manager`** để nạp file CSV xuất từ Meta).*
3. **Chuyển chế độ xem 1 chạm** trên thanh **`Chế độ xem`** (hoặc menu trên cùng / thanh lọc ngay trên bảng dữ liệu):
   - **`📊 Xem Tổng (Tất cả dự án)`**: Cộng gộp 6 chỉ số KPI, Bảng Điện tử Mã Xanh / Mã Đỏ toàn hệ thống, Bảng So sánh nhanh từng Dự án, Biểu đồ tổng và Bảng dữ liệu chung có thêm cột **`Dự án / TK Ads`**.
   - **`📁 Từng dự án cụ thể`**: Lọc toàn bộ Bảng Điện tử Mã Xanh / Mã Đỏ, 6 thẻ KPI, 3 chế độ Biểu đồ (*So sánh Chiến dịch · Xu hướng theo Ngày · Kỳ này vs Kỳ so sánh*) và Bảng chi tiết chiến dịch về đúng 100% dự án đang chọn.

### Bước 4: Lập Báo cáo lẻ (1 dự án) — Chọn Dự án, Giờ & Ngày → Xuất PDF
1. Bấm nút **`📄 Chọn dự án báo cáo`** trên thanh điều hướng (hoặc trong Monitor / tab Báo cáo).
2. Chọn **Dự án**, chọn **Từ ngày/giờ – Đến ngày/giờ** và **Ngày/Giờ lập báo cáo** (có nút `🕒 Lấy giờ hiện tại`).
3. Bấm **Mở Bản xem trước PDF** (hoặc **Quét dữ liệu mới & Mở Báo cáo**).
4. Admin kiểm tra bản xem trước A4 trực tiếp, nhập 3 mục nhận xét (**`KẾT QUẢ`**, **`ĐÁNH GIÁ`**, **`THỰC HIỆN TỐI ƯU`** — hoặc bấm **Tự động gợi ý**), rồi bấm **`✓ OK · Duyệt & Xuất PDF`** để in/lưu PDF.

### Bước 5: Báo cáo Hàng loạt nhiều Dự án (Nháp → Chờ duyệt → Nhận xét → Xuất file ZIP)
Dùng khi cần làm báo cáo định kỳ (tuần/tháng) cho nhiều khách hàng/dự án cùng lúc:
1. Vào tab **`📦 Báo Cáo Hàng Loạt`** (hoặc bấm nút **`📦 Báo cáo hàng loạt`**).
2. Bấm **`+ Tạo đợt báo cáo hàng loạt mới`**:
   - Đặt tên đợt báo cáo (VD: *Báo cáo tuần 21/11 – 27/11*).
   - Tích chọn **danh sách các dự án** cần báo cáo (`Chọn tất cả` hoặc tích từng dự án).
   - Chọn **Khoảng ngày & giờ thống kê** và **Ngày & giờ làm báo cáo**.
   - Tùy chọn *Tự động gợi ý nhận xét ban đầu* hoặc *Quét dữ liệu mới nhất từ Meta Ads trước khi tạo nháp*.
   - Bấm **`📝 Tạo danh sách Nháp`** (hoặc **`⏳ Tạo & Chuyển Chờ duyệt ngay`**).
3. **Quy trình duyệt 4 bước**:
   - **Bước 1 — Nháp (`📝 Nháp`)**: Danh sách tất cả dự án đã chọn được gom thành các phiếu nháp lưu trong SQLite.
   - **Bước 2 — Chờ duyệt (`⏳ Chờ duyệt`)**: Bấm **`⏳ Chuyển tất cả sang Chờ duyệt`** (hoặc chuyển từng dự án).
   - **Bước 3 — Admin nhập nhận xét & Duyệt OK**: Admin chỉnh sửa trực tiếp `Tiêu đề`, `1. KẾT QUẢ`, `2. ĐÁNH GIÁ`, `3. THỰC HIỆN TỐI ƯU` cho từng dự án, bấm **`👁 Xem trước A4`** để kiểm tra từng bản PDF, rồi bấm **`✓ Duyệt OK dự án này`** (hoặc **`✓ Duyệt OK tất cả`**).
   - **Bước 4 — Xuất file ZIP (`📦 Xuất file ZIP`)**: Bấm nút **`📦 Xuất file ZIP`** → hệ thống tự động kết xuất toàn bộ dự án đã duyệt OK thành từng file **`.PDF` chuẩn A4** (đánh số `01_BAO_CAO_...pdf`, `02_...pdf`) kèm thêm **1 file `00_TONG_HOP_BAO_CAO_HANG_LOAT.csv`** tổng hợp toàn đợt (mở trực tiếp trên Excel tiếng Việt không lỗi font) và tải về 1 file `.zip` duy nhất.

---

## 4. Lưu ý Bảo mật & Mang dữ liệu sang máy khác

- **Bảo mật tuyệt đối trên GitHub**: File cơ sở dữ liệu cục bộ **`ads_monitor.db`** (nơi chứa Facebook Cookie, Access Token và số liệu thực tế của bạn) đã được loại trừ trong `.gitignore` và **KHÔNG bao giờ bị đẩy lên GitHub**.
- Khi tải code về máy mới, hệ thống sẽ tự tạo database `ads_monitor.db` mới hoàn toàn trống.
- **Nếu muốn mang nguyên toàn bộ tài khoản, dự án & lịch sử từ máy cũ sang máy mới**: Bạn chỉ cần copy thủ công file `ads_monitor.db` (từ thư mục cài đặt ở máy cũ, nhớ tắt `server.py` trước khi copy) và dán vào cùng thư mục `Tool-Check-Ads-WIFIM` trên máy mới rồi chạy `python3 server.py` (hoặc `python server.py`).

---

## 5. Cập nhật phiên bản mới sau này (khi dùng Git)

Mỗi khi có bản cập nhật code mới trên GitHub, trên máy khác bạn chỉ cần chạy 1 lệnh:

```bash
git pull origin main
```

File `ads_monitor.db` cục bộ của bạn sẽ được giữ nguyên an toàn.

# Thiết kế Kiến trúc Route-Module, Đại tu UI Chuẩn Seline & Hệ thống Biểu đồ Phân tích (Web + PDF A4)

- **Dự án:** Tool Check Ads WIFIM (`Seline Ads Monitor & Report Studio`)
- **Ngày lập đặc tả:** 23/12/2026
- **Phạm vi:** Tái cấu trúc thư mục theo từng Route-Module (Frontend + Backend), loại bỏ toàn bộ chi tiết "AI Slop" trên giao diện, và bổ sung hệ thống biểu đồ phân tích trên Dashboard Tổng, Trang Chi tiết từng Dự án và Bản in Báo cáo PDF A4 / Batch ZIP.

---

## 1. Mục đích & Lý do thực hiện (Intent & Why)

`Tool Check Ads WIFIM` là công cụ chạy cục bộ trên máy tính của nhân sự vận hành quảng cáo, Account Manager và Admin tại WIFIM (đa số là nhân sự non-tech, mở tool bằng 1 lệnh `python server.py` trên `http://localhost:8765`). Nhân sự dùng công cụ hằng ngày để:
1. Quản lý kho tài khoản Meta Ads (qua Cookie `c_user/xs` hoặc Token `EAAG/EAAB`) và nối từng dự án khách hàng với tài khoản Ads tương ứng.
2. Quét số liệu 3 tầng (`Chiến dịch ▸ Nhóm quảng cáo ▸ Quảng cáo`) theo kỳ phân tích & kỳ đối chiếu để theo dõi chi phí, tin nhắn, CP/KQ, tương tác, tiếp cận, hiển thị, CPC, CTR, GMV.
3. Chốt nhận xét Admin (`Kết quả`, `Đánh giá`, `Thực hiện tối ưu`), chọn lọc cây Nhóm QC / Bài QC và xuất báo cáo **PDF A4 lẻ** hoặc **gói ZIP hàng loạt nhiều dự án** gửi khách hàng.

**Ba vấn đề cốt lõi cần giải quyết trong đợt nâng cấp lớn này:**
1. **Kiến trúc nguyên khối quá tải:** Toàn bộ mã nguồn đang dồn vào vài file khổng lồ (`index.html` ~1.800 dòng, `app.js` ~6.130 dòng, `styles.css` ~1.830 dòng, `server.py` ~1.200 dòng, `database.py` ~1.200 dòng), trộn lẫn cả màn hình *Xem Tổng đa dự án* và *Chi tiết 1 dự án* chung vào một tab duy nhất khiến việc mở rộng biểu đồ và bảo trì rất dễ xung đột.
2. **Giao diện nhiễm nặng "AI Slop":** Dù đã có tài liệu tham chiếu `DESIGN.md` theo phong cách *Seline Analytics* (tối giản, ấm áp, biên tập tinh gọn), giao diện hiện tại lại chứa nhiều yếu tố màu mè dư thừa: khối Hero quảng cáo chữ `52px` + đoạn hướng dẫn dài + hình vẽ mascot chiếm chỗ cố định trên đầu màn hình làm việc; cụm avatar giả (`MT`, `AD`); hơn 80 emoji (`📊`, `📦`, `📄`, `🟢`, `📁`, `⚠️`, `🔒`...) rải khắp menu và nút bấm; băng chữ chạy ngang xanh/đỏ kiểu "Sàn Chứng Khoán Ads"; các nút thao tác và ô chọn dự án bị lặp lại 2–3 lần trên cùng một khung nhìn; và trang Lưu trữ phơi nguyên bảng cấu trúc 8 bảng SQLite (`PK / FK`) ra trước mặt nhân sự non-tech.
3. **Thiếu hệ thống biểu đồ phân tích chuyên sâu theo đúng ngữ cảnh:** Khách hàng yêu cầu bổ sung biểu đồ ở **2 cấp độ tách biệt** — (a) **Dashboard chính** (nhìn tổng thể và so sánh giữa các dự án trong hệ thống) và (b) **Trang chi tiết từng dự án** (đi sâu vào diễn biến ngày, đóng góp của từng Nhóm QC / Bài QC, phễu chuyển đổi & tần suất lặp quảng cáo), đồng thời cho phép **tùy chọn đính kèm biểu đồ dự án vào file báo cáo PDF A4 / ZIP** gửi khách.

---

## 2. Mục tiêu, Ngoài phạm vi & Điều cấm kỵ (Goals, Non-Goals & Anti-Goals)

### 2.1. Mục tiêu (Goals)
1. **Kiến trúc thư mục 1-1 theo từng Route-Module:** Tách riêng `/dashboard` (Tổng quan đa dự án) và `/projects/:id` (Chi tiết 1 dự án) cùng 4 nghiệp vụ còn lại thành **6 Route sạch**, mỗi route nằm trong **1 thư mục module độc lập** (`frontend/modules/<ten-module>/` gồm `index.js`, `view.js`, `style.css`), kết hợp với `backend/` chia rõ `routes/`, `services/`, `repositories/`.
2. **Giữ nguyên vận hành Zero-Setup cho máy non-tech:** Chạy ngay bằng `python server.py` (Python 3.9+ stdlib, không cần `pip install`, không cần `npm install` hay bước build Vite/Webpack). Thư viện biểu đồ được tải sẵn về lưu cục bộ trong repo (`frontend/vendor/`).
3. **Đại tu UI sạch "AI Slop" đúng chuẩn Seline Editorial Analytics (`DESIGN.md`) + Đồng bộ Font `Be Vietnam Pro` Local:** Nền giấy ấm `#fafaf9`, thẻ trắng `#ffffff` viền mảnh `1px solid #e8e6e5`, chữ `#0c0a09` trên phông **`Be Vietnam Pro` tải về lưu local 100%** kết hợp `font-variant-numeric: tabular-nums` cho mọi con số, đúng 1 nút hành động chính màu `#3ba6f1` trên mỗi vùng nhìn, thay 100% emoji cấu trúc bằng bộ icon SVG nét mảnh `1.5px` đồng nhất.
4. **Hệ thống Biểu đồ SVG sắc nét trên cả Web tương tác và trang in PDF A4 (hỗ trợ 2 giao diện PDF Bản cũ & Bản mới):**
   - **4 biểu đồ cấp hệ thống trên `/dashboard`** (`A1`–`A4`).
   - **4 biểu đồ chẩn đoán chuyên sâu trên `/projects/:id`** (`B1`–`B4`).
   - **Khối biểu đồ in A4 tùy chọn bật/tắt** trên cả `/reports` (PDF lẻ) và `/batch` (xuất ZIP hàng loạt), đi kèm **tùy chọn 2 mẫu giao diện PDF A4 (`Bản cũ — Xanh lá truyền thống` & `Bản mới — Seline Hiện đại`)** cùng dùng font `Be Vietnam Pro`.
5. **Bảo toàn 100% dữ liệu SQLite & tính năng nghiệp vụ hiện có:** Tương thích ngược hoàn toàn với file `ads_monitor.db` hiện tại (bao gồm phiên tài khoản thật đang lưu trên máy người dùng), giữ trọn luồng quét Meta Graph API v21.0 3 tầng, phân trang tài khoản lớn, nhận diện trạng thái `Lỗi thanh toán`, nhập file CSV/TSV/JSON, cây chọn Nhóm QC / Bài QC, xuất PDF cấp `Nhóm QC` hoặc `Quảng cáo lẻ`, và đóng gói ZIP + CSV tổng hợp.

### 2.2. Ngoài phạm vi (Non-Goals)
- Không xây dựng hệ thống tài khoản đăng nhập người dùng (Auth/RBAC) hay triển khai lên cloud đa người dùng.
- Không thêm bất kỳ tính năng chỉnh sửa/tắt/bật chiến dịch nào đẩy ngược lên Meta Ads Manager (giữ nguyên nguyên tắc **100% Read-Only**).
- Không thay đổi cấu trúc bảng cốt lõi của SQLite gây mất tương thích với `ads_monitor.db` đang có.

### 2.3. Điều cấm kỵ (Anti-Goals — Làm đúng kỹ thuật nhưng vi phạm các điều này vẫn coi là thất bại)
- Bắt máy nhân sự non-tech phải cài Node.js, chạy `npm install`, `pip install`, hoặc phụ thuộc mạng Internet/CDN mới vẽ được biểu đồ.
- Tái xuất hiện phong cách "AI Slop": dải màu cầu vồng/neon lòe loẹt trên biểu đồ, đổ bóng 3D/glassmorphism dày, dùng emoji làm icon điều hướng, bảng điện tử chứng khoán chạy chữ, banner khẩu hiệu marketing trong màn hình vận hành, hoặc đặt 2–3 nút xanh đậm cạnh nhau.
- Xuất biểu đồ ra PDF dưới dạng ảnh `<canvas>` mờ vỡ hạt hoặc để khối biểu đồ bị cắt đôi ngang trang giấy A4 khi in.
- Làm gãy các điểm vào hiện có (`python server.py`, `python seed_test_data.py`, `node render_sheets.mjs`, và bộ test tự động trong `tests/`).

---

## 3. Ràng buộc kỹ thuật & An toàn (Constraints)

1. **Backend Runtime:** Chỉ dùng thư viện chuẩn Python 3.9+ (`http.server`, `socketserver`, `sqlite3`, `urllib`, `json`, `csv`, `zipfile`, `tempfile`, `subprocess`, `concurrent.futures`).
2. **Frontend Runtime:** HTML5 + CSS3 + Native Browser ES6 Modules (`<script type="module">`). Thư viện biểu đồ được vendor trực tiếp dạng file ES Module đơn lẻ tại `frontend/vendor/echarts.esm.min.js` (Apache ECharts 5.5+, bản quyền Apache-2.0, chạy offline 100%).
3. **Font chữ (`Be Vietnam Pro` Local 100% cho toàn bộ dự án):**
   - Bỏ hoàn toàn liên kết Google Fonts CDN và các phông cũ (`Inter`, `Inter Tight`, `Times New Roman`).
   - Tải và lưu trực tiếp bộ file font **`Be Vietnam Pro`** định dạng `.woff2` (đầy đủ dải tiếng Việt `vietnamese` + `latin`, các độ đậm `400`, `500`, `600`, `700`) vào `frontend/assets/fonts/`.
   - Khai báo `@font-face` tại `frontend/styles/tokens.css` và áp dụng thống nhất `--font-sans: "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` cho **toàn bộ ứng dụng**: giao diện Web 6 module, nhãn/trục/tooltip của mọi biểu đồ ECharts SVG, và cả 2 chế độ giao diện của tờ báo cáo in PDF A4 / Batch ZIP.
   - Khi `backend/services/pdf_zip.py` xuất HTML tạm ra thư mục `tempfile` cho Chrome/Edge Headless in PDF, hệ thống tự chèn `<base href="...">` (hoặc ánh xạ đường dẫn tuyệt đối `file:///...`) tới thư mục gốc dự án để trình in PDF offline luôn nạp đúng file font `Be Vietnam Pro` `.woff2` cục bộ.
4. **Tương thích ngược Entrypoints & Tests:**
   - `server.py` và `database.py` ở thư mục gốc được giữ làm facade mỏng điều hướng vào `backend/` (đặc biệt thuộc tính `database.DB_PATH` và `database.LEGACY_JSON_PATH` khi bị gán lại trong `tests/test_adset_reporting.py` phải phản ánh trực tiếp xuống tầng repository SQLite).
   - `render_sheets.mjs` chuyển sang `import` trực tiếp ES Module từ `frontend/shared/report-a4/index.js` nhưng giữ nguyên giao diện CLI `stdin JSON -> stdout JSON` để `seed_test_data.py` hoạt động không đổi.
5. **An toàn Meta Ads & Bảo mật dữ liệu:** Mọi request tới `graph.facebook.com` hoặc `adsmanager.facebook.com` chỉ dùng phương thức `GET`. Tuyệt đối không commit `ads_monitor.db`, Cookie hay Access Token lên Git.

---

## 4. Các Phương án Kiến trúc đã cân nhắc & Lựa chọn (Approaches)

### 4.1. Kiến trúc Điều hướng & Phân chia Thư mục Module
1. **Phương án 1 (Đã được chốt chọn): Clean-URL Router (`History API`) + Native ES6 Modules theo từng thư mục + `server.py` SPA Fallback**
   - Mỗi route (`/dashboard`, `/projects/:id`, `/accounts`, `/reports`, `/batch`, `/history`) ánh xạ 1-1 tới một thư mục module độc lập trong `frontend/modules/`.
   - `server.py` phục vụ tài nguyên tĩnh (`/frontend/*`, `/favicon.ico`...) và tự trả khung `index.html` cho các đường dẫn giao diện sạch khi người dùng F5 hoặc mở link trực tiếp.
   - *Lý do chọn:* URL sạch sẽ đúng chuẩn sản phẩm thực tế (`/projects/proj_1`), không bị lỗi 404 khi F5, dữ liệu `/api/data` được giữ trong `store.js` nên chuyển qua lại giữa *Dashboard Tổng ↔ Chi tiết dự án ↔ Xuất PDF* mượt tức thì trên máy yếu và giữ liền mạch bộ lọc kỳ phân tích.
2. **Phương án 2 (Loại): Multi-Page HTML độc lập cho từng Route (MPA)**
   - *Đánh đổi khiến loại bỏ:* Mỗi lần chuyển trang phải tải lại toàn bộ HTML/JS và gọi lại `/api/data` đọc toàn bộ SQLite từ đầu, gây chớp trắng trang và đứt mạch bộ lọc ngày/giờ đang thao tác.
3. **Phương án 3 (Loại): Hash Router (`#/dashboard`, `#/projects/:id`) + ES6 Modules**
   - *Đánh đổi khiến loại bỏ:* URL vướng ký tự `#/` kém chỉn chu trong khi ứng dụng luôn chạy qua `python server.py` (ta kiểm soát hoàn toàn HTTP handler với chưa đầy 15 dòng fallback).

### 4.2. Công nghệ Vẽ Biểu đồ cho cả Web & Bản in PDF A4
- **Quyết định (Người dùng đã đồng ý cho phép tải thư viện về local):** Sử dụng **Apache ECharts 5 bản ES Module lưu cục bộ (`frontend/vendor/echarts.esm.min.js`)** bọc qua lớp adapter chuẩn hóa `frontend/shared/charts/`:
  - **Trên trình duyệt (`/dashboard` & `/projects/:id`):** Khởi tạo với `{ renderer: 'svg' }` — cho chất lượng vector sắc nét, có sẵn tooltip đối chiếu đa chỉ số khi rê chuột, bật/tắt chuỗi dữ liệu trên legend, trục đôi (Cột Chi phí + Đường Tin nhắn / CP-KQ), biểu đồ Donut, Funnel và tự co giãn theo khung nhìn (`ResizeObserver`).
  - **Trên bản xem trước A4, lệnh in PDF lẻ & xuất Batch ZIP (`shared/report-a4/` & `render_sheets.mjs`):** Sử dụng chế độ SSR tích hợp sẵn của ECharts `echarts.init(null, null, { renderer: 'svg', ssr: true, width, height })` + `chart.renderToSVGString()`. Cơ chế này xuất đồng bộ (synchronous) ra chuỗi `<svg>...</svg>` tinh khiết **không cần thẻ `<canvas>`, không cần DOM ảo**, nhúng thẳng vào chuỗi HTML của trang A4 để cả `window.print()`, Chrome/Edge Headless khi nén ZIP và Node.js test đều cho ra kết quả vector sắc nét giống hệt nhau 100%.

---

## 5. Thiết kế Chi tiết (Detailed Architecture & Specifications)

### 5.1. Cấu trúc Thư mục Chuẩn (Frontend + Backend)

```text
Tool-Check-Ads-WIFIM/
├── server.py                        # Điểm chạy chính (`python server.py`) + re-export tương thích test cũ
├── database.py                      # Facade tương thích ngược nối sang backend/repositories/db.py
├── seed_test_data.py                # Script nạp dữ liệu mẫu đa dự án 3 tầng để demo & kiểm thử biểu đồ
├── render_sheets.mjs                # CLI Node ESM import trực tiếp frontend/shared/report-a4/index.js
├── index.html                       # Khung App Shell tối giản (Top Nav, Thanh lọc kỳ theo ngữ cảnh, <main id="app-outlet">, Modals dùng chung, Toast)
├── DESIGN.md                        # Quy chuẩn thiết kế Seline Analytics
├── README.md                        # Tài liệu hướng dẫn cài đặt & vận hành cập nhật mới
├── backend/
│   ├── __init__.py
│   ├── app.py                       # ThreadingTCPServer & RequestHandler (API + static + SPA clean-URL fallback)
│   ├── routes/
│   │   ├── __init__.py
│   │   └── api.py                   # Điều phối các endpoint /api/data, /api/db-stats, /api/save, /api/reset, /api/sync-account, /api/test-connection, /api/export-batch-zip, /api/shutdown
│   ├── services/
│   │   ├── __init__.py
│   │   ├── meta_ads.py              # Trích xuất token từ Cookie, quét Graph API v21.0 3 tầng, phân trang, chuẩn hóa trạng thái & tin nhắn
│   │   └── pdf_zip.py               # Ghép trọn bộ CSS trang in + SVG chart, gọi Chrome/Edge Headless xuất PDF, đóng gói ZIP + CSV UTF-8 BOM
│   └── repositories/
│       ├── __init__.py
│       └── db.py                    # Kết nối SQLite WAL, khởi tạo & migrate 10 bảng, đọc/ghi state toàn cục
├── frontend/
│   ├── main.js                      # Khởi động ứng dụng: nạp /api/data vào store, gắn modal & thanh lọc kỳ, kích hoạt router
│   ├── assets/
│   │   └── fonts/                   # Bộ font Be Vietnam Pro (.woff2: 400, 500, 600, 700 — vietnamese + latin) lưu local offline
│   ├── vendor/
│   │   └── echarts.esm.min.js       # Thư viện Apache ECharts 5 ESM lưu local (chạy offline, không CDN)
│   ├── styles/
│   │   ├── tokens.css               # Biến màu sắc, font chữ, spacing, bo góc, đổ bóng từ DESIGN.md
│   │   ├── base.css                 # Reset, quy tắc tabular-nums, nút bấm, ô nhập, bảng dữ liệu, nhãn trạng thái, hộp thoại <dialog>, toast
│   │   └── shell.css                # Thanh điều hướng trên cùng, thanh chọn kỳ phân tích, khung trang chính
│   ├── core/
│   │   ├── router.js                # Bộ định tuyến History API hỗ trợ tham số động (:id), query string & vòng đời mount/unmount của từng module
│   │   ├── store.js                 # Quản lý trạng thái trung tâm (appState, bộ lọc tạm thời, cơ chế subscribe & lưu /api/save)
│   │   ├── api.js                   # Hàm gọi HTTP tới các endpoint /api/*
│   │   ├── format.js                # Định dạng tiền Việt, phần trăm, chênh lệch tăng/giảm, tính mốc ngày preset & kỳ so sánh, escapeHtml
│   │   └── modals.js                # Điều khiển các hộp thoại dùng chung (Thêm TK Ads, Gia hạn Cookie, Tạo Dự án, Đổi TK nối, Chọn nhanh Báo cáo, Tạo Đợt ZIP, Hướng dẫn lấy Cookie)
│   ├── shared/
│   │   ├── icons.js                 # Bộ icon SVG outline 1.5px đơn sắc thay thế toàn bộ emoji trên giao diện
│   │   ├── adgroups.js              # Logic 3 tầng Campaign ▸ Ad Set ▸ Ad: gom nhóm cấp Ad Set, lọc trạng thái, parse file CSV/TSV/JSON, tự sinh gợi ý nhận xét, dựng cây tích chọn
│   │   ├── charts/
│   │   │   ├── index.js             # Adapter thống nhất: mountChart(el, option, hooks) cho Web & renderChartSvg(option, {width, height}) cho PDF/Node
│   │   │   ├── seline-theme.js      # Cấu hình bảng màu & kiểu chữ Seline nghiêm ngặt cho ECharts
│   │   │   ├── dashboard-charts.js  # Hàm tạo cấu hình & chuẩn hóa dữ liệu cho 4 biểu đồ Dashboard (A1–A4)
│   │   │   └── project-charts.js    # Hàm tạo cấu hình & chuẩn hóa dữ liệu cho 4 biểu đồ Chi tiết dự án (B1–B4) & cặp biểu đồ in PDF A4
│   │   └── report-a4/
│   │       ├── index.js             # prepareReportRowsAndDaily() & buildReportA4SheetHtml() thuần ES Module (nhúng SVG chart khi opts.showCharts bật)
│   │       └── report-a4.css        # CSS khung giấy A4 trên màn hình & quy tắc @media print / ngắt trang
│   └── modules/
│       ├── dashboard/               # Route: /dashboard
│       │   ├── index.js
│       │   ├── view.js
│       │   └── style.css
│       ├── project-detail/          # Route: /projects/:id
│       │   ├── index.js
│       │   ├── view.js
│       │   └── style.css
│       ├── accounts/                # Route: /accounts
│       │   ├── index.js
│       │   ├── view.js
│       │   └── style.css
│       ├── report-studio/           # Route: /reports
│       │   ├── index.js
│       │   ├── view.js
│       │   └── style.css
│       ├── batch-reports/           # Route: /batch
│       │   ├── index.js
│       │   ├── view.js
│       │   └── style.css
│       └── history/                 # Route: /history
│           ├── index.js
│           ├── view.js
│           └── style.css
└── tests/
    ├── test_adset_reporting.py
    ├── test_frontend_adsets.mjs
    └── test_charts_and_router.mjs
```

---

### 5.2. Hợp đồng Định tuyến (Routing Contract) & Chuẩn hóa Ngữ cảnh

| Đường dẫn URL | Thư mục Module | Vai trò nghiệp vụ & Hành vi trạng thái | Thanh lọc Kỳ & Quét dữ liệu (Filter Bar) |
|---|---|---|---|
| `/` | *(Redirect)* | Tự động `history.replaceState` sang `/dashboard`. | — |
| `/dashboard` | `modules/dashboard/` | **Tổng quan hệ thống đa dự án:** 6 thẻ KPI tổng toàn hệ thống, 4 biểu đồ tổng hợp (`A1`–`A4`), bảng xếp hạng so sánh nhanh các dự án, và bảng Điểm sáng / Cảnh báo vận hành toàn hệ thống. Nhấn vào tên một dự án, lát cắt Donut hoặc cột dự án sẽ chuyển sang `/projects/:id`. | **Hiển thị (Phạm vi: Xem tổng toàn hệ thống):** *(Quyết định kỹ thuật — Builder Call)* Đổi dropdown/ô ngày trên `/dashboard` chỉ cập nhật bộ lọc xem tổng `dashboardFilter` và lọc tức thì từ dữ liệu `dailyMetrics` / SQLite cục bộ (không tự động bắn hàng loạt request lên Meta Graph API gây rủi ro checkpoint, cũng không âm thầm ghi đè kỳ báo cáo riêng đang lưu của từng dự án). Chỉ khi người dùng chủ động bấm nút **`Cập nhật số liệu`**, hệ thống mới đồng bộ kỳ ngày đang chọn và quét live Meta Graph API cho các dự án. |
| `/projects/:id` | `modules/project-detail/` | **Chi tiết 1 dự án:** Breadcrumb `Tổng quan / [Tên dự án]` kèm dropdown nhảy nhanh sang dự án khác và nút `Xuất báo cáo PDF` (mở `/reports?projectId=:id`), 6 thẻ KPI của dự án kèm % tăng/giảm so với kỳ đối chiếu, 4 biểu đồ chẩn đoán dự án (`B1`–`B4`), bảng dữ liệu Nhóm QC / Bài QC (tùy chọn ẩn/hiện cột, tìm kiếm, lọc trạng thái, nhập CSV, thêm dòng tay), và bảng gom theo Chiến dịch. Nếu `:id` không tồn tại thì thông báo nhẹ và quay về `/dashboard`. | **Hiển thị (Phạm vi: Riêng dự án `:id`):** *(Quyết định kỹ thuật — Builder Call)* Đổi ô ngày cập nhật kỳ xem của dự án `:id` và tính lại tức thì trên dữ liệu cục bộ nếu có; chỉ gọi `/api/sync-account` lên Meta Graph API khi người dùng bấm nút **`Cập nhật số liệu`**. |
| `/accounts` | `modules/accounts/` | **Tài khoản Ads & Dự án:** Danh sách thẻ tài khoản Meta Ads (kiểm tra kết nối, gia hạn Cookie/Token, xóa TK rảnh), bảng liên kết `Dự án ↔ Tài khoản Ads`, và cẩm nang thu gọn hướng dẫn lấy Cookie / Token `EAAG`. | **Ẩn** (giúp màn hình quản trị tài khoản thoáng sạch). |
| `/reports` *(hỗ trợ `?projectId=...`)* | `modules/report-studio/` | **Xuất PDF lẻ (Report Studio):** Cột trái chỉnh tiêu đề, ngày/giờ kỳ báo cáo & giờ lập, cây chọn 3 tầng Nhóm QC ▸ Bài QC, nhận xét Admin (có gợi ý tự động), cấu hình trang in (**chọn Giao diện PDF: `Bản mới (Seline Hiện đại)` hoặc `Bản cũ (Xanh lá truyền thống)`**, cấp dòng `Nhóm QC` / `QC lẻ`, bật/tắt **Khối Biểu đồ phân tích**, Trang 2 Meta Ads, Trang 3 Số liệu ngày). Cột phải xem trước trực tiếp tờ A4 và duyệt in PDF. | **Ẩn** (vì cột trái của Studio đã có bộ chọn ngày/giờ báo cáo chuyên biệt). |
| `/batch` *(hỗ trợ `?batchId=...`)* | `modules/batch-reports/` | **Báo cáo hàng loạt (ZIP):** Quản lý các đợt báo cáo nhiều dự án qua quy trình 4 bước (`Nháp → Chờ duyệt → Duyệt OK → Xuất ZIP`), tùy chọn in hàng loạt (**chọn Giao diện PDF `Bản mới` / `Bản cũ`**, kèm công tắc **Kèm Biểu đồ dự án**), sửa nhận xét trực tiếp và xem trước A4 từng dự án. | **Ẩn** (mỗi đợt báo cáo có kỳ ngày/giờ độc lập). |
| `/history` | `modules/history/` | **Lịch sử & Bản lưu:** Giao diện nghiệp vụ sạch gồm 3 tab con: `1. Báo cáo PDF đã xuất` (xem lại / in lại), `2. Bản chụp dữ liệu quét (Snapshots)` (khôi phục / đối chiếu), `3. Nhật ký đồng bộ` — kèm thanh trạng thái lưu trữ nhỏ gọn dưới chân trang (`Lưu trữ cục bộ SQLite · Dung lượng X MB` + nút `Làm mới` / `Đặt lại dữ liệu`). | **Ẩn**. |

**Quy tắc xử lý URL phía `backend/app.py`:**
- Các request bắt đầu bằng `/api/` chuyển vào `backend/routes/api.py` (nếu không khớp trả `404 JSON`).
- Các request `GET` trùng với file thực tế tồn tại trong thư mục dự án (như `/frontend/...`, `/styles.css` nếu có, v.v., có kiểm tra chống path traversal và chặn truy cập trực tiếp file `.db`, `.py`) thì trả file tĩnh với đúng MIME type (`.js`/`.mjs` → `application/javascript; charset=utf-8`, `.css` → `text/css; charset=utf-8`, `.svg` → `image/svg+xml`).
- Mọi request `GET` điều hướng giao diện hợp lệ (`/`, `/dashboard`, `/projects/<id>`, `/accounts`, `/reports`, `/batch`, `/history`) trả về nội dung `index.html` với mã `200 OK` để `router.js` dựng đúng module tương ứng khi người dùng F5.

**Vòng đời Module CSS & DOM (`router.js`):**
- Mỗi module xuất chuẩn một object `{ id, cssUrl, mount(outletEl, ctx), unmount() }`.
- Khi chuyển route, `router.js` tự gắn thẻ `<link rel="stylesheet" data-module-css="...">` của module đó (nếu chưa gắn), gọi `unmount()` của module cũ (để `dispose()` toàn bộ instance ECharts và gỡ event listener, tránh rò rỉ bộ nhớ trên máy yếu), rồi gọi `mount()` của module mới.

---

### 5.3. Quy chuẩn Đại tu UI — Xóa bỏ "AI Slop", Chuẩn hóa Seline Analytics

1. **Những thành phần bị loại bỏ hoàn toàn:**
   - **Xóa khối Hero Marketing** ở đầu trang (tiêu đề `52px`, đoạn văn hướng dẫn 3 bước chiếm 180px chiều cao dọc, và hình vẽ mascot). Hướng dẫn cho người mới chỉ xuất hiện đúng lúc ở *Trạng thái trống (Empty State)* khi hệ thống chưa có dự án nào hoặc khi bấm nút `? Hướng dẫn` trên góc phải thanh điều hướng.
   - **Xóa cụm Avatar giả (`MT`, `AD`)** trên thanh Top Nav; thay bằng nhãn trạng thái hệ thống tinh gọn cạnh logo (ví dụ: `9 dự án · 4 TK Ads` + chấm trạng thái Read-Only).
   - **Xóa toàn bộ 80+ emoji cấu trúc** trên thanh menu, tiêu đề thẻ, nút bấm, nhãn trạng thái (`📊`, `📦`, `📄`, `🟢`, `💰`, `📂`, `⚠️`, `🔒`, `🕒`, `✨`...); thay bằng hàm `icon(name, size)` trong `frontend/shared/icons.js` vẽ SVG nét mảnh `stroke-width="1.5"` kế thừa `currentColor`.
   - **Xóa bỏ trò "Sàn Chứng Khoán Ads" (băng chữ đen chạy ngang + 2 bảng phủ nền xanh lá / đỏ chói mắt):** Thay thế bằng khối **`Điểm sáng & Cảnh báo Vận hành`** mang phong cách biên tập điềm tĩnh của Seline — thẻ nền trắng `#ffffff`, viền mảnh `#e8e6e5`, chỉ dùng chấm tròn trạng thái `6px` và nhãn pill nhỏ gọn tinh tế cho chỉ số tăng/giảm hoặc cảnh báo `Lỗi thanh toán` / `CP/KQ cao` / `Kẹt phân phối 0đ`.
   - **Xóa sự trùng lặp nút bấm và 3 bộ chuyển dự án chồng chéo:**
     - Thanh điều hướng trên cùng (Top Nav) gồm: **Logo + 5 mục điều hướng chính** (`Tổng quan` `/dashboard`, `Tài khoản & Dự án` `/accounts`, `Xuất PDF` `/reports`, `Báo cáo hàng loạt` `/batch` kèm badge số chờ duyệt, `Lịch sử` `/history`) và cụm thao tác nhanh gọn bên phải (`Chọn nhanh dự án` nhảy thẳng tới `/projects/:id`, nút `+ Tạo mới` mở menu/modal Thêm TK hoặc Dự án, và nút `?` mở hướng dẫn).
     - Mỗi màn hình chỉ có **tối đa 1 nút Primary CTA tô nền `#3ba6f1`** (trên `/dashboard` và `/projects/:id` là nút `Cập nhật số liệu`; trên `/reports` là nút `Duyệt & Xuất PDF`; trên `/batch` là nút `Xuất file ZIP` hoặc `+ Tạo đợt báo cáo`). Tất cả nút phụ đều dùng kiểu Ghost hoặc viền mảnh `#e8e6e5`.
   - **Xóa bảng phơi cấu trúc 8 bảng SQL (`PK / FK`)** khỏi màn hình `/history` để nhân sự non-tech không bị rối bởi thuật ngữ cơ sở dữ liệu.

2. **Quy chuẩn Số liệu & Bảng biểu:**
   - Bắt buộc áp dụng `font-variant-numeric: tabular-nums` cho toàn bộ thẻ KPI, cột số trong bảng, nhãn trục biểu đồ và tooltip để các hàng số tiền `VNĐ`, `%`, `CP/KQ` thẳng cột tuyệt đối.
   - Bảng màu giao diện tuân thủ chặt `DESIGN.md`: Nền trang `#fafaf9`, bề mặt thẻ `#ffffff`, viền `#e8e6e5`, chữ chính `#0c0a09`, chữ phụ `#78716c`, chữ mờ `#a8a29e`, điểm nhấn duy nhất `#3ba6f1` / `#c1e1f7`. Màu ngữ nghĩa (xanh ngọc trầm `#0f766e` cho tín hiệu tốt, vàng hổ phách `#b45309` cho lưu ý, đỏ trầm `#be123c` cho lỗi thanh toán / vượt ngưỡng chi phí) chỉ dùng ở chữ, chấm nhỏ `6px` hoặc pill nền cực nhạt — tuyệt đối không tô tràn nền thẻ hay đầu bảng.

---

### 5.4. Đặc tả Hệ thống Biểu đồ Phân tích (`frontend/shared/charts/`)

Mọi biểu đồ dùng chung theme Seline (`seline-theme.js`): font `Be Vietnam Pro`, lưới ngang nét đứt mảnh `#e8e6e5`, bỏ viền khung rườm rà, tooltip nền trắng `#ffffff` viền `#e8e6e5` đổ bóng nhẹ hiển thị số tiền Việt Nam (`1.088.466đ`) và tỷ lệ chuẩn xác.

#### A. Bốn Biểu đồ trên Dashboard Chính (`/dashboard` — So sánh & Điều hành Đa dự án)
Bố cục lưới 2x2 ngay dưới dải 6 thẻ KPI tổng hệ thống (tự ẩn gọn khi hệ thống có `0` dự án; vẫn hiển thị đầy đủ khi có từ `1` dự án trở lên):

1. **`A1` — Phân bổ Tỷ trọng Chi tiêu theo Dự án (Donut Chart + Center Total):**
   - *Dữ liệu vào:* Tổng `spend` kỳ hiện tại của từng dự án trong `appState.projects` (dựa trên các dòng quảng cáo theo bộ lọc hoạt động đang chọn).
   - *Quy tắc xử lý:* Sắp xếp giảm dần theo `spend`; hiển thị riêng tối đa **Top 6 dự án**, các dự án còn lại gom vào lát `"Dự án khác"` để biểu đồ không bị vụn. Giữa vòng Donut hiển thị **Tổng chi tiêu toàn hệ thống** và số dự án đang phát sinh chi phí.
   - *Tương tác:* Rê chuột xem `Chi tiêu (VNĐ)`, `% Tỷ trọng`, `Số tin nhắn`; nhấn vào lát cắt của dự án nào chuyển thẳng sang `/projects/:id` của dự án đó. Nếu tổng chi tiêu toàn hệ thống bằng `0đ`, hiển thị vòng xám nhạt kèm trạng thái `"Chưa phát sinh chi tiêu trong kỳ"`.
2. **`A2` — Tương quan Chi phí, Tin nhắn & CP/KQ giữa các Dự án (Combo Bar + Line 2 trục):**
   - *Dữ liệu vào:* Top 10 dự án có chi tiêu cao nhất (có nút chuyển xem `Tất cả` nếu > 10 dự án).
   - *Biểu diễn:* Trục tung trái là **Cột Chi phí (`#1c1917` Soot)**; trục tung phải (chuyển đổi linh hoạt bằng nút pill nhỏ trên góc thẻ giữa `Tin nhắn` và `CP/KQ`) là **Đường điểm nhấn (`#3ba6f1` Cyan Signal)**.
   - *Giá trị nghiệp vụ:* Nhìn ra ngay dự án nào ngốn nhiều tiền nhưng đường Tin nhắn tụt thấp (hoặc đường `CP/KQ` vọt cao bất thường). Nhấn vào cột dự án mở `/projects/:id`.
3. **`A3` — Xu hướng Chi tiêu & Tin nhắn Toàn hệ thống theo Ngày (Dual-Axis Area/Bar + Line):**
   - *Dữ liệu vào:* Cộng gộp `dailyMetrics` của tất cả dự án theo từng `isoDate` tăng dần trong kỳ đang chọn.
   - *Biểu diễn:* Cột mảnh / vùng mờ là **Tổng chi phí mỗi ngày**, đường nét liền `#3ba6f1` là **Tổng tin nhắn mỗi ngày**.
   - *Trường hợp kỳ chỉ có 1 ngày (ví dụ lọc "Hôm qua" `14/12/2026`):* Tự động chuyển sang biểu đồ cột ngang xếp hạng Chi tiêu & Tin nhắn các dự án trong ngày đó (thay vì vẽ 1 chấm đơn độc trên trục thời gian).
4. **`A4` — Sức khỏe Phân phối Nhóm QC & Tiến độ Ngân sách Ngày (Stacked Health Bar + Budget Pacing):**
   - *Dữ liệu vào:* Toàn bộ Nhóm quảng cáo (đã gom cấp Ad Set qua `rollupAdGroupsByAdSet`) và ngân sách cấu hình thực tế của từng dự án.
   - *Biểu diễn:* Phần trên là thanh ngang phân loại tỷ lệ số Nhóm QC toàn hệ thống theo 4 trạng thái thực tế: `Đang hoạt động hiệu quả` (có tin nhắn) · `Đang chạy chưa ra tin nhắn` · `Lỗi thanh toán / Phân phối` (`PENDING_BILLING_INFO` / `WITH_ISSUES`) · `Đang tắt`. Phần dưới là thanh tiến độ chi tiêu trung bình ngày (`Tổng chi tiêu kỳ / Số ngày trong kỳ`) so với **Ngân sách ngày hoạt động của từng dự án**.
   - *Công thức mẫu số Ngân sách ngày của dự án (Quyết định kỹ thuật — Builder Call):* Tính bằng `Tổng ngân sách "Hàng ngày" (ABO) của các Nhóm QC đang hoạt động + Tổng ngân sách "CBO Hàng ngày" của các Chiến dịch đang hoạt động (đã khử trùng lặp theo campaignId)`. Trường hợp dự án không có thông tin ngân sách nhóm/chiến dịch (ví dụ nhập từ CSV chỉ có cột chi phí, tổng bằng `0`), nếu tài khoản Ads nối chỉ gắn với 1 dự án đó thì dùng `account.dailyLimit`, còn lại hiển thị nhãn rõ ràng `"Chưa có thông tin ngân sách ngày"` thay vì chia cho một con số giả định gây sai lệch %.

#### B. Bốn Biểu đồ trên Trang Chi tiết Từng Dự án (`/projects/:id` — Chẩn đoán Chuyên sâu 1 Dự án)
Bố cục lưới 2x2 nằm dưới dải 6 thẻ KPI của dự án:

1. **`B1` — Diễn biến Ngày của Dự án: Chi phí vs Tin nhắn / CP-KQ (Combo Bar + Line 2 trục):**
   - *Dữ liệu vào:* `project.dailyMetrics` lọc theo bộ lọc trạng thái hiện tại, gom theo `isoDate`. Có nút pill chuyển đường trục phải giữa `Tin nhắn`, `CP/KQ` và `CPC`.
   - *Xử lý thông minh khi kỳ phân tích chỉ có 1 ngày (hoặc chỉ có 1 mốc ngày duy nhất):* Tự động chuyển sang biểu đồ **So sánh Trực quan Kỳ này vs Kỳ đối chiếu** trên 4 chỉ số cốt lõi (`Chi phí`, `Tin nhắn`, `CP/KQ`, `Tiếp cận`) dựa trên `spend/prevSpend`, `messages/prevMessages`, `reach/prevReach` — đảm bảo nhân sự lọc xem 1 ngày (như case `14/12/2026` của dự án `LÁI XE CÁT TƯỜNG MINH`) vẫn luôn có biểu đồ giá trị thay vì khung trống.
2. **`B2` — Xếp hạng Đóng góp: `% Chi phí` vs `% Tin nhắn` theo từng Nhóm QC / Bài QC (Grouped Horizontal Bar):**
   - *Dữ liệu vào:* Danh sách Nhóm QC (mặc định, qua `rollupAdGroupsByAdSet`) hoặc Bài QC lẻ (có công tắc pill `Theo Nhóm QC | Theo Bài QC` ngay góc thẻ biểu đồ), lấy Top 8 mục chi tiêu cao nhất.
   - *Biểu diễn:* Mỗi Nhóm/Bài QC có 2 thanh ngang đặt sát nhau tính theo `% đóng góp vào tổng dự án`: thanh `#1c1917` là **`% Chi phí bỏ ra`**, thanh `#3ba6f1` là **`% Tin nhắn mang về`** (tooltip hiện cả số tuyệt đối `VNĐ`, số `mess` và `CP/KQ`).
   - *Giá trị nghiệp vụ:* Nhóm nào thanh `% Tin nhắn` dài vượt thanh `% Chi phí` là nhóm gánh team cần tăng ngân sách; ngược lại thanh `% Chi phí` dài nhưng `% Tin nhắn` ngắn ngủn là nhóm đốt tiền cần tối ưu/tắt.
3. **`B3` — Phễu Chuyển đổi Quảng cáo & Cảnh báo Tần suất Lặp (4-Stage Funnel + Frequency Pill):**
   - *Dữ liệu vào:* Tổng `Hiển thị (Impressions)` → `Tiếp cận (Reach)` → `Tương tác (Engagement)` → `Tin nhắn (Messages)` của dự án trong kỳ.
   - *Biểu diễn:* Biểu đồ phễu ngang/dọc 4 tầng hiển thị số tuyệt đối kèm tỷ lệ rơi rụng giữa các bước (`CTR tương tác = Tương tác / Hiển thị`, `Tỷ lệ nhắn tin = Tin nhắn / Tiếp cận`). Góc trên thẻ tính tự động chỉ số **Tần suất trung bình (`Frequency = Hiển thị / Tiếp cận`)**:
     - `≤ 2.2`: Nhãn bình thường (`Phân phối tươi mới`).
     - `2.2 < Freq ≤ 3.2`: Nhãn lưu ý vàng hổ phách (`Tần suất tăng — theo dõi lặp tệp`).
     - `> 3.2`: Nhãn cảnh báo đỏ trầm (`Tần suất cao — nguy cơ bão hòa tệp khách hàng`).
4. **`B4` — Đối chiếu Biến động Kỳ này vs Kỳ so sánh (Period-over-Period Delta Chart):**
   - *Dữ liệu vào:* `% thay đổi` giữa kỳ hiện tại và kỳ so sánh (`prevSpend`, `prevMessages`, `prevImpressions`, `prevReach`, `prevEngagement`, cộng với `CP/KQ` kỳ này vs `prevSpend / prevMessages` và `CPC` ước tính).
   - *Quy tắc đảo chiều màu ngữ nghĩa chi phí (Inverted Cost Polarity):*
     - Với `Tin nhắn`, `Tương tác`, `Tiếp cận`, `GMV`: Tăng (`+%`) là tín hiệu tích cực; Giảm (`-%`) là sụt giảm.
     - Với `CP/KQ` (Chi phí / Tin nhắn): **Giảm (`-%`) là tín hiệu tích cực** (giá tin nhắn rẻ hơn); **Tăng (`+%`) là cảnh báo chi phí đắt lên**.
     - Với `Chi phí (Spend)`: Hiển thị màu trung tính `#78716c` (vì tăng/giảm ngân sách là quyết định chủ động của người chạy).
   - Nếu kỳ so sánh hoàn toàn không có dữ liệu (`prevSpend === 0` và `prevMessages === 0`), hiển thị trạng thái rõ ràng `"Kỳ đối chiếu chưa có dữ liệu phát sinh"` kèm bảng tóm tắt chỉ số trung bình hiện tại.

#### C. Hai Chế độ Giao diện PDF A4 (`Bản cũ` & `Bản mới`) và Khối Biểu đồ In PDF / Batch ZIP (`shared/report-a4/`)
- **Tùy chọn 2 Giao diện PDF A4 (`opts.pdfTheme`: `'classic'` | `'modern'`, chọn trực tiếp trên cả `/reports` và `/batch`):**
  1. **`classic` — Bản cũ (Mẫu Xanh lá truyền thống WIFIM):** Giữ nguyên bố cục và hệ màu xanh lá thương hiệu quen thuộc (`#1a9e52` cho 5 ô tổng quan, tiêu đề `#147a3e`, đầu bảng xanh lá và dòng kẻ sọc `#e8f5ee`), nâng cấp toàn bộ phông chữ sang **`Be Vietnam Pro`** sắc nét; các biểu đồ SVG nhúng trong PDF ở chế độ này tự động dùng bảng màu phối hợp hài hòa (`#1c1917` Soot cho Chi phí + `#1a9e52` Xanh lá cho Tin nhắn/Hiệu quả).
  2. **`modern` — Bản mới (Phong cách Seline Editorial Hiện đại):** Bố cục báo cáo tối giản sang trọng đồng bộ với Web mới trên phông **`Be Vietnam Pro`**: tiêu đề biên tập gọn gàng, 5 thẻ KPI nền trắng viền mảnh `#e8e6e5` nhấn số `tabular-nums`, bảng số liệu tối giản đầu bảng nền đá ấm `#fafaf9` viền `#e8e6e5`, khung nhận xét Admin tinh gọn; các biểu đồ SVG nhúng trong PDF dùng bảng màu chuẩn Seline (`#1c1917` Soot + `#3ba6f1` Cyan Signal).
- **Tùy chọn bật/tắt Khối Biểu đồ trên PDF (Mặc định: Bật `true`):**
  - Trong `/reports` (cột trái cấu hình bản in PDF): Thêm checkbox `Bao gồm khối Biểu đồ phân tích hiệu quả`.
  - Trong `/batch` (thanh tùy chọn in PDF hàng loạt): Thêm checkbox `Kèm Biểu đồ dự án`.
- **Vị trí & Bố cục trên tờ A4:**
  - Đặt thành một khối độc lập `class="pdf-charts-section"` với `break-inside: avoid; page-break-inside: avoid;` để không bao giờ bị cắt đôi hình SVG giữa hai trang giấy và không làm xô lệch bảng số liệu + nhận xét Admin ở Trang 1.
  - Gồm **2 biểu đồ vector SVG cốt lõi nhất cho khách hàng đọc báo cáo**:
    1. **Biểu đồ trái/trên:** Diễn biến Chi phí & Tin nhắn theo ngày trong kỳ báo cáo (nếu kỳ chỉ có 1 ngày hoặc `dailyRows` chỉ có 1 mốc ngày thì tự động hiển thị biểu đồ Phễu chuyển đổi 4 bước `Hiển thị → Tiếp cận → Tương tác → Tin nhắn` của kỳ đó để tờ PDF luôn đẹp, cân đối, không bao giờ trống).
    2. **Biểu đồ phải/dưới:** Tỷ trọng đóng góp `% Chi phí` vs `% Tin nhắn` của các Nhóm quảng cáo / Quảng cáo lẻ đã được tích chọn đưa vào PDF (khớp 100% với `selectedGroups` trên bảng Trang 1).
- **Cơ chế xuất đồng bộ:** `buildReportA4SheetHtml(reportData, opts)` nhận `{ pdfTheme, showCharts, ... }` và gọi `renderChartSvg(option, { width, height, palette: pdfTheme })` từ `frontend/shared/charts/index.js` để nhúng trực tiếp thẻ `<svg viewBox="..." ...>` vào HTML. Phía `backend/services/pdf_zip.py` ghép đầy đủ `tokens.css` (đã ánh xạ đường dẫn `file:///` tới `frontend/assets/fonts/BeVietnamPro-*.woff2`) + `report-a4.css` vào tài liệu HTML độc lập trước khi gọi Chrome/Edge Headless in ra PDF trong file ZIP.

---

### 5.5. Bảo toàn Dữ liệu, Tương thích Ngược & Kiểm thử

1. **Tương thích 100% với `ads_monitor.db` hiện có:**
   - Giữ nguyên cấu trúc 10 bảng SQLite hiện tại. Tùy chọn `showCharts` của từng đợt báo cáo hàng loạt hoặc bản in lưu tự nhiên trong JSON cấu hình sẵn có (`items_json` hoặc trạng thái UI) mà không cần phá schema.
   - Bổ sung duy nhất 1 cơ chế đồng bộ thuộc tính động trên facade `database.py` ở thư mục gốc để khi `tests/test_adset_reporting.py` gán `database.DB_PATH = ...` thì `backend/repositories/db.py` đọc đúng đường dẫn đó.
2. **Cập nhật `seed_test_data.py`:**
   - Giữ nguyên các kịch bản 3 tầng hiện có và bổ sung số liệu nhiều ngày / kỳ so sánh cho các dự án mẫu để khi mở `/dashboard`, `/projects/:id`, `/reports`, `/batch` đều kiểm chứng trực quan được toàn bộ 8 biểu đồ Web và 2 biểu đồ PDF A4.
3. **Kiểm thử Tự động & Dọn sạch Monolith cũ:**
   - *(Quyết định kỹ thuật — Builder Call)* Xóa bỏ hoàn toàn 2 file nguyên khối cũ `app.js` và `styles.css` ở thư mục gốc sau khi tách xong sang `frontend/`; đồng thời nâng cấp `tests/test_frontend_adsets.mjs` từ cơ chế `node:vm` cũ sang `import` trực tiếp các ES Modules mới (`frontend/shared/adgroups.js`, `frontend/shared/report-a4/index.js`, `frontend/modules/project-detail/...`) và bảo toàn đủ 5 kịch bản kiểm thử nghiệp vụ 3 tầng.
   - Toàn bộ 7 bài test Python hiện có trong `tests/test_adset_reporting.py` + các bài test mới cho SPA route fallback & ghép CSS in PDF phải pass.
   - Bộ test mới `tests/test_charts_and_router.mjs` kiểm tra bộ định tuyến URL, logic gom dữ liệu biểu đồ `A1`–`A4` / `B1`–`B4` (kể cả case lọc 1 ngày, case `0đ`, case đảo chiều màu `CP/KQ`) và đầu ra `<svg>` trong `buildReportA4SheetHtml` phải pass 100%.

---

## 6. Phần Giao quyền Quyết định cho Người Triển khai (Left to the Builder)

Các chi tiết thực thi nhỏ dưới đây được giao cho kỹ sư triển khai tự quyết định hợp lý mà không cần hỏi lại:
- Kích thước pixel chi tiết (`height`, `grid` padding, độ dày cột `barMaxWidth`) của từng thẻ ECharts miễn sao vừa khít khung `1200px` trên màn hình laptop phổ thông (`1366x768` và `1920x1080`) và vừa khít khổ giấy `A4 portrait` có lề `12mm`.
- Cách vẽ đường path chi tiết của từng icon trong `frontend/shared/icons.js` miễn tuân thủ đúng phong cách monochrome outline `1.5px` đồng bộ.
- Ngưỡng debounce cụ thể (ví dụ `250ms`–`400ms`) khi gõ ô tìm kiếm hoặc nhập nhận xét Admin lưu xuống `/api/save`.
- Phiên bản patch cụ thể của bản build `echarts.esm.min.js` (trong nhánh ổn định ECharts `5.5.x` hoặc `5.6.x`) được tải về đặt tại `frontend/vendor/echarts.esm.min.js`.

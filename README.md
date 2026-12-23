# Seline Ads Monitor & Report Studio (WIFIM)

Công cụ giám sát hiệu quả quảng cáo **Meta / Facebook Ads** đa tài khoản & đa dự án (**100% Read-Only** — không can thiệp vào Ads Manager), lưu trữ cục bộ bằng **SQLite 3**, tích hợp hệ thống biểu đồ **ECharts SVG** offline, xuất báo cáo A4 với **2 giao diện PDF (`modern` & `classic`)** và **Báo cáo Hàng loạt đa dự án xuất file ZIP**.

---

## 1. Khởi chạy nhanh (Zero-Setup)

Ứng dụng chạy hoàn toàn offline bằng **Python 3.9+ tiêu chuẩn** (không cần `pip install`, không cần `npm install` hay kết nối CDN/Google Fonts):

```powershell
# Windows
python server.py
```

```bash
# macOS / Linux
python3 server.py
```

Mở trình duyệt tại **http://localhost:8765**.  
*(Khuyến nghị máy có sẵn Google Chrome hoặc Microsoft Edge để tính năng Báo cáo Hàng loạt tự động kết xuất từng dự án ra `.pdf` chuẩn A4 bên trong file `.zip`.)*

---

## 2. Kiến trúc 6-Route-Module & Offline Engine

```text
Tool-Check-Ads-WIFIM/
├── server.py & database.py        # Entrypoint tương thích ngược
├── backend/
│   ├── app.py                     # HTTP server + Clean-URL SPA fallback + security blocklist
│   ├── routes/api.py              # REST API (/api/data, /api/query-window, /api/sync-live, /api/export-batch-zip)
│   ├── repositories/db.py         # SQLite 3 (3-tier Campaign > Ad Set > Ad + window query)
│   └── services/
│       ├── meta_ads.py            # Meta Graph API v21.0 read-only sync & token probe
│       └── pdf_zip.py             # Đóng gói CSS/font Be Vietnam Pro offline & render PDF/ZIP
├── index.html                     # Shell tối giản (Top Nav, Contextual Filter Bar, #app-outlet, Shared Modals)
└── frontend/
    ├── main.js                    # Bootstrapping + History API Router
    ├── core/                      # api.js, store.js, router.js, format.js, modals.js
    ├── vendor/echarts.esm.min.js  # ECharts 5 ESM cục bộ (SVG renderer)
    ├── assets/fonts/              # Bộ font Be Vietnam Pro (.woff2) cục bộ
    ├── styles/                    # tokens.css, base.css, shell.css
    ├── shared/
    │   ├── icons.js               # Bộ icon SVG monochrome 1.5px (zero emoji)
    │   ├── adgroups.js            # Rollup 3 tầng, Tree Picker, phân loại cảnh báo vận hành
    │   ├── charts/                # seline-theme.js, dashboard-charts.js (A1-A4), project-charts.js (B1-B4)
    │   └── report-a4/             # Template A4 + dual CSS theme (modern / classic)
    └── modules/                   # 6 Route Modules độc lập { id, cssUrl, mount, unmount }
        ├── dashboard/             # /dashboard — Tổng quan hệ thống, 6 KPI, biểu đồ A1–A4
        ├── project-detail/        # /projects/:id — Chi tiết 1 dự án, biểu đồ B1–B4, bảng 3 tầng
        ├── accounts/              # /accounts — Kho Tài khoản Ads, Cookie/EAAG & liên kết dự án
        ├── report-studio/         # /reports — Soạn thảo & duyệt xuất PDF A4 (Modern / Classic)
        ├── batch-reports/         # /batch — Quy trình 4 bước (Nháp -> Chờ duyệt -> Duyệt OK -> ZIP)
        └── history/               # /history — Lưu trữ PDF đã xuất, khôi phục Snapshot & Sync Logs
```

---

## 3. Tính năng nổi bật

- **Offline-first Typography & Charts**: Toàn bộ giao diện và PDF A4 dùng font **Be Vietnam Pro** cục bộ kết hợp **ECharts SVG** (`renderChartSvg`), hiển thị sắc nét và không phụ thuộc Internet/CDN.
- **2 Giao diện PDF A4 (`modern` & `classic`)**:
  - `modern`: Phong cách Seline Editorial tối giản với sắc nhấn Cyan (`#3ba6f1`) và Ink (`#1c1917`).
  - `classic`: Phong cách Master Panda truyền thống với sắc xanh lá (`#1a9e52`) đặc trưng.
  - Hỗ trợ bật/tắt 2 biểu đồ SVG nội tuyến ngay trên Trang 1 của bản in A4, chọn cấp độ bảng **Nhóm QC (Ad Set)** hoặc **Bài QC (Ad)**.
- **Dữ liệu mẫu thử nghiệm (không ảnh hưởng DB thật)**:
  ```bash
  python seed_test_data.py --dry-run   # Kiểm tra dữ liệu mẫu an toàn
  python seed_test_data.py             # Nạp dữ liệu mẫu vào ads_monitor.db
  ```

---

## 4. Bảo mật & Di chuyển dữ liệu

- File **`ads_monitor.db`** (chứa Cookie, Access Token và số liệu thực tế) đã nằm trong `.gitignore` và **không bao giờ bị đẩy lên Git**.
- Để mang toàn bộ tài khoản, dự án và lịch sử sang máy khác: tắt `server.py`, copy file `ads_monitor.db` sang thư mục dự án ở máy mới rồi chạy `python server.py`.
- Cập nhật code mới qua `git pull origin main` sẽ giữ nguyên toàn bộ dữ liệu trong `ads_monitor.db`.

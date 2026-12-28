# Delivery Hub (`delivery-hub-app`)

Ứng dụng Next.js chạy local để theo dõi dự án, release, tiến độ, phản hồi khách hàng (Smartsheet) và thành viên dựa trên dữ liệu JIRA.

## Hướng dẫn cài đặt cho người dùng mới

### 1. Yêu cầu
- Windows
- Node.js `>= 20.9.0` (khuyến nghị **Node.js 22+**)
- npm

### 2. Cài đặt thư viện
```powershell
git clone https://github.com/lxnhatbk-strongtie/delivery-hub-app.git
cd delivery-hub-app
npm ci --legacy-peer-deps
```

### 3. Tạo và cập nhật file `.env.local` (Cấu hình mặc định)

Ứng dụng **không hardcode dữ liệu mặc định trong mã nguồn** và file `.env.local` được bỏ qua trong `.gitignore` (không có sẵn khi mới clone về).

Để ứng dụng chạy được ngay với cấu hình mặc định, hãy tạo file `.env.local` ngay tại thư mục gốc `delivery-hub-app/` và điền thông tin của bạn:

```env
# Cấu hình JIRA (bắt buộc để chạy mặc định)
JIRA_BASE_URL=https://your-domain.atlassian.net
JIRA_EMAIL=your-email@company.com
JIRA_API_TOKEN=your-jira-api-token

# Danh sách key dự án ghim sẵn (tùy chọn, cách nhau bằng dấu phẩy)
PINNED_PROJECTS=PROJ1,PROJ2

# Cấu hình Smartsheet cho trang Phản hồi (tùy chọn)
SMARTSHEET_TOKEN=your-smartsheet-api-token
SMARTSHEET_SHEETS=1009318691661700:App A;6844029628376964:App B

# Danh sách thành viên team (tùy chọn: email | chức danh | vị trí, cách nhau bằng dấu ;)
TEAM_MEMBERS=member1@company.com | Senior Engineer | HCMC;member2@company.com
```

> **Lưu ý:**
> - Khi khởi động, ứng dụng sẽ tự động đọc toàn bộ cấu hình từ `.env.local` và nạp vào trang **Cài đặt** (`/settings`).
> - Nếu bạn chỉnh sửa và bấm **Lưu** trên trang **Cài đặt**, token sẽ được mã hóa AES-256-GCM vào `.local-settings.json` (khóa giải mã được tách riêng lưu ở thư mục dữ liệu người dùng, không lưu chung trong `.local-settings.json`) và được ưu tiên hơn `.env.local`.
> - Nếu cập nhật lại `.env.local`, hãy khởi động lại server (`npm run dev`) để áp dụng.
> - **Không commit** `.env.local` hoặc `.local-settings.json` lên Git.

### 4. Khởi chạy ứng dụng
- **Cách 1 (nhanh nhất trên Windows):** Nhấp đúp vào `Start-Delivery-Hub.bat`.
- **Cách 2 (Terminal / VS Code):**
  ```powershell
  npm run dev
  ```
  Sau đó mở trình duyệt tại `http://localhost:3000`.

### 5. Kiểm tra chất lượng & bảo mật
```powershell
npm run test:local
npm run test:security
npx tsc --noEmit
```

Xem thêm hướng dẫn chi tiết về tính năng, bảo mật API và xử lý lỗi trong [README_LOCAL.md](./README_LOCAL.md).

### 6. Triển khai lên Google Cloud Run (Miễn phí)
Để chạy ứng dụng trên Google Cloud Run với **Google Sign-In** (khóa theo `ALLOWED_EMAILS`) và **GCP Secret Manager** (API token chỉ đọc), xem hướng dẫn từng bước trong [DEPLOY_CLOUD_RUN.md](./DEPLOY_CLOUD_RUN.md).
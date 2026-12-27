# Delivery Hub - Local JIRA Reporting Dashboard

Delivery Hub là ứng dụng Next.js dùng để theo dõi dự án, release, tiến độ, phản hồi và thành viên dựa trên dữ liệu JIRA và Smartsheet.

Chế độ local chạy hoàn toàn trên máy cá nhân, không cần cơ sở dữ liệu hoặc Abacus.

## Yêu cầu

- Windows
- Node.js 22 trở lên
- npm (repository đi kèm `package-lock.json`)
- Internet và quyền truy cập JIRA
- JIRA API token

## Khởi chạy nhanh

### Cài đặt lần đầu

Mở terminal tại thư mục `delivery-hub-app` và chạy:

```powershell
npm ci --legacy-peer-deps
```

Sau khi cập nhật mã nguồn hoặc `package-lock.json`, chạy lại lệnh trên.

### Tạo file `.env.local` để chạy mặc định (Khuyến nghị cho người dùng mới)

Ứng dụng **không hardcode dữ liệu mặc định trong mã nguồn** và `.env.local` không được đẩy lên Git (`.gitignore`). Trước khi chạy lần đầu, hãy tạo file `.env.local` tại thư mục gốc dự án và điền các giá trị của bạn (tối thiểu `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`) theo mẫu ở mục **Cấu hình JIRA và `.env.local`** bên dưới.

### Cách 1: Windows launcher

Nhấp đúp:

```text
Start-Delivery-Hub.bat
```

Launcher sẽ khởi động server tại `http://127.0.0.1:3000` và mở trình duyệt.

### Cách 2: VS Code hoặc terminal

Mở thư mục `delivery-hub-app`, sau đó chạy:

```powershell
npm run dev
```

Mở [http://localhost:3000](http://localhost:3000).

## Cấu hình JIRA và `.env.local`

Ứng dụng không còn hardcode dữ liệu mặc định trong mã nguồn. Người dùng mới cần tạo hoặc cập nhật file `.env.local` (nằm trong `.gitignore`) để ứng dụng tự động đọc và nạp sẵn vào trang **Cài đặt** khi khởi động:

```env
JIRA_BASE_URL=https://your-domain.atlassian.net
JIRA_EMAIL=your-email@company.com
JIRA_API_TOKEN=your-jira-api-token
PINNED_PROJECTS=PROJ1,PROJ2
SMARTSHEET_TOKEN=your-smartsheet-api-token
SMARTSHEET_SHEETS=1009318691661700:App A;6844029628376964:App B
TEAM_MEMBERS=member1@company.com | Senior Engineer | HCMC;member2@company.com
```

- `SMARTSHEET_SHEETS` hỗ trợ cả dạng đơn giản `sheetId:Tên;sheetId:Tên` lẫn dạng JSON array (`[{"sheetId":"...","name":"...","url":"...","writeStatus":{...}}]`).
- Bạn vẫn có thể sửa trực tiếp trên trang **Cài đặt** rồi bấm **Lưu** và **Kiểm tra kết nối**. Khi đã lưu trên giao diện, giá trị trong `.local-settings.json` sẽ được ưu tiên hơn giá trị mặc định trong `.env.local`.
- Mỗi khi chỉnh sửa `.env.local`, hãy khởi động lại ứng dụng (`npm run dev`) để nạp lại biến môi trường.

Token Jira không nằm trong mã nguồn hoặc `localStorage`. Trong chế độ local, token được mã hóa AES-256-GCM và lưu tại `.local-settings.json`, còn khóa giải mã (`master.key`) được tách riêng trong thư mục dữ liệu cá nhân của hệ điều hành (`%LOCALAPPDATA%\delivery-hub\master.key` trên Windows). Không chia sẻ file cấu hình, chỉ dùng trên máy cá nhân được bảo vệ và không đưa lên Git. Mỗi thành viên tự cấu hình token và tài khoản của mình.

Nếu không muốn lưu cấu hình ra đĩa, khởi động bằng:

```powershell
$env:JIRA_LOCAL_NO_DISK="1"
npm run dev
```

Khi chạy cờ này, cấu hình sẽ chỉ tồn tại trong bộ nhớ của phiên ứng dụng hiện tại.

## Tính năng chính

- **Tổng quan (`/`)**: tự động hiển thị dải **@Mentions chưa đọc** ở đầu trang khi có thông báo mới (tự ẩn khi đã đọc hết), *Upcoming Releases*, và thẻ dự án tinh gọn kèm cảnh báo quá hạn
- **Hộp thư `@Mentions` (`/my-work`)**: truy cập nhanh từ Dashboard, Chuông thông báo hoặc `Ctrl+K` — giao diện 2 cột (danh sách issue có mention bên trái, toàn bộ chuỗi bình luận ADF + phản hồi nhanh + thả cảm xúc bên phải), lọc *Tất cả / Chưa đọc / Issue đang mở*, đồng bộ tức thì với chuông trên header
- **Báo cáo (`/report`)**: tự động thu gọn mục *UAT* / *Vướng mắc* khi bằng 0 và có nút **Copy tóm tắt (Markdown)** 1-click để gửi Teams/Email
- **Phản hồi (`/feedback`)**: bảng 6 cột vừa màn hình laptop và nút **Đồng bộ tất cả** cho các dòng lệch trạng thái JIRA ↔ Smartsheet
- **Đội ngũ (`/team`)**: mặc định chế độ **Workload Matrix** có thể bấm mở rộng từng thành viên để xem việc đang làm & mở nhanh drawer
- **Command Palette (`Ctrl+K` / `Cmd+K`)**: tìm nhanh từ mọi trang để mở thẳng `IssueDetailDrawer` bằng mã ticket (vd `ET-123`), nhảy sang dự án, bộ lọc báo cáo đã lưu, hoặc tạo JIRA issue mới
- Dashboard sắp xếp project trong các tab Đã ghim, Của tôi và Tất cả theo tỷ lệ Done giảm dần của Fix Version đang chọn. Những project không tải được số liệu nằm cuối danh sách; Upcoming releases không thay đổi thứ tự.
- Báo cáo tiến độ theo trạng thái và fix version, gồm biểu đồ **Total Issues Created vs. Completed (cumulative)** đặt cạnh biểu đồ tròn **Phân bổ theo trạng thái** (`StatusPieChart`, bấm vào từng trạng thái để lọc bảng bên dưới)
- Release Report giữ project và Fix Version đã chọn trong phiên của tab trình duyệt khi chuyển trang; đường dẫn có project/version cụ thể được ưu tiên.
- Trong báo cáo theo release, sau khi Jira xác nhận đổi trạng thái, issue chuyển sang nhóm mới sau 3 giây và số lượng các nhóm liên quan sáng lên.
- Bảng issue (`components/issue-table/`) có thể lọc (từ khóa, Assignee, Priority, Parent, Type), sắp xếp, sửa trực tiếp Summary, Status, Assignee, Priority, Parent và thêm comment hoặc thay đổi hàng loạt (**Bulk change**):
  - **Assignee**: chỉ lấy thành viên được add vào Project Roles (và Project Lead) của dự án, có ô tìm kiếm theo tên/email, hiển thị `Tên (email)` trong dropdown và chỉ hiển thị `Tên` ở ngoài bảng.
  - **Parent**: hiển thị 1 dòng dạng `[KEY] Summary...`, có ô tìm kiếm xuyên dự án qua `/api/jira/parents`.
- Phản hồi từ Smartsheet
- Theo dõi thành viên trong team
- Nút **Làm mới** vẫn xuất hiện khi cuộn xuống ở trang Báo cáo, Dự án, Đội ngũ và Phản hồi. Làm mới Jira xóa cache của tài khoản trước khi tải lại; Jira có thể cần thêm thời gian để lập chỉ mục thay đổi.
- Chuông thông báo Jira:
  - comment có mention trực tiếp đến tài khoản Jira đang đăng nhập, **gộp theo từng issue** (1 issue = 1 thông báo lấy comment mới nhất, hiển thị thêm số lượt mention khi issue có > 1 mention)
  - bấm notification để mở issue tương ứng và đánh dấu đã đọc toàn bộ mention của issue đó; hoặc dùng **Đánh dấu tất cả đã đọc**
  - có nút lọc **Chỉ chưa đọc** (mặc định tắt) trong popup thông báo
  - tự động hiển thị badge số đỏ trên **favicon tab trình duyệt** và **PWA App Badge** (`navigator.setAppBadge`) khi có thông báo chưa đọc
  - ứng dụng kiểm tra thay đổi mỗi 60 giây khi trang đang mở
  - số trên chuông đếm số **issue chưa đọc**; trạng thái đã đọc lưu trong `localStorage` của trình duyệt
  - phạm vi tìm kiếm hiện tại: tối đa 50 issue cập nhật trong 30 ngày qua và 100 comment mới nhất của mỗi issue

Notification chỉ tìm comment được mention trong Jira; không phụ thuộc vào webhook hoặc dịch vụ ngoài.

## Cấu trúc thư mục quan trọng

```text
app/
  page.tsx                         Trang tổng quan
  my-work/                         Hộp thư @Mentions 2 cột (xem chuỗi bình luận & trả lời nhanh)
  project/[projectKey]/            Chi tiết dự án
  report/                          Báo cáo release (cumulative-chart, status-pie-chart, report-view)
  feedback/                        Phản hồi Smartsheet
  team/                            Danh sách và thống kê team
  settings/                        Cấu hình Jira/Smartsheet
  api/jira/                        API đọc và ghi Jira

components/
  app-frame.tsx                    Layout, header và điều hướng
  command-palette.tsx              Tìm kiếm nhanh & mở ticket bằng phím tắt Ctrl+K
  mention-notifications.tsx        Chuông mention trong Jira (gộp theo issue, lọc chưa đọc, badge icon)
  issue-table/                     Bảng issue (index, editable-row, bulk-bar, parent-select, assignee-select, assignment-notifications, shared)
  layouts/                         Các layout dùng chung
  ui/                              Các UI primitives đang dùng (button, card, checkbox, input, label, popover, skeleton, sonner)

lib/
  jira.ts                          Cấu hình HTTP (chặn SSRF/redirect), map issue, listProjectAssignees
  request-guard.ts                 Kiểm tra Host (chống DNS rebinding), Origin/Sec-Fetch-Site và Content-Type (chống CSRF)
  mention-notifications.ts         Gộp mention theo issue và tạo SVG favicon badge
  settings-store.ts                Lưu cài đặt local mã hóa (tách riêng master.key)
  smartsheet.ts                    Helper Smartsheet (cache tách theo owner, giữ nguyên 64-bit sheet ID)
  report-query.ts                  Truy vấn dữ liệu báo cáo

proxy.ts                           Next.js 16 Proxy bảo vệ `/api/*` trước CSRF & DNS rebinding

scripts/
  start-local.cjs                  Khởi động Next.js tại 127.0.0.1:3000
  test-local-store.ts              Kiểm tra lưu trữ local và logic gộp thông báo mention
  test-security.ts                 Kiểm tra bảo mật: chống lộ token, CSRF/DNS rebinding, SSRF, JQL/path traversal, XSS
  test-report-status-update.ts     Kiểm tra cập nhật trạng thái issue trong báo cáo

public/
  favicon.svg
  icon-192.png
  icon-512.png
```

## Kiểm tra và lint

Kiểm tra lưu trữ local, bảo mật (chống lộ API token, vượt quyền, CSRF/SSRF/XSS) và logic báo cáo:

```powershell
npm run test:local
npm run test:security
npx tsx scripts/test-report-status-update.ts
```

Chạy lint:

```powershell
npm run lint
```

Kiểm tra TypeScript mà không tạo build output:

```powershell
npx tsc --noEmit
```

## API Jira quan trọng

Các route ở `app/api/jira/` đều dùng cấu hình từ trang Cài đặt.

- `/api/jira/me`: tài khoản, tên hiển thị và email hiện tại
- `/api/jira/mentions`: comment trong Jira mention đến tài khoản hiện tại
- `/api/jira/my-assignments`: issue mới được giao cho tài khoản hiện tại
- `/api/jira/projects`: danh sách project
- `/api/jira/report`: dữ liệu báo cáo
- `/api/jira/parents`: tìm kiếm ticket Parent (Epic/ticket chuẩn) xuyên dự án
- `/api/jira/issue/[key]` & `/api/jira/issue/bulk-options`: lấy tùy chọn transitions, thành viên dự án (`listProjectAssignees`), priorities, parents và cập nhật issue
- `/api/jira/team`: dữ liệu team

Trong phát triển, không hard-code Jira API token vào mã nguồn và không commit `.env.local` hay `.local-settings.json` lên Git.

## Bảo mật và chạy local

- Server chỉ lắng nghe `127.0.0.1:3000`.
- `proxy.ts` chặn mọi request có `Host` ngoài loopback (chống DNS rebinding), chặn request cross-origin (`Origin`/`Sec-Fetch-Site`), yêu cầu `Content-Type: application/json` cho `POST`/`PUT`/`PATCH` trên `/api/*` (chống CSRF), và gắn `Cache-Control: no-store`.
- `next.config.js` bổ sung security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `CSP frame-ancestors 'none'`).
- `jiraFetch` & `smartsheetFetch` chỉ gọi tới đúng domain HTTPS được phép với `redirect: 'error'` để ngăn rò rỉ `Authorization` header qua redirect hoặc URL giả mạo; `POST /api/settings/test` không bao giờ gửi token đã lưu sang JIRA host khác.
- Token được mã hóa AES-256-GCM trong `.local-settings.json`, khóa giải mã `master.key` lưu tách riêng tại `%LOCALAPPDATA%\delivery-hub\master.key`.
- Đừng commit `.local-settings.json`, `.env`, `.env.*`, `node_modules/` hoặc `.next/`.
- Không gửi token hoặc nội dung Jira nhạy cảm vào log, issue hoặc chat.

## Xử lý lỗi thường gặp

### `127.0.0.1:3000` đã được sử dụng

Tắt tiến trình Next.js hiện tại hoặc dùng launcher để mở app đang chạy. Nếu cần đổi port, cập nhật cả `scripts/start-local.cjs` và `Start-Delivery-Hub.bat`.

### Không kết nối được Jira

- Kiểm tra email và API token tại trang Cài đặt.
- Kiểm tra Jira base URL không có dấu `/` thừa.
- Kiểm tra tài khoản có quyền xem project/issue.
- Kiểm tra máy có truy cập Internet và không bị policy công ty chặn.

### Không thấy thông báo mention

- Đảm bảo comment thực sự dùng Jira mention đến tài khoản của bạn.
- Giữ trang mở; app kiểm tra mỗi 60 giây.
- Reload trang sau khi thay đổi cấu hình Jira.
- Bấm chuông để đánh dấu các mention hiện tại là đã xem.

### Sharp hoặc thư viện native bị chặn

Nếu cài đặt hoặc build gặp lỗi native module trên Windows, kiểm tra Node.js đang dùng kiến trúc x64 và thư mục dự án không bị policy chặn. Không disable bảo mật hoặc commit thư viện native vào Git.

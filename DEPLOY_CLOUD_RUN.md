# Triển khai Delivery Hub lên Google Cloud Run (Miễn phí + Bảo mật cao)

Hướng dẫn này giúp bạn chạy **Delivery Hub** trên **Google Cloud Run** với chi phí **\$0/tháng** (trong hạn mức Always Free Tier của GCP), bảo vệ bằng:
- **Google Sign-In (OAuth 2.0)** khóa chặt theo danh sách email (`ALLOWED_EMAILS`) + cookie phiên `HttpOnly; Secure; SameSite=Lax` ký HMAC-SHA256.
- **GCP Secret Manager (Chỉ đọc)**: `JIRA_API_TOKEN`, `SMARTSHEET_TOKEN`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET` được mã hóa bởi GCP KMS và gắn thẳng vào RAM của container — **không lưu DB, không ghi đĩa, không thể xem/sửa từ trình duyệt**.
- **Chế độ Local (`npm run dev`) giữ nguyên 100%**: không yêu cầu đăng nhập Google khi chạy trên máy cá nhân.

---

## Kiến trúc bảo mật

1. Người dùng truy cập URL Cloud Run (`https://delivery-hub-xxxx.a.run.app`).
2. `proxy.ts` chặn toàn bộ request chưa có cookie `dh_session` hợp lệ (trừ `/login`, `/api/health`, `/api/auth/google/*`, `/api/auth/logout`).
3. Người dùng bấm **Tiếp tục với Google** → đăng nhập Gmail → server kiểm tra `email_verified === true` và email nằm trong `ALLOWED_EMAILS`.
4. Nếu hợp lệ, server cấp cookie `dh_session` (7 ngày, `HttpOnly`, `Secure`, `SameSite=Lax`).
5. Mọi lệnh gọi JIRA / Smartsheet dùng token đọc từ **GCP Secret Manager** trên server; API token không bao giờ gửi xuống trình duyệt.

---

## Bước 1: Chuẩn bị Google Cloud Project & Billing Alert (\$1)

1. Tạo một project mới trên [Google Cloud Console](https://console.cloud.google.com/) (ví dụ: `delivery-hub-prod`).
2. Bật Billing cho project (Cloud Run yêu cầu có thẻ để xác minh, nhưng vẫn **miễn phí \$0/tháng** trong Always Free Tier: 2 triệu request/tháng, 180.000 vCPU-giây, 360.000 GiB-giây, 6 secret version miễn phí trên Secret Manager).
3. **Khuyến nghị:** Vào **Billing → Budgets & alerts** và tạo cảnh báo ở mức **\$1/tháng** để yên tâm kiểm soát chi phí.
4. Cài [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) và đăng nhập:

```powershell
gcloud auth login
gcloud config set project YOUR_PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
```

---

## Bước 2: Tạo Google OAuth Client ID (cho Google Sign-In)

1. Vào **APIs & Services → OAuth consent screen**:
   - Chọn **External** → **Create**.
   - Điền **App name**: `Delivery Hub`, **User support email** và **Developer contact**: Gmail của bạn.
   - Bấm **Save and Continue** qua các bước Scopes (mặc định `openid`, `email`, `profile` là đủ).
   - Ở mục **Test users**: thêm Gmail của bạn (và đồng nghiệp nếu có). Giữ app ở trạng thái **Testing** là an toàn nhất (chỉ Test users mới đăng nhập được, không cần Google verify).
2. Vào **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - Name: `Delivery Hub Cloud Run`
   - **Authorized redirect URIs**: tạm để trống hoặc điền sau khi có URL Cloud Run (ở Bước 5):
     `https://<SERVICE-URL>/api/auth/google/callback`
3. Lưu lại **Client ID** và **Client Secret**.

---

## Bước 3: Lưu 4 bí mật vào GCP Secret Manager

Chạy từng lệnh sau trong PowerShell (thay giá trị thật của bạn; lưu ý **không** để thừa dấu xuống dòng):

```powershell
# 1. Tạo AUTH_SECRET ngẫu nhiên 64 ký tự hex (dùng để ký cookie phiên)
$authSecret = -join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
$authSecret | gcloud secrets create AUTH_SECRET --data-file=-

# 2. Google OAuth Client Secret (từ Bước 2)
"YOUR_GOOGLE_CLIENT_SECRET" | gcloud secrets create GOOGLE_CLIENT_SECRET --data-file=-

# 3. JIRA API Token (tạo tại https://id.atlassian.com/manage-profile/security/api-tokens)
"YOUR_JIRA_API_TOKEN" | gcloud secrets create JIRA_API_TOKEN --data-file=-

# 4. Smartsheet API Token (tùy chọn — bỏ qua nếu không dùng trang Phản hồi)
"YOUR_SMARTSHEET_TOKEN" | gcloud secrets create SMARTSHEET_TOKEN --data-file=-
```

> **Mẹo PowerShell:** Nếu muốn tránh ký tự newline `\r\n` ở cuối secret (dù app đã `.trim()`), bạn có thể dùng `[IO.File]::WriteAllText(...)` hoặc `node -e "process.stdout.write('...')" | gcloud secrets create ... --data-file=-`.

Cấp quyền đọc Secret cho Service Account mặc định của Cloud Run:

```powershell
$projectNumber = gcloud projects describe YOUR_PROJECT_ID --format="value(projectNumber)"
$sa = "$projectNumber-compute@developer.gserviceaccount.com"

foreach ($s in @("AUTH_SECRET", "GOOGLE_CLIENT_SECRET", "JIRA_API_TOKEN", "SMARTSHEET_TOKEN")) {
  gcloud secrets add-iam-policy-binding $s `
    --member="serviceAccount:$sa" `
    --role="roles/secretmanager.secretAccessor"
}
```

---

## Bước 4: Deploy lên Cloud Run (từ mã nguồn)

Chạy từ thư mục `delivery-hub-app/`:

```powershell
gcloud run deploy delivery-hub `
  --source . `
  --region asia-southeast1 `
  --allow-unauthenticated `
  --min-instances 0 `
  --max-instances 2 `
  --memory 512Mi `
  --cpu 1 `
  --set-env-vars "JIRA_LOCAL_MODE=false,GOOGLE_CLIENT_ID=YOUR_GOOGLE_CLIENT_ID,ALLOWED_EMAILS=your-email@gmail.com,JIRA_BASE_URL=https://strongtie.atlassian.net,JIRA_EMAIL=your-work-email@strongtie.com,PINNED_PROJECTS=ET" `
  --set-secrets "AUTH_SECRET=AUTH_SECRET:latest,GOOGLE_CLIENT_SECRET=GOOGLE_CLIENT_SECRET:latest,JIRA_API_TOKEN=JIRA_API_TOKEN:latest,SMARTSHEET_TOKEN=SMARTSHEET_TOKEN:latest"
```

> **Giải thích cờ `--allow-unauthenticated`:** Cờ này chỉ cho phép trình duyệt mở tới màn hình `/login` của app. Mọi trang và API của Delivery Hub đều bị khóa cứng bởi `proxy.ts` yêu cầu đăng nhập Google + nằm trong `ALLOWED_EMAILS`.
>
> **Cấu hình thêm (tùy chọn):** Bạn có thể thêm `SMARTSHEET_SHEETS` và `TEAM_MEMBERS` vào `--set-env-vars` (dùng `--env-vars-file` dạng YAML nếu giá trị chứa dấu phẩy `,` hoặc `;`).

---

## Bước 5: Cập nhật Redirect URI & `APP_ORIGIN`

Sau khi deploy xong, `gcloud` sẽ in ra **Service URL**, ví dụ:
`https://delivery-hub-xxxxxxxxxx-as.a.run.app`

1. Quay lại **Google Cloud Console → APIs & Services → Credentials → OAuth client ID** (Bước 2) và thêm **Authorized redirect URI**:
   ```text
   https://delivery-hub-xxxxxxxxxx-as.a.run.app/api/auth/google/callback
   ```
2. (Khuyến nghị) Cập nhật `APP_ORIGIN` và `ALLOWED_HOSTS` cho Cloud Run service:
   ```powershell
   gcloud run services update delivery-hub `
     --region asia-southeast1 `
     --update-env-vars "APP_ORIGIN=https://delivery-hub-xxxxxxxxxx-as.a.run.app,ALLOWED_HOSTS=delivery-hub-xxxxxxxxxx-as.a.run.app"
   ```
3. Mở URL trên trình duyệt → đăng nhập bằng Gmail trong `ALLOWED_EMAILS` → vào **Cài đặt** (`/settings`) bấm **Kiểm tra kết nối** để xác nhận!

---

## Xoay vòng (Rotate) API Token

Khi cần đổi JIRA hoặc Smartsheet API token:

```powershell
# Thêm version mới vào Secret Manager (không cần build lại app)
"NEW_JIRA_API_TOKEN" | gcloud secrets versions add JIRA_API_TOKEN --data-file=-

# Khởi động lại revision mới để nhận secret version :latest
gcloud run services update delivery-hub --region asia-southeast1
```

---

## Lưu ý về giới hạn Free Tier & dữ liệu

- **Scale-to-zero (`--min-instances 0`):** Khi không có người dùng, container tự tắt sau vài phút nên không tốn tiền CPU/RAM. Lần mở đầu tiên sau khi tắt sẽ mất ~2–4 giây cold start.
- **Cài đặt trên Cloud Run:** Các thay đổi phụ trong `/settings` (như ghim dự án, danh sách team) được giữ trong bộ nhớ của instance hiện tại; để lưu lâu dài qua mỗi lần khởi động lại, hãy khai báo qua biến môi trường (`PINNED_PROJECTS`, `SMARTSHEET_SHEETS`, `TEAM_MEMBERS`). API token luôn chỉ đọc từ Secret Manager.

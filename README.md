# MB Lucky Draw

Ứng dụng quay số nhân viên cho sự kiện, gồm:

- `/display`: màn hình LED 16:9 với animation Digital Wave Reveal.
- `/admin`: quản lý nhân viên, import Excel/CSV, cấu hình giải, điều khiển quay và lịch sử.
- Supabase Postgres + Realtime; thao tác chọn người thắng chạy trong transaction để không trùng kết quả.

## 1. Cài đặt

Yêu cầu Node.js 20.9 trở lên.

```bash
npm install
npm run dev
```

Khi chưa có `.env.local`, ứng dụng tự chạy **Local Demo** với 10 nhân viên trong `data/demo-db.json`. CRUD, quay số và đồng bộ Display đều hoạt động; dữ liệu được lưu vào file này và có thể reset từ Admin.

Để dùng Supabase, tạo project rồi sao chép `.env.example` thành `.env.local` và điền ba biến:

```env
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
```

`SUPABASE_SERVICE_ROLE_KEY` chỉ được đặt ở server/Vercel, tuyệt đối không đổi tên thành biến `NEXT_PUBLIC_*`.

## 2. Tạo database

Trong Supabase SQL Editor:

1. Chạy lần lượt `supabase/migrations/001_initial_schema.sql`, `002_batch_draw.sql`, `003_forfeit_winner.sql`, và `004_fix_reset_draw.sql`.
2. Tùy chọn chạy `supabase/seed.sql` để có dữ liệu demo.
3. Vào Database → Replication và kiểm tra bảng `draw_state` đã bật Realtime.

Migration tạo bốn bảng `employees`, `prizes`, `winners`, `draw_state`; RLS chỉ cho public đọc dữ liệu cần thiết. Hàm `draw_winners` chỉ cho `service_role` gọi và dùng advisory lock + row lock để quay nguyên tử tối đa 10 người không trùng nhau.

## 3. Chạy

```bash
npm run dev
```

Mở `http://localhost:3000/admin` trên máy điều khiển và `http://localhost:3000/display` trên máy xuất LED. Bấm biểu tượng fullscreen ở Display trước khi bắt đầu.

File import hỗ trợ `.xlsx`, `.xls`, `.csv` với các cột:

| Mã số nhân viên | Danh xưng | Họ tên | Phòng ban |
| --- | --- | --- | --- |
| MB001 | Anh | Nguyễn Minh Anh | Kinh doanh |

Các tên cột tiếng Anh `employee_code`, `title`, `full_name`, `department` cũng được hỗ trợ. Cột **danh xưng** và **phòng ban** là tùy chọn — nếu trống thì không hiện trên màn hình. Khi quay, màn hình quay **mã số nhân viên** và hiện **Họ tên** (kèm danh xưng/phòng ban nếu có).

Khi import, Admin cho chọn:
- **Gộp với dữ liệu hiện có**: cập nhật mã trùng, giữ nhân viên cũ không có trong file.
- **Chỉ dùng file mới**: xóa nhân viên không có trong file (người đã trúng thưởng vẫn được giữ để bảo toàn lịch sử).

## 4. Nhận diện thương hiệu

Màu được khai báo trong `src/app/globals.css` (`--navy`, `--blue`, `--electric`, `--red`, `--gold`). Component `.brand-mark` hiện là logo chữ thay thế; có thể đổi thành ảnh logo chính thức trong `src/app/layout.tsx`, Admin và Display.

## 5. Deploy Vercel

1. Import repository vào Vercel.
2. Thêm ba biến môi trường giống `.env.local`.
3. Deploy và kiểm tra Realtime giữa hai tab `/admin`, `/display`.
4. Dùng kết nối Internet có dây hoặc Wi-Fi riêng cho máy LED; giữ sẵn một tab Display đã tải hoàn chỉnh.

## Cảnh báo vận hành

Theo yêu cầu hiện tại, trang Admin không có đăng nhập và được deploy Internet công khai. Bất kỳ ai biết URL đều có thể sửa danh sách, reset hoặc kích hoạt quay. Service role vẫn được giấu ở server và API có validation, nhưng điều này không ngăn người ngoài gọi các API Admin. Với sự kiện thật, nên bật ít nhất một lớp Access/VPN của nền tảng hoặc Supabase Auth.

## Kiểm thử

```bash
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

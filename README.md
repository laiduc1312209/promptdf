# PromptDF - Công cụ xử lý PDF thông minh với AI

Ứng dụng web cho phép xử lý PDF bằng các lệnh tiếng Việt tự nhiên, sử dụng Google Gemini AI.

## Tính năng

- 🤖 **AI Command** - Ra lệnh bằng tiếng Việt để xử lý PDF
- 📄 **Thêm trang** - Upload PDF/ảnh hoặc tạo trang văn bản
- ✏️ **Chỉnh sửa** - Xoay, xóa, sao chép, kéo thả sắp xếp
- ↩️ **Hoàn tác** - Ctrl+Z để undo mọi thao tác

## Cài đặt local

### Backend (Python)
```bash
cd server
pip install -r requirements.txt
python main.py
```

### Frontend (React)
```bash
cd client
npm install
npm run dev
```

## Deploy

### Backend → Render.com
1. Push code lên GitHub
2. Tạo Web Service mới trên Render
3. Connect GitHub repo, chọn thư mục `server`
4. Build Command: `pip install -r requirements.txt`
5. Start Command: `uvicorn main:app --host 0.0.0.0 --port $PORT`

### Frontend → Vercel
1. Import project từ GitHub
2. Root Directory: `client`
3. Thêm Environment Variable:
   - `VITE_API_URL` = URL backend từ Render

## Sử dụng

1. Upload file PDF
2. Nhấn nút **AI Command**
3. Nhập lệnh bằng tiếng Việt, ví dụ:
   - "Xóa trang 1, 3"
   - "Xoay trang 2 sang phải 90 độ"
   - "Ghép trang đầu của mỗi file"
4. Nhấn **Thực thi** và download kết quả

## Tech Stack

- **Frontend:** React, Material-UI, pdf.js
- **Backend:** FastAPI, PyPDF2, ReportLab
- **AI:** Google Gemini API

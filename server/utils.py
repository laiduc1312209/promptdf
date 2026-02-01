import google.generativeai as genai
from PyPDF2 import PdfReader, PdfWriter
from PyPDF2.generic import ContentStream, NameObject, TextStringObject
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import io
import json
import re
import zipfile

# ============================================================
# PATTERN DETECTION - Bypass AI for simple commands
# ============================================================

def parse_simple_command(command, file_count, file_info=None):
    """
    Phát hiện các lệnh đơn giản để bypass AI API.
    Trả về dict action nếu match, None nếu cần gọi AI.
    """
    cmd = command.lower().strip()
    
    # --- MERGE patterns ---
    merge_patterns = [
        r'^gộp\s*(tất\s*cả|hết|all)?\s*(file|pdf)?s?$',
        r'^merge\s*(all)?\s*(file|pdf)?s?$',
        r'^nối\s*(tất\s*cả|hết)?\s*(file|pdf)?s?$',
        r'^ghép\s*(tất\s*cả|hết)?\s*(file|pdf)?s?$',
    ]
    for pattern in merge_patterns:
        if re.match(pattern, cmd):
            return {"action": "merge", "file_indices": list(range(file_count))}
    
    # --- ROTATE patterns ---
    # "xoay 90", "xoay 90 độ", "rotate 90"
    rotate_match = re.match(r'^(xoay|rotate)\s*(\d+)\s*(độ|degree)?s?\s*(tất\s*cả|all)?', cmd)
    if rotate_match:
        angle = int(rotate_match.group(2))
        if angle in [90, 180, 270]:
            return {"action": "rotate", "angle": angle, "target_file_index": 0, "pages": "all"}
    
    # --- REVERSE / REORDER patterns ---
    reverse_patterns = [
        r'^đảo\s*ngược\s*(thứ\s*tự)?\s*(trang)?',
        r'^reverse\s*(page)?s?\s*(order)?',
        r'^lật\s*ngược',
    ]
    for pattern in reverse_patterns:
        if re.match(pattern, cmd):
            return {"action": "reorder", "type": "reverse", "target_file_index": 0}
    
    # --- SPLIT patterns ---
    split_patterns = [
        r'^tách\s*(từng)?\s*trang',
        r'^split\s*(each|all)?\s*page',
        r'^chia\s*(từng)?\s*trang',
    ]
    for pattern in split_patterns:
        if re.match(pattern, cmd):
            return {"action": "split", "target_file_index": 0}
    
    # --- COMPRESS patterns ---
    compress_patterns = [
        r'^nén\s*(file|pdf)?',
        r'^compress\s*(file|pdf)?',
        r'^giảm\s*dung\s*lượng',
    ]
    for pattern in compress_patterns:
        if re.match(pattern, cmd):
            return {"action": "compress", "target_file_index": 0}
    
    # --- WATERMARK patterns ---
    # "thêm watermark abc", "watermark: xyz"
    watermark_match = re.match(r'^(thêm\s*)?watermark[:\s]+["\']?(.+?)["\']?\s*$', cmd)
    if watermark_match:
        text = watermark_match.group(2).strip()
        return {"action": "watermark", "text": text, "target_file_index": 0, "pages": "all"}
    
    # Pattern không match thông thường - tiếp tục kiểm tra merge_pages patterns
    
    # --- MERGE_PAGES patterns (ghép trang cụ thể từ nhiều file) ---
    # "ghép N trang đầu của tất cả file" / "lấy N trang đầu từ các file"
    merge_n_first_match = re.match(
        r'^(gộp|ghép|lấy|merge)\s*(\d+)\s*trang\s*(đầu|first|đầu tiên)\s*(của|from|từ)?\s*(tất cả|all|các|mỗi)?\s*(file|pdf)?s?',
        cmd
    )
    if merge_n_first_match and file_count > 0:
        n = int(merge_n_first_match.group(2))
        # Lấy số trang thực tế từ file_info nếu có
        sources = []
        for i in range(file_count):
            max_pages = n
            if file_info and i < len(file_info) and isinstance(file_info[i], dict):
                actual_pages = file_info[i].get('pages', n)
                if isinstance(actual_pages, int):
                    max_pages = min(n, actual_pages)
            sources.append({"file_index": i, "pages": list(range(max_pages))})
        return {"action": "merge_pages", "sources": sources}
    
    # "ghép trang cuối của mỗi file" / "lấy trang cuối từ các file"
    merge_last_match = re.match(
        r'^(gộp|ghép|lấy|merge)\s*trang\s*(cuối|last|cuối cùng)\s*(của|from|từ)?\s*(tất cả|all|các|mỗi)?\s*(file|pdf)?s?',
        cmd
    )
    if merge_last_match and file_count > 0 and file_info:
        sources = []
        for i in range(file_count):
            if i < len(file_info) and isinstance(file_info[i], dict):
                actual_pages = file_info[i].get('pages', 1)
                if isinstance(actual_pages, int) and actual_pages > 0:
                    sources.append({"file_index": i, "pages": [actual_pages - 1]})
        if sources:
            return {"action": "merge_pages", "sources": sources}
    
    # Pattern không match - cần gọi AI
    return None


# ============================================================
# PDF OPERATIONS
# ============================================================

def merge_pdfs(file_bytes_list, order_indices=None):
    """Gộp các file PDF."""
    writer = PdfWriter()
    
    indices_to_merge = order_indices if order_indices else range(len(file_bytes_list))
    
    for i in indices_to_merge:
        if 0 <= i < len(file_bytes_list):
            reader = PdfReader(io.BytesIO(file_bytes_list[i]))
            for page in reader.pages:
                writer.add_page(page)
    
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output


def extract_pages(file_bytes, page_indices):
    """Trích xuất các trang cụ thể."""
    writer = PdfWriter()
    reader = PdfReader(io.BytesIO(file_bytes))
    
    for idx in page_indices:
        if 0 <= idx < len(reader.pages):
            writer.add_page(reader.pages[idx])
            
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output


def delete_pages(file_bytes, page_indices_to_delete):
    """Xóa các trang cụ thể."""
    writer = PdfWriter()
    reader = PdfReader(io.BytesIO(file_bytes))
    
    for i, page in enumerate(reader.pages):
        if i not in page_indices_to_delete:
            writer.add_page(page)
            
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output


def rotate_pages(file_bytes, pages="all", angle=90):
    """Xoay các trang theo góc (90, 180, 270)."""
    writer = PdfWriter()
    reader = PdfReader(io.BytesIO(file_bytes))
    
    for i, page in enumerate(reader.pages):
        if pages == "all" or i in pages:
            page.rotate(angle)
        writer.add_page(page)
    
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output


def split_pdf(file_bytes, original_filename="document"):
    """Tách PDF thành từng trang riêng, trả về ZIP."""
    reader = PdfReader(io.BytesIO(file_bytes))
    
    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zip_file:
        for i, page in enumerate(reader.pages):
            writer = PdfWriter()
            writer.add_page(page)
            
            page_buffer = io.BytesIO()
            writer.write(page_buffer)
            page_buffer.seek(0)
            
            # Name: original_page_1.pdf, original_page_2.pdf, ...
            base_name = original_filename.replace('.pdf', '').replace('.PDF', '')
            zip_file.writestr(f"{base_name}_page_{i+1}.pdf", page_buffer.read())
    
    zip_buffer.seek(0)
    return zip_buffer


def reorder_pages(file_bytes, new_order=None, reverse=False):
    """Sắp xếp lại thứ tự trang. new_order là list index hoặc reverse=True."""
    writer = PdfWriter()
    reader = PdfReader(io.BytesIO(file_bytes))
    
    if reverse:
        new_order = list(range(len(reader.pages) - 1, -1, -1))
    elif new_order is None:
        new_order = list(range(len(reader.pages)))
    
    for idx in new_order:
        if 0 <= idx < len(reader.pages):
            writer.add_page(reader.pages[idx])
    
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output


def add_blank_page(file_bytes, after_page=None, page_size=A4):
    """Thêm trang trắng sau một trang cụ thể (hoặc cuối nếu after_page=None)."""
    writer = PdfWriter()
    reader = PdfReader(io.BytesIO(file_bytes))
    
    # Tạo trang trắng
    blank_buffer = io.BytesIO()
    c = canvas.Canvas(blank_buffer, pagesize=page_size)
    c.showPage()
    c.save()
    blank_buffer.seek(0)
    blank_reader = PdfReader(blank_buffer)
    blank_page = blank_reader.pages[0]
    
    for i, page in enumerate(reader.pages):
        writer.add_page(page)
        if after_page is not None and i == after_page:
            writer.add_page(blank_page)
    
    # Nếu after_page là None hoặc vượt quá, thêm vào cuối
    if after_page is None or after_page >= len(reader.pages):
        writer.add_page(blank_page)
    
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output


def duplicate_pages(file_bytes, pages_to_duplicate, times=2):
    """Nhân bản các trang cụ thể."""
    writer = PdfWriter()
    reader = PdfReader(io.BytesIO(file_bytes))
    
    for i, page in enumerate(reader.pages):
        if i in pages_to_duplicate:
            for _ in range(times):
                writer.add_page(page)
        else:
            writer.add_page(page)
    
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output


def add_watermark(file_bytes, text, pages="all", opacity=0.3, font_size=60, angle=45):
    """Thêm watermark text vào PDF."""
    reader = PdfReader(io.BytesIO(file_bytes))
    writer = PdfWriter()
    
    for i, page in enumerate(reader.pages):
        if pages == "all" or i in pages:
            # Tạo watermark overlay
            page_width = float(page.mediabox.width)
            page_height = float(page.mediabox.height)
            
            watermark_buffer = io.BytesIO()
            c = canvas.Canvas(watermark_buffer, pagesize=(page_width, page_height))
            
            # Set transparency
            c.saveState()
            c.setFillAlpha(opacity)
            c.setFillColorRGB(0.5, 0.5, 0.5)  # Gray color
            
            # Rotate and draw text
            c.translate(page_width / 2, page_height / 2)
            c.rotate(angle)
            c.setFont("Helvetica-Bold", font_size)
            c.drawCentredString(0, 0, text)
            
            c.restoreState()
            c.showPage()
            c.save()
            
            watermark_buffer.seek(0)
            watermark_reader = PdfReader(watermark_buffer)
            watermark_page = watermark_reader.pages[0]
            
            # Merge watermark với page gốc
            page.merge_page(watermark_page)
        
        writer.add_page(page)
    
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output


def compress_pdf(file_bytes):
    """Nén PDF bằng cách remove duplicate objects và compress streams."""
    reader = PdfReader(io.BytesIO(file_bytes))
    writer = PdfWriter()
    
    for page in reader.pages:
        page.compress_content_streams()
        writer.add_page(page)
    
    # Remove duplication
    writer.add_metadata(reader.metadata or {})
    
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output


# ============================================================
# AI COMMAND PARSING (only called when pattern detection fails)
# ============================================================

def call_gemini(api_key, command, file_names, model_name="gemini-2.5-flash-lite", file_info=None):
    """Gửi yêu cầu đến Gemini để phân tích command phức tạp."""
    genai.configure(api_key=api_key)
    
    try:
        model = genai.GenerativeModel(model_name)
    except Exception as e:
        return {"error": f"Lỗi khởi tạo model '{model_name}': {str(e)}"}
    
    # Build file info string with page counts
    if file_info and isinstance(file_info, list):
        file_details = []
        for i, info in enumerate(file_info):
            if isinstance(info, dict):
                name = info.get('name', f'file_{i}')
                pages = info.get('pages', 'unknown')
            else:
                name = file_names[i] if i < len(file_names) else f'file_{i}'
                pages = 'unknown'
            file_details.append(f"  - File {i}: \"{name}\" ({pages} trang)")
        file_list_str = "\n".join(file_details)
    else:
        file_list_str = "\n".join([f"  - File {i}: \"{name}\"" for i, name in enumerate(file_names)])
    
    prompt = f"""Bạn là trợ lý AI phân tích lệnh xử lý PDF. CHỈ TRẢ VỀ JSON, không giải thích gì thêm.

Người dùng có các file:
{file_list_str}

Lệnh: "{command}"

QUY TẮC QUAN TRỌNG:
- Khi user nói "trang 1" = index 0 trong JSON
- Khi user nói "trang cuối" của file có N trang = index N-1
- Khi user nói "2 trang đầu" = pages [0, 1]
- Khi user nói "từ trang 2 đến 4" = pages [1, 2, 3]

Các ACTION được hỗ trợ:

1. MERGE (gộp TOÀN BỘ các file theo thứ tự):
{{"action": "merge", "file_indices": [0, 1, ...]}}

2. MERGE_PAGES (ghép CÁC TRANG CỤ THỂ từ nhiều file - DÙNG KHI user chỉ muốn lấy MỘT SỐ TRANG):
{{"action": "merge_pages", "sources": [
    {{"file_index": 0, "pages": [0, 1]}},
    {{"file_index": 1, "pages": [2, 3]}} 
]}}

VÍ DỤ MERGE_PAGES:
- "gộp 2 trang đầu của 2 file" (file 0: 5 trang, file 1: 3 trang):
  → {{"action": "merge_pages", "sources": [{{"file_index": 0, "pages": [0, 1]}}, {{"file_index": 1, "pages": [0, 1]}}]}}
- "lấy trang 1,3 từ file đầu và trang 2,4 từ file thứ 2":
  → {{"action": "merge_pages", "sources": [{{"file_index": 0, "pages": [0, 2]}}, {{"file_index": 1, "pages": [1, 3]}}]}}
- "ghép trang cuối của mỗi file" (file 0: 3 trang, file 1: 4 trang, file 2: 2 trang):
  → {{"action": "merge_pages", "sources": [{{"file_index": 0, "pages": [2]}}, {{"file_index": 1, "pages": [3]}}, {{"file_index": 2, "pages": [1]}}]}}
- "lấy trang 2 đến 4 từ file A và trang 1 từ file B":
  → {{"action": "merge_pages", "sources": [{{"file_index": 0, "pages": [1, 2, 3]}}, {{"file_index": 1, "pages": [0]}}]}}

3. EXTRACT (trích trang từ 1 file):
{{"action": "extract", "target_file_index": 0, "pages": [0, 1, 2]}}

4. DELETE (xóa trang):
{{"action": "delete", "target_file_index": 0, "pages": [0, 1]}}

5. ROTATE (xoay trang):
{{"action": "rotate", "target_file_index": 0, "pages": "all" hoặc [0,1], "angle": 90|180|270}}

6. SPLIT (tách từng trang thành file riêng):
{{"action": "split", "target_file_index": 0}}

7. REORDER (sắp xếp lại thứ tự trang):
{{"action": "reorder", "target_file_index": 0, "type": "reverse"}} hoặc {{"action": "reorder", "target_file_index": 0, "new_order": [2,0,1]}}

8. ADD_BLANK (thêm trang trắng):
{{"action": "add_blank", "target_file_index": 0, "after_page": 2}}

9. DUPLICATE (nhân bản trang):
{{"action": "duplicate", "target_file_index": 0, "pages": [0], "times": 2}}

10. WATERMARK (thêm watermark):
{{"action": "watermark", "target_file_index": 0, "text": "DRAFT", "pages": "all"}}

11. COMPRESS (nén file):
{{"action": "compress", "target_file_index": 0}}

Nếu không hiểu lệnh: {{"error": "Không hiểu yêu cầu. Vui lòng mô tả rõ hơn."}}
"""
    
    try:
        response = model.generate_content(prompt)
        text = response.text.strip()
        # Clean markdown code blocks
        if text.startswith("```json"):
            text = text[7:]
        if text.startswith("```"):
            text = text[3:]
        if text.endswith("```"):
            text = text[:-3]
        
        result = json.loads(text.strip())
        
        # Ensure we return a dict
        if isinstance(result, list):
            # If AI returned a list, take first element if it's a dict
            if result and isinstance(result[0], dict):
                return result[0]
            return {"error": "AI returned invalid format (list)"}
        elif isinstance(result, dict):
            return result
        else:
            return {"error": f"AI returned invalid format: {type(result).__name__}"}
    except json.JSONDecodeError as e:
        return {"error": f"JSON parse error: {str(e)}"}
    except Exception as e:
        return {"error": str(e)}

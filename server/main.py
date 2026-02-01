from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from typing import List
import io
import json
from utils import (
    call_gemini, merge_pdfs, extract_pages, delete_pages,
    rotate_pages, split_pdf, reorder_pages, add_blank_page,
    duplicate_pages, add_watermark, compress_pdf,
    parse_simple_command
)

app = FastAPI()

# Enable CORS for React frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Trong production nên limit origin
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.post("/process")
async def process_pdf(
    files: List[UploadFile] = File(...),
    command: str = Form(...),
    api_key: str = Form(...),
    model: str = Form("gemini-2.5-flash-lite"),
    file_info: str = Form("[]")
):
    if not files or not command:
        raise HTTPException(status_code=400, detail="Missing files or command")

    try:
        # Parse file info with page counts
        import json as json_module
        file_info_parsed = json_module.loads(file_info)
        
        # Read files into memory
        file_bytes_list = []
        file_names = []
        for file in files:
            content = await file.read()
            file_bytes_list.append(content)
            file_names.append(file.filename)

        # 1. TRY PATTERN DETECTION FIRST (no API call needed)
        ai_response = parse_simple_command(command, len(files), file_info_parsed)
        used_pattern = ai_response is not None
        
        # 2. If pattern didn't match, call AI
        if ai_response is None:
            if not api_key:
                raise HTTPException(status_code=400, detail="API Key cần thiết cho lệnh phức tạp này")
            ai_response = call_gemini(api_key, command, file_names, model, file_info_parsed)
        
        if "error" in ai_response:
            raise HTTPException(status_code=400, detail=f"AI Error: {ai_response['error']}")

        # Ensure ai_response is a dict
        if not isinstance(ai_response, dict):
            raise HTTPException(status_code=400, detail=f"Invalid AI response format: expected dict, got {type(ai_response).__name__}")

        action = ai_response.get("action")
        result_stream = None
        filename_output = "result.pdf"
        content_type = "application/pdf"

        # 3. Execute Action
        if action == "merge":
            indices = ai_response.get("file_indices", [])
            files_to_merge = [file_bytes_list[i] for i in indices if 0 <= i < len(file_bytes_list)]
            if not files_to_merge:
                raise HTTPException(status_code=400, detail="No valid files to merge")
            
            result_stream = merge_pdfs(files_to_merge)
            filename_output = "merged_pld.pdf"

        elif action == "extract":
            f_idx = ai_response.get("target_file_index", 0)
            pages = ai_response.get("pages", [])
            if 0 <= f_idx < len(file_bytes_list):
                result_stream = extract_pages(file_bytes_list[f_idx], pages)
                filename_output = f"extracted_{file_names[f_idx]}"
            else:
                raise HTTPException(status_code=400, detail="Invalid target file for extraction")

        elif action == "delete":
            f_idx = ai_response.get("target_file_index", 0)
            pages = ai_response.get("pages", [])
            if 0 <= f_idx < len(file_bytes_list):
                result_stream = delete_pages(file_bytes_list[f_idx], pages)
                filename_output = f"cleaned_{file_names[f_idx]}"
            else:
                raise HTTPException(status_code=400, detail="Invalid target file for deletion")

        elif action == "rotate":
            f_idx = ai_response.get("target_file_index", 0)
            pages = ai_response.get("pages", "all")
            angle = ai_response.get("angle", 90)
            if 0 <= f_idx < len(file_bytes_list):
                result_stream = rotate_pages(file_bytes_list[f_idx], pages, angle)
                filename_output = f"rotated_{file_names[f_idx]}"
            else:
                raise HTTPException(status_code=400, detail="Invalid target file for rotation")

        elif action == "split":
            f_idx = ai_response.get("target_file_index", 0)
            if 0 <= f_idx < len(file_bytes_list):
                result_stream = split_pdf(file_bytes_list[f_idx], file_names[f_idx])
                base_name = file_names[f_idx].replace('.pdf', '').replace('.PDF', '')
                filename_output = f"{base_name}_pages.zip"
                content_type = "application/zip"
            else:
                raise HTTPException(status_code=400, detail="Invalid target file for split")

        elif action == "reorder":
            f_idx = ai_response.get("target_file_index", 0)
            if 0 <= f_idx < len(file_bytes_list):
                reorder_type = ai_response.get("type", "")
                new_order = ai_response.get("new_order", None)
                reverse = (reorder_type == "reverse")
                result_stream = reorder_pages(file_bytes_list[f_idx], new_order, reverse)
                filename_output = f"reordered_{file_names[f_idx]}"
            else:
                raise HTTPException(status_code=400, detail="Invalid target file for reorder")

        elif action == "add_blank":
            f_idx = ai_response.get("target_file_index", 0)
            after_page = ai_response.get("after_page", None)
            if 0 <= f_idx < len(file_bytes_list):
                result_stream = add_blank_page(file_bytes_list[f_idx], after_page)
                filename_output = f"blanked_{file_names[f_idx]}"
            else:
                raise HTTPException(status_code=400, detail="Invalid target file for add_blank")

        elif action == "duplicate":
            f_idx = ai_response.get("target_file_index", 0)
            pages = ai_response.get("pages", [0])
            times = ai_response.get("times", 2)
            if 0 <= f_idx < len(file_bytes_list):
                result_stream = duplicate_pages(file_bytes_list[f_idx], pages, times)
                filename_output = f"duplicated_{file_names[f_idx]}"
            else:
                raise HTTPException(status_code=400, detail="Invalid target file for duplicate")

        elif action == "watermark":
            f_idx = ai_response.get("target_file_index", 0)
            text = ai_response.get("text", "WATERMARK")
            pages = ai_response.get("pages", "all")
            if 0 <= f_idx < len(file_bytes_list):
                result_stream = add_watermark(file_bytes_list[f_idx], text, pages)
                filename_output = f"watermarked_{file_names[f_idx]}"
            else:
                raise HTTPException(status_code=400, detail="Invalid target file for watermark")

        elif action == "compress":
            f_idx = ai_response.get("target_file_index", 0)
            if 0 <= f_idx < len(file_bytes_list):
                result_stream = compress_pdf(file_bytes_list[f_idx])
                filename_output = f"compressed_{file_names[f_idx]}"
            else:
                raise HTTPException(status_code=400, detail="Invalid target file for compress")

        elif action == "merge_pages":
            # Complex merge: merge specific pages from multiple files
            # Format: {"action": "merge_pages", "sources": [{"file_index": 0, "pages": [0,1]}, {"file_index": 1, "pages": [0,1]}]}
            sources = ai_response.get("sources", [])
            if not sources:
                raise HTTPException(status_code=400, detail="No sources specified for merge_pages")
            
            from utils import extract_pages
            extracted_parts = []
            for src in sources:
                f_idx = src.get("file_index", 0)
                pages = src.get("pages", [])
                if 0 <= f_idx < len(file_bytes_list) and pages:
                    part = extract_pages(file_bytes_list[f_idx], pages)
                    extracted_parts.append(part.read())
            
            if extracted_parts:
                result_stream = merge_pdfs(extracted_parts)
                filename_output = "merged_pages_pld.pdf"
            else:
                raise HTTPException(status_code=400, detail="No valid pages to merge")

        else:
            raise HTTPException(status_code=400, detail=f"Unknown or unsupported action: {action}")

        # 4. Return Result with AI Response in header
        from urllib.parse import quote
        import json as json_lib
        filename_encoded = quote(filename_output)
        ai_response_json = quote(json_lib.dumps(ai_response, ensure_ascii=False))
        
        return StreamingResponse(
            result_stream,
            media_type=content_type,
            headers={
                "Content-Disposition": f"attachment; filename*=utf-8''{filename_encoded}",
                "Access-Control-Expose-Headers": "Content-Disposition, X-Used-Pattern, X-AI-Response",
                "X-Used-Pattern": str(used_pattern),
                "X-AI-Response": ai_response_json
            }
        )

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)


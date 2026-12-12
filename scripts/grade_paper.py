import os
import sys
import json
import re
import time
import math
import threading
import itertools
from concurrent.futures import ThreadPoolExecutor, as_completed
import pymupdf
from PIL import Image
from google import genai
from google.genai import types
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle


import shutil

MODELS_PRIORITY = ["gemini-3.5-flash", "gemini-3-flash-preview", "gemini-3.8-flash"]

_key_lock = threading.Lock()
_key_cycle = None


def init_key_cycle():
    global _key_cycle
    keys_file = os.path.join(os.path.dirname(__file__), "api_keys.txt")
    with open(keys_file, "r") as f:
        keys = [line.strip() for line in f if line.strip()]
    _key_cycle = itertools.cycle(keys)
    return len(keys)


def next_api_key():
    with _key_lock:
        return next(_key_cycle)


def parse_json_safe(text):
    text = (text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except Exception:
        m = re.search(r"(\{.*\}|\[.*\])", text, re.DOTALL)
        if m:
            try:
                return json.loads(m.group(1))
            except Exception:
                pass
    return None


def call_gemini_vision(parts, max_attempts=7):
    """Call Gemini vision models with key rotation, short timeout, and model fallback."""
    last_err = None
    for attempt in range(max_attempts):
        api_key = next_api_key()
        client = genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=25000))
        for model_name in MODELS_PRIORITY:
            try:
                resp = client.models.generate_content(
                    model=model_name,
                    contents=parts,
                    config=types.GenerateContentConfig(
                        temperature=0.1,
                    ),
                )
                parsed = parse_json_safe(resp.text)
                if parsed is not None:
                    return parsed
                last_err = f"Invalid JSON from {model_name}: {(resp.text or '')[:150]}"
            except Exception as e:
                last_err = f"{model_name} (key ...{api_key[-4:]}): {e}"
                time.sleep(0.5)
    raise RuntimeError(f"All Gemini attempts failed: {last_err}")


def make_image_part(img_path):
    with open(img_path, "rb") as f:
        return types.Part.from_bytes(data=f.read(), mime_type="image/jpeg")


def render_pdf_pages(pdf_path, work_dir):
    os.makedirs(work_dir, exist_ok=True)
    doc = pymupdf.open(pdf_path)
    img_paths = []
    for i, page in enumerate(doc):
        pix = page.get_pixmap(dpi=150)
        out_path = os.path.join(work_dir, f"raw_page_{i+1:03d}.jpg")
        pix.save(out_path, jpg_quality=85)
        img_paths.append(out_path)
    doc.close()
    return img_paths


def detect_and_fix_orientation(raw_paths, work_dir):
    """Detect clockwise rotation (0, 90, 180, 270) needed per page using 2x2 grids."""
    from PIL import ImageDraw

    batch_size = 4
    rotations = {}

    def process_grid(start_idx, batch_paths):
        cols = 2
        rows = math.ceil(len(batch_paths) / cols)
        tw, th = 480, 480
        grid = Image.new("RGB", (cols * tw, rows * th), (255, 255, 255))
        draw = ImageDraw.Draw(grid)
        for j, fp in enumerate(batch_paths):
            im = Image.open(fp)
            im.thumbnail((tw - 16, th - 32))
            r, c = divmod(j, cols)
            grid.paste(im, (c * tw + 8, r * th + 26))
            draw.text((c * tw + 10, r * th + 6), f"P{start_idx + j + 1}", fill=(220, 0, 0))
        grid_path = os.path.join(work_dir, f"orient_grid_{start_idx+1}.jpg")
        grid.save(grid_path, quality=85)

        page_nums = [start_idx + j + 1 for j in range(len(batch_paths))]
        prompt = f"""Inspect each labeled page ({', '.join(f'P{n}' for n in page_nums)}) independently.
For EACH page, determine how many degrees CLOCKWISE it must be rotated so the ruled notebook lines are HORIZONTAL and the handwriting reads upright left-to-right:
- 0 = ruled lines are already horizontal and handwriting reads upright left-to-right.
- 90 = ruled lines are vertical, top of sheet is on the LEFT, handwriting runs bottom-to-top.
- 180 = ruled lines are horizontal, text is upside-down.
- 270 = ruled lines are vertical, top of sheet ("MATRIX ACADEMY" or red double header line) is on the RIGHT, handwriting runs top-to-bottom.

Check every single page carefully (ignore outer paper aspect ratio, look only at the handwriting & ruled lines!).
Return ONLY JSON:
{{"rotations": {{{', '.join(f'"{n}": 270' for n in page_nums)}}}}}
"""
        res = call_gemini_vision([make_image_part(grid_path), prompt])
        return res.get("rotations", {})

    with ThreadPoolExecutor(max_workers=4) as ex:
        futures = []
        for s in range(0, len(raw_paths), batch_size):
            futures.append(ex.submit(process_grid, s, raw_paths[s : s + batch_size]))
        for fut in as_completed(futures):
            rot_map = fut.result()
            for k, v in rot_map.items():
                try:
                    rotations[int(str(k).lstrip("Pp"))] = int(v) % 360
                except Exception:
                    pass

    upright_paths = []
    for i, fp in enumerate(raw_paths):
        cw_deg = rotations.get(i + 1, 0)
        out_fp = os.path.join(work_dir, f"page_{i+1:03d}.jpg")
        im = Image.open(fp)
        if cw_deg in (90, 180, 270):
            # PIL rotate() is counter-clockwise
            im = im.rotate(360 - cw_deg, expand=True)
        im.save(out_fp, quality=88)
        upright_paths.append(out_fp)
    return upright_paths


def index_pages_and_metadata(upright_paths, valid_questions):
    """Map every question number to the exact page indices where it appears, plus extract Page 1 metadata."""
    chunk_size = 5
    stride = 4  # 1-page overlap catches multi-page continuations cleanly
    chunks = []
    for s in range(0, len(upright_paths), stride):
        e = min(len(upright_paths), s + chunk_size)
        chunks.append((s, e))
        if e == len(upright_paths):
            break

    q_list_str = ", ".join(valid_questions)

    def scan_chunk(s, e):
        parts = [make_image_part(upright_paths[idx]) for idx in range(s, e)]
        page_labels = [idx + 1 for idx in range(s, e)]
        is_first = s == 0
        meta_instr = (
            'Also read Page 1 header carefully for "student_name" (include surname if written, e.g. "Satakshi Jaitly") and "phone_number" (10 digits formatted as "+91 XXXXXXXXXX", or "" if not written).'
            if is_first
            else 'Leave "student_name" and "phone_number" empty.'
        )
        prompt = f"""You are indexing a student's handwritten exam answer sheets.
The attached images are Pages {page_labels} in exact order.
Valid question numbers for this test: [{q_list_str}].

{meta_instr}

For EACH page in {page_labels}, list EVERY question number whose solution starts, appears, or continues on that page.
IMPORTANT RULES:
- Look closely at circled or written question numbers in the left margin (e.g., 21, 22, 1, 2, 37, (i), etc.).
- If a page begins mid-solution continuing a question from the previous page in this batch, include that question number on this page too!
- If a question number is written/circled in the margin with NO solution written for it (completely blank space, only the question number), mark "blank": true for that question on that page.
- Ignore crossed-out false starts if the student rewrote the question right below or on the next page, unless only crossed-out text exists.

Return ONLY JSON:
{{
  "student_name": "",
  "phone_number": "",
  "pages": [
    {{
      "page": {page_labels[0]},
      "items": [
        {{"question": "21", "blank": false}},
        {{"question": "25", "blank": true}}
      ]
    }}
  ]
}}
"""
        parts.append(prompt)
        return s, call_gemini_vision(parts)

    student_name = "Student"
    phone_number = ""
    q_to_pages = {q: set() for q in valid_questions}
    q_has_non_blank = {q: False for q in valid_questions}

    with ThreadPoolExecutor(max_workers=4) as ex:
        futures = [ex.submit(scan_chunk, s, e) for s, e in chunks]
        for fut in as_completed(futures):
            s, data = fut.result()
            if s == 0:
                cand_name = str(data.get("student_name", "")).strip()
                if cand_name and cand_name.lower() != "student":
                    student_name = cand_name
                cand_phone = str(data.get("phone_number", "")).strip()
                if cand_phone:
                    phone_number = cand_phone
            for p_info in data.get("pages", []):
                p_num = int(p_info.get("page", 0))
                if not (1 <= p_num <= len(upright_paths)):
                    continue
                for item in p_info.get("items", []):
                    q_id = re.sub(r"[^0-9]", "", str(item.get("question", "")))
                    if q_id in q_to_pages:
                        is_blank = bool(item.get("blank", False))
                        if not is_blank:
                            q_to_pages[q_id].add(p_num - 1)  # 0-based
                            q_has_non_blank[q_id] = True

    # Normalize to sorted lists; questions with no non-blank pages map to []
    mapped = {}
    for q in valid_questions:
        mapped[q] = sorted(q_to_pages[q]) if q_has_non_blank[q] else []
    return student_name, phone_number, mapped


def grade_question_batch(batch_items, page_indices, upright_paths):
    """Grade a small batch of attempted questions strictly using the mapped page images."""
    parts = [make_image_part(upright_paths[idx]) for idx in page_indices]
    page_nums = [idx + 1 for idx in page_indices]
    key_json = json.dumps(batch_items, indent=2)
    q_ids = [str(item["question"]) for item in batch_items]

    prompt = f"""You are a strict, fair CBSE Class 10 Mathematics examiner grading ONLY questions {q_ids}.
The attached images are Pages {page_nums} of the student's answer sheet (upright).

Official Marking Scheme for these questions ONLY:
{key_json}

STRICT GRADING RULES:
1. Read the student's ACTUAL handwritten work and final answer/option on the attached pages carefully. Do NOT assume the student matched the answer key!
2. For 1-mark MCQs / Assertion-Reason:
   - Award "1/1" ONLY if the student wrote/selected the exact right option or exact right final answer.
   - If the student selected the wrong option or got the wrong value, award "0/1" and state what option/value the student wrote vs the correct answer.
   - If the question number is written with no answer or is actually not present on these pages, award "0/1".
3. For subjective & case-study questions (2, 3, 4, 5 marks):
   - Evaluate step-by-step against the marking_points.
   - Check signs, formulas (e.g., base area a^2 vs TSA 6a^2), algebra steps, and whether ALL cases/subparts are answered (e.g. both 24 and 42 when digits differ by 2).
   - For "Prove that LHS = RHS" questions: check every intermediate transformation AND verify that the student's final derived expression literally equals the target RHS (e.g., do NOT give full marks if the student ended with `sec θ - tan θ` instead of `1 / (sec θ - tan θ)`, inverted a fraction wrongly, or fudged steps to write "Hence proved"). Deduct 0.5-1 mark for such step/final-expression errors.
   - For questions with internal "OR" choice (either in the main question or in a case-study subpart like (iii) OR (iv)): grade the choice the student attempted (do NOT penalize for skipping the unchosen OR option; if both attempted, award marks for the better valid attempt).
   - Deduct marks fairly (0.5 or 1 mark increments) for wrong formulas, algebraic fudging/errors, wrong signs, swapped side labels, or incomplete answers.
   - Check addition carefully so part scores sum accurately to "earned/total".
4. Output a grade object for EVERY question in {q_ids}. Format Question as "Q<num>" (e.g. "Q1", "Q28") and Score as "<earned>/<total>" (e.g. "1/1", "2.5/3", "0/2").
   For EACH question, FIRST transcribe the student's actual key equations, intermediate steps, and literal final line in "observed_work" BEFORE deciding "Score" and "Reason". Verify every algebraic coefficient (e.g. 1/2 * 4 * (6+x) = 12 + 2x, NOT 12 + x) and verify that proofs actually end with the exact target RHS (not its reciprocal or negative).

Return ONLY JSON:
{{
  "grades": [
    {{
      "Question": "Q1",
      "observed_work": "Student wrote sin^2(theta)*(1+tan^2)+1/... = 2sin^2(theta) and circled Option (A).",
      "Score": "0/1",
      "Reason": "Student simplified the expression incorrectly to 2sin^2(theta) and selected Option (A), whereas the correct answer is (B) 1."
    }}
  ]
}}
"""
    parts.append(prompt)
    res = call_gemini_vision(parts)
    return res.get("grades", [])


def make_result_sheet(grades, output_pdf_path, student_name="Student", total_score=""):
    doc = SimpleDocTemplate(
        output_pdf_path,
        pagesize=A4,
        rightMargin=30,
        leftMargin=30,
        topMargin=30,
        bottomMargin=30,
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(name="TitleStyle", parent=styles["Heading1"], fontSize=16, spaceAfter=8)
    info_style = ParagraphStyle(name="InfoStyle", parent=styles["Normal"], fontSize=10, spaceAfter=2)
    cell_style = ParagraphStyle(name="CellStyle", parent=styles["Normal"], fontSize=8.5, leading=11)

    elements = [
        Paragraph("<b>Matrix Academy - Result Sheet</b>", title_style),
        Paragraph(f"<b>Student:</b> {student_name}", info_style),
        Paragraph(f"<b>Total Score:</b> <font color='#16a34a'><b>{total_score}</b></font>", info_style),
        Spacer(1, 12),
    ]

    table_data = [["Question", "Score", "Evaluation & Reason"]]
    for item in grades:
        q = Paragraph(f"<b>{str(item.get('Question', ''))}</b>", cell_style)
        s = Paragraph(f"<b>{str(item.get('Score', ''))}</b>", cell_style)
        r = Paragraph(str(item.get("Reason", "")), cell_style)
        table_data.append([q, s, r])

    t = Table(table_data, colWidths=[55, 50, 425])
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e2e8f0")),
                ("ALIGN", (0, 0), (1, -1), "CENTER"),
                ("ALIGN", (2, 0), (2, -1), "LEFT"),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#94a3b8")),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#475569")),
            ]
        )
    )
    elements.append(t)
    doc.build(elements)


def grade_submission(pdf_path, key_path, out_dir, url_prefix):
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(line_buffering=True)
    init_key_cycle()
    with open(key_path, "r") as f:
        answer_key = json.load(f)

    valid_questions = [str(item["question"]) for item in answer_key]
    key_by_q = {str(item["question"]): item for item in answer_key}

    work_dir = os.path.join(out_dir, f"_work_{int(time.time())}")
    try:
        _grade_with_workdir(pdf_path, work_dir, out_dir, url_prefix, valid_questions, key_by_q)
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def _grade_with_workdir(pdf_path, work_dir, out_dir, url_prefix, valid_questions, key_by_q):
    sys.stderr.write("1. Rendering PDF pages...\n")
    raw_paths = render_pdf_pages(pdf_path, work_dir)

    sys.stderr.write(f"2. Auto-orienting {len(raw_paths)} pages...\n")
    upright_paths = detect_and_fix_orientation(raw_paths, work_dir)

    sys.stderr.write("3. Indexing questions and extracting student info...\n")
    student_name, phone, q_to_pages = index_pages_and_metadata(upright_paths, valid_questions)
    sys.stderr.write(f"   Student: {student_name}, mapped {sum(1 for v in q_to_pages.values() if v)}/{len(valid_questions)} questions\n")

    # Separate unattempted vs attempted questions
    final_grades = {}
    attempted_items = []
    for q in valid_questions:
        total_m = key_by_q[q]["total_marks"]
        if not q_to_pages[q]:
            final_grades[q] = {
                "Question": f"Q{q}",
                "Score": f"0/{total_m}",
                "Reason": "Not attempted / left blank by student.",
            }
        else:
            attempted_items.append(key_by_q[q])

    # Build compact evaluation batches: up to 5 questions or up to 6 pages per batch
    batches = []
    curr_items = []
    curr_pages = set()
    for item in attempted_items:
        q = str(item["question"])
        q_pages = set(q_to_pages[q])
        max_q = 6 if int(item["total_marks"]) == 1 else 2
        if curr_items and (len(curr_items) >= max_q or len(curr_pages | q_pages) > 6):
            batches.append((curr_items, sorted(curr_pages)))
            curr_items = []
            curr_pages = set()
        curr_items.append(item)
        curr_pages |= q_pages
    if curr_items:
        batches.append((curr_items, sorted(curr_pages)))

    sys.stderr.write(f"4. Grading {len(attempted_items)} attempted questions in {len(batches)} focused batches...\n")
    with ThreadPoolExecutor(max_workers=4) as ex:
        futures = [ex.submit(grade_question_batch, b_items, b_pages, upright_paths) for b_items, b_pages in batches]
        for fut in as_completed(futures):
            for g in fut.result():
                q_num = re.sub(r"[^0-9]", "", str(g.get("Question", "")))
                if q_num in key_by_q:
                    final_grades[q_num] = {
                        "Question": f"Q{q_num}",
                        "Score": str(g.get("Score", f"0/{key_by_q[q_num]['total_marks']}")),
                        "Reason": str(g.get("Reason", "")),
                    }

    # Ensure every question has a record in numerical order
    ordered_grades = []
    earned_total = 0.0
    possible_total = 0.0
    for q in valid_questions:
        total_m = float(key_by_q[q]["total_marks"])
        possible_total += total_m
        g = final_grades.get(
            q,
            {
                "Question": f"Q{q}",
                "Score": f"0/{key_by_q[q]['total_marks']}",
                "Reason": "Not graded / missing.",
            },
        )
        ordered_grades.append(g)
        score_str = str(g.get("Score", ""))
        if "/" in score_str:
            try:
                e_val = float(score_str.split("/")[0].strip())
                earned_total += min(max(0.0, e_val), total_m)
            except ValueError:
                pass

    earned_str = f"{int(earned_total)}" if earned_total.is_integer() else f"{earned_total:.1f}".rstrip("0").rstrip(".")
    possible_str = f"{int(possible_total)}" if possible_total.is_integer() else f"{possible_total}"
    total_score_str = f"{earned_str}/{possible_str}"

    clean_name = re.sub(r"[^a-zA-Z0-9_\- ]", "", student_name).strip().replace(" ", "_") or "Student"
    result_sheets_dir = os.path.join(out_dir, "result_sheets")
    grades_dir = os.path.join(out_dir, "grades")
    os.makedirs(result_sheets_dir, exist_ok=True)
    os.makedirs(grades_dir, exist_ok=True)

    out_filename = f"{clean_name}_Result_Sheet.pdf"
    out_pdf_path = os.path.join(result_sheets_dir, out_filename)
    make_result_sheet(ordered_grades, out_pdf_path, student_name=student_name, total_score=total_score_str)

    # Save JSON breakdown in separate grades folder just in case
    out_json_path = os.path.join(grades_dir, f"{clean_name}_grades.json")
    with open(out_json_path, "w") as f:
        json.dump(
            {
                "student_name": student_name,
                "phone": phone,
                "total_score": total_score_str,
                "page_map": q_to_pages,
                "grades": ordered_grades,
            },
            f,
            indent=2,
        )

    pdf_url = f"{url_prefix.rstrip('/')}/result_sheets/{out_filename}"
    output_payload = {
        "success": True,
        "name": student_name,
        "phone": phone or "+91 9811000000",
        "score": total_score_str,
        "totalMarks": possible_total,
        "pdfUrl": pdf_url,
        "whatsappStatus": "ready",
    }
    print(json.dumps(output_payload))


if __name__ == "__main__":
    if len(sys.argv) < 5:
        print("Usage: python grade_paper.py <student_pdf> <key_json> <out_dir> <url_prefix>")
        sys.exit(1)
    grade_submission(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4])

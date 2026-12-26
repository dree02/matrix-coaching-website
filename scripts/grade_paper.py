import os
import sys
import json
import re
import time
import math
import shutil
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

sys.path.insert(0, os.path.dirname(__file__))
from model_selector import get_schedule

BLACKLISTED_PHONES = {"9212355118", "9212355119"}


def normalize_indian_phone(raw):
    """Normalize a handwritten mobile number to '+91 XXXXXXXXXX' or '' if invalid/blacklisted."""
    digits = re.sub(r"\D", "", str(raw or ""))
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if not re.fullmatch(r"[6-9]\d{9}", digits):
        return ""
    if digits in BLACKLISTED_PHONES:
        return ""
    return f"+91 {digits}"

_key_lock = threading.Lock()
_key_cycle = None
_all_keys = []
_key_cooldown = {}
_model_cooldown = {}


def init_key_cycle():
    global _key_cycle, _all_keys
    keys_file = os.path.join(os.path.dirname(__file__), "api_keys.txt")
    with open(keys_file, "r") as f:
        keys = [line.strip() for line in f if line.strip()]
    _all_keys = keys
    _key_cycle = itertools.cycle(keys)
    return len(keys)


def next_api_key(model_name=""):
    now = time.time()
    with _key_lock:
        for _ in range(max(1, len(_all_keys))):
            k = next(_key_cycle)
            if _key_cooldown.get((model_name, k), 0) <= now and _key_cooldown.get(k, 0) <= now:
                return k
        return next(_key_cycle)


def mark_key_cooldown(model_name, api_key, seconds=180.0):
    with _key_lock:
        _key_cooldown[(model_name, api_key)] = time.time() + seconds


def load_guidelines():
    g_path = os.path.join(os.path.dirname(__file__), "grading_guidelines.md")
    if os.path.exists(g_path):
        with open(g_path, "r") as f:
            return f.read().strip()
    return ""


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


def call_gemini_vision(parts, max_attempts=7, temp=0.1, fast_mode=False):
    """Call Gemini vision models with fast key rotation, retry visibility, and model fallback."""
    last_err = None
    if fast_mode:
        timeout_ms = 20000
    else:
        timeout_ms = 35000
    http_opts = types.HttpOptions(
        timeout=timeout_ms,
        retry_options=types.HttpRetryOptions(attempts=1),
    )
    seed_key = next_api_key("model-discovery")
    schedule = get_schedule(seed_key, fast_mode=fast_mode)
    # Try live schedule first; if all cooled down, fall back to full list without skipping
    active_schedule = [(m, t) for m, t in schedule if _model_cooldown.get(m, 0) <= time.time()]
    if not active_schedule:
        active_schedule = schedule
    for model_name, tries in active_schedule:
        for attempt_idx in range(tries):
            api_key = next_api_key(model_name)
            client = genai.Client(api_key=api_key, http_options=http_opts)
            try:
                cfg = None if "3.5-flash-lite" in model_name else types.GenerateContentConfig(temperature=temp)
                resp = client.models.generate_content(
                    model=model_name,
                    contents=parts,
                    config=cfg,
                )
                parsed = parse_json_safe(resp.text)
                if parsed is not None:
                    return parsed
                last_err = f"Invalid JSON from {model_name}: {(resp.text or '')[:150]}"
                sys.stderr.write(f"   [retry] {last_err[:100]}\n")
            except Exception as e:
                err_str = str(e)[:120]
                last_err = f"{model_name} (key ...{api_key[-4:]}): {err_str}"
                sys.stderr.write(f"   [retry] {last_err}\n")
                if "429" in err_str:
                    mark_key_cooldown(model_name, api_key, 300.0)
                    time.sleep(0.3)
                elif "404" in err_str:
                    with _key_lock:
                        _model_cooldown[model_name] = time.time() + 3600.0
                    break
                elif "503" in err_str or "504" in err_str or "timed out" in err_str.lower():
                    with _key_lock:
                        _model_cooldown[model_name] = time.time() + 600.0
                    break
                else:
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

Check every single page carefully (ignore outer paper aspect ratio, look only at handwriting & ruled lines!).
Return ONLY JSON:
{{"rotations": {{{', '.join(f'"{n}": 270' for n in page_nums)}}}}}
"""
        res = call_gemini_vision([make_image_part(grid_path), prompt], fast_mode=True)
        return res.get("rotations", {})

    with ThreadPoolExecutor(max_workers=4) as ex:
        futures = [
            ex.submit(process_grid, s, raw_paths[s : s + batch_size])
            for s in range(0, len(raw_paths), batch_size)
        ]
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
            im = im.rotate(360 - cw_deg, expand=True)
        im.save(out_fp, quality=88)
        upright_paths.append(out_fp)
    return upright_paths


def _run_index_pass(upright_paths, valid_questions):
    """Single full indexing pass across overlapping 5-page chunks."""
    chunk_size = 5
    stride = 4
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
            'Also read Page 1 header carefully for "student_name" (include surname if written, e.g. "Satakshi Jaitly") '
            'and "phone_number" (10-digit handwritten student/parent WhatsApp mobile formatted as "+91 XXXXXXXXXX", or "" if not handwritten). '
            'NEVER copy Matrix Academy printed letterhead numbers (9212355118, 9212355119).'
            if is_first
            else 'Leave "student_name" and "phone_number" empty.'
        )
        prompt = f"""You are indexing a student's handwritten exam answer sheets.
The attached images are Pages {page_labels} in exact order.
Valid question numbers for this test: [{q_list_str}].

{meta_instr}

For EACH page in {page_labels}, list EVERY question number whose solution starts, appears, or continues on that page.
CRITICAL RULES:
- Scan EVERY area of each page carefully: top-left corner right under the header, left margin, middle-right column, top-right corner, and bottom!
- Students often write 2 columns of MCQs on a page (e.g., Q14, Q16, Q17, Q18 on left AND Q19, Q20 on right). Do NOT miss any question at the top margin or in the right half!
- If a page begins mid-solution continuing a question from the previous page in this batch, include that question number on this page too.
- If a question number is circled/written with ONLY blank lines below it (no solution), mark "blank": true.
- Ignore crossed-out false starts if the student rewrote the question elsewhere, unless only crossed-out work exists.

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
        return s, call_gemini_vision(parts, fast_mode=True)

    student_name = "Student"
    phone_number = ""
    q_to_pages = {q: set() for q in valid_questions}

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
                    if q_id in q_to_pages and not bool(item.get("blank", False)):
                        q_to_pages[q_id].add(p_num - 1)

    return student_name, phone_number, q_to_pages


def _resolve_phone_consensus(phone1, phone2, first_page_path):
    """Validate 10-digit Indian mobile and enforce dual-pass consensus (with Page-1 tie-break on mismatch)."""
    p1 = normalize_indian_phone(phone1)
    p2 = normalize_indian_phone(phone2)
    if p1 and p2:
        if p1 == p2:
            return p1, "verified"
    elif not p1 and not p2:
        return "", "missing"

    # Run a dedicated Page-1 phone tie-breaker if passes disagreed or only one pass captured digits
    tie_prompt = (
        "Look ONLY at the handwritten student/parent phone/WhatsApp number on this Page 1 sheet. "
        "NEVER return Matrix Academy printed letterhead numbers (9212355118 or 9212355119). "
        'Return ONLY JSON: {"phone_number": "10 digits or empty string if none handwritten"}'
    )
    p3 = ""
    try:
        res3 = call_gemini_vision([make_image_part(first_page_path), tie_prompt], fast_mode=True)
        p3 = normalize_indian_phone(res3.get("phone_number", ""))
    except Exception:
        pass

    votes = [p for p in (p1, p2, p3) if p]
    if not votes:
        return "", "missing"
    counts = {p: votes.count(p) for p in set(votes)}
    best_phone, best_count = max(counts.items(), key=lambda x: x[1])
    if best_count >= 2:
        return best_phone, "verified"
    return best_phone, "mismatch"


def index_pages_and_metadata(upright_paths, valid_questions):
    """Run two sequential indexing passes (4 workers each) and bridge numerical gaps."""
    name1, phone1, map1 = _run_index_pass(upright_paths, valid_questions)
    name2, phone2, map2 = _run_index_pass(upright_paths, valid_questions)

    student_name = name1 if len(name1) >= len(name2) and name1 != "Student" else name2
    phone_number, phone_status = _resolve_phone_consensus(phone1, phone2, upright_paths[0])

    # Union of non-blank pages across both independent indexing passes
    q_to_pages = {q: sorted(map1[q] | map2[q]) for q in valid_questions}

    # Continuation safety: for any subjective question (>=2 marks, i.e. q > 20) mapped to page p,
    # include p+1 if p is the last page of that question and p+1 exists, so unnumbered top-of-next-page work is never missed.
    num_pages = len(upright_paths)
    for q in valid_questions:
        try:
            q_int = int(q)
        except ValueError:
            q_int = 0
        if q_int > 20 and q_to_pages[q]:
            last_p = q_to_pages[q][-1]
            if last_p + 1 < num_pages and (last_p + 1) not in q_to_pages[q]:
                q_to_pages[q].append(last_p + 1)

    # Gap-safety check: if any question is still unmapped, attach pages of immediate neighbors
    # (and trailing pages for late Section E questions) so the grading pass never misses tail pages.
    unmapped_qs = [q for q in valid_questions if not q_to_pages[q]]
    neighbor_checked = set()
    for idx, q in enumerate(valid_questions):
        if q in unmapped_qs:
            candidate_pages = set()
            for offset in (-2, -1, 1, 2):
                ni = idx + offset
                if 0 <= ni < len(valid_questions):
                    candidate_pages.update(q_to_pages[valid_questions[ni]])
            try:
                q_num_i = int(q)
            except ValueError:
                q_num_i = 0
            if q_num_i >= 35 and num_pages >= 2:
                candidate_pages.update([num_pages - 2, num_pages - 1])
            if candidate_pages:
                q_to_pages[q] = sorted(candidate_pages)
                neighbor_checked.add(q)

    return student_name, phone_number, phone_status, q_to_pages, neighbor_checked


def grade_question_batch(batch_items, page_indices, upright_paths, guidelines_text, prior_disagreement=None):
    """Grade a small batch of questions strictly using mapped page images + calibration guidelines."""
    parts = [make_image_part(upright_paths[idx]) for idx in page_indices]
    page_nums = [idx + 1 for idx in page_indices]
    key_json = json.dumps(batch_items, indent=2)
    q_ids = [str(item["question"]) for item in batch_items]

    disagreement_note = ""
    if prior_disagreement:
        disagreement_note = f"""
IMPORTANT RE-VERIFICATION NOTICE:
Previous checks produced inconsistent scores on {list(prior_disagreement.keys())}.
Do NOT compromise or average previous runs! Re-read EVERY handwritten line on the images from scratch, check whether any subpart is incomplete/wrong/nonsense, and grade strictly by the Official Marking Scheme!
"""

    prompt = f"""You are a strict, accurate CBSE Class 10 Mathematics examiner grading ONLY questions {q_ids}.
The attached images are Pages {page_nums} of the student's answer sheet (upright).

Official Marking Scheme for these questions ONLY:
{key_json}

CALIBRATION GUIDELINES & PAST MISSES TO AVOID:
{guidelines_text}
{disagreement_note}

STRICT GRADING RULES:
1. Read the student's ACTUAL handwritten work and final answer/option on the attached pages carefully. Check BOTH left and right halves of crowded pages!
2. If a question in {q_ids} is genuinely NOT solved on any of the attached pages (or only has a circled number with blank space), award "0/<total>" with Reason "Not attempted / left blank by student."
   - STRICT QUESTION-TOPIC MATCH: NEVER grade a different question's solution (e.g., do NOT grade Q33's `3600*sqrt(3)` / `240 m/s` solution as Q35 OR Q38!). Every grade must strictly match the exact question problem in the Official Marking Scheme; if that problem's work is missing, award "0/<total>".
   - SLASHED / CROSSED-OUT WORK: Lines/blocks crossed out with big slashes (e.g. Q36 `S(3000 - 450)` diagonal slash) are VOID (`0` marks).
   - OR CHOICE CAP: Never add BOTH `(iii)` and `(iv)` together! Only credit max `2` marks total for `(iii)` OR `(iv)` (e.g. `(i) 1 + (ii) 1 + (iii/iv) 2 = 4`, NEVER `1 + 2 + 2 = 5/4`).
3. For 1-mark MCQs / Assertion-Reason:
   - Award "1/1" ONLY if the student wrote/selected the exact right option or exact right final answer.
   - If the student selected the wrong option or got the wrong value, award "0/1" and state what option/value the student wrote vs expected.
4. For subjective & case-study questions (2, 3, 4, 5 marks):
   - Check EVERY intermediate algebraic line, trig ratio (`tan 60° = √3`, `tan 30° = 1/√3`), and coefficient carefully (e.g. `(1/2)*4*(6+x) = 12 + 2x`, NOT `12 + x`). Copy any boxed/final values literally verbatim (`x = 7, y = 2`) before checking correctness!
   - For "Prove that LHS = RHS" questions: literally verify the student's LAST derived expression before "H.P."/"Hence proved" equals the exact target RHS (e.g., if student ended with `sec θ - tan θ` instead of `1 / (sec θ - tan θ)` or wrongly inverted `LHS` to `1/LHS`, deduct 0.5-1 mark!).
   - For internal "OR" choices: evaluate whichever choice the student attempted (if both attempted, award marks for the better valid attempt).
   - Check that all cases/subparts are answered (e.g. both 24 and 42; both (18, 12) and (18, -12)).
   - Check addition so subpart scores sum accurately to "earned/total".
   - ANTI-HALLUCINATION RULE: In "observed_work", copy ONLY what is literally handwritten in the attached images! NEVER autocomplete or invent steps/answers from the marking scheme (e.g., do NOT claim "student solved x = 7 / S10 = 3750 / k = 1" if the student's handwriting actually stopped earlier or wrote a different number!).
5. Output a grade object for EVERY question in {q_ids}. Format Question as "Q<num>" and Score as "<earned>/<total>".
   FIRST write "observed_work" transcribing the student's exact key steps, option letter, and literal final line, THEN write "Reason" (computing exact subpart sum), and LAST write "Score" matching "Reason".
   Use plain readable text (avoid raw LaTeX $ delimiters in Reason).

Return ONLY JSON:
{{
  "grades": [
    {{
      "Question": "Q1",
      "observed_work": "Student wrote sin^2(theta)*(1+tan^2)+1/... = 2sin^2(theta) and selected Option (A).",
      "Reason": "Incorrect simplification and wrong option selected. Student derived 2sin^2(theta) (Option A), whereas the correct answer is (B) 1.",
      "Score": "0/1"
    }}
  ]
}}
"""
    parts.append(prompt)
    res = call_gemini_vision(parts)
    return res.get("grades", [])


def build_batches(items, q_to_pages):
    batches = []
    curr_items = []
    curr_pages = set()
    for item in items:
        q = str(item["question"])
        q_pages = set(q_to_pages[q])
        max_q = 5 if int(item["total_marks"]) == 1 else 2
        if curr_items and (len(curr_items) >= max_q or len(curr_pages | q_pages) > 6):
            batches.append((curr_items, sorted(curr_pages)))
            curr_items = []
            curr_pages = set()
        curr_items.append(item)
        curr_pages |= q_pages
    if curr_items:
        batches.append((curr_items, sorted(curr_pages)))
    return batches


def run_grading_pass(items_to_grade, q_to_pages, upright_paths, key_by_q, guidelines_text, disagreements=None):
    batches = build_batches(items_to_grade, q_to_pages)
    results = {}
    with ThreadPoolExecutor(max_workers=4) as ex:
        futures = []
        for b_items, b_pages in batches:
            sub_disagree = None
            if disagreements:
                sub_disagree = {
                    f"Q{it['question']}": disagreements[str(it["question"])]
                    for it in b_items
                    if str(it["question"]) in disagreements
                } or None
            futures.append(
                ex.submit(grade_question_batch, b_items, b_pages, upright_paths, guidelines_text, sub_disagree)
            )
        for fut in as_completed(futures):
            for g in fut.result():
                q_num = re.sub(r"[^0-9]", "", str(g.get("Question", "")))
                if q_num in key_by_q:
                    results[q_num] = {
                        "Question": f"Q{q_num}",
                        "observed_work": str(g.get("observed_work", "")),
                        "Score": str(g.get("Score", f"0/{key_by_q[q_num]['total_marks']}")).strip(),
                        "Reason": str(g.get("Reason", "")).strip(),
                    }
    return results


def normalize_score(score_str, total_m):
    if "/" in str(score_str):
        try:
            e_val = float(str(score_str).split("/")[0].strip())
            e_val = min(max(0.0, e_val), float(total_m))
            e_val = round(e_val * 2.0) / 2.0
            e_str = f"{int(e_val)}" if e_val.is_integer() else f"{e_val:.1f}".rstrip("0").rstrip(".")
            t_int = int(total_m) if float(total_m).is_integer() else total_m
            return f"{e_str}/{t_int}", e_val
        except ValueError:
            pass
    t_int = int(total_m) if float(total_m).is_integer() else total_m
    return f"0/{t_int}", 0.0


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
    guidelines_text = load_guidelines()

    with open(key_path, "r") as f:
        answer_key = json.load(f)

    valid_questions = [str(item["question"]) for item in answer_key]
    key_by_q = {str(item["question"]): item for item in answer_key}

    work_dir = os.path.join(out_dir, f"_work_{int(time.time())}_{os.getpid()}")
    try:
        _grade_with_workdir(pdf_path, work_dir, out_dir, url_prefix, valid_questions, key_by_q, guidelines_text)
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def _grade_with_workdir(pdf_path, work_dir, out_dir, url_prefix, valid_questions, key_by_q, guidelines_text):
    sys.stderr.write("1. Rendering PDF pages...\n")
    raw_paths = render_pdf_pages(pdf_path, work_dir)

    sys.stderr.write(f"2. Auto-orienting {len(raw_paths)} pages...\n")
    upright_paths = detect_and_fix_orientation(raw_paths, work_dir)

    sys.stderr.write("3. Dual-pass indexing questions & checking neighbor gaps...\n")
    student_name, phone, phone_status, q_to_pages, neighbor_checked = index_pages_and_metadata(upright_paths, valid_questions)
    sys.stderr.write(f"   Student: {student_name}, phone: {phone or 'none'} ({phone_status}), mapped {len(valid_questions) - len(neighbor_checked)} direct + {len(neighbor_checked)} neighbor-verified\n")

    # Questions with mapped pages (direct or neighbor-verified)
    base_grades = {}
    items_to_grade = []
    for q in valid_questions:
        total_m = key_by_q[q]["total_marks"]
        if not q_to_pages[q]:
            base_grades[q] = {
                "Question": f"Q{q}",
                "observed_work": "No pages mapped.",
                "Score": f"0/{total_m}",
                "Reason": "Not attempted / left blank by student.",
            }
        else:
            items_to_grade.append(key_by_q[q])

    # Run 1
    sys.stderr.write(f"4. Verification Run 1 ({len(items_to_grade)} questions)...\n")
    run_prev = dict(base_grades)
    run_prev.update(run_grading_pass(items_to_grade, q_to_pages, upright_paths, key_by_q, guidelines_text))

    # Run 2 (full independent second check)
    sys.stderr.write(f"5. Verification Run 2 (full double-check of all {len(items_to_grade)} questions)...\n")
    run_curr = dict(base_grades)
    run_curr.update(run_grading_pass(items_to_grade, q_to_pages, upright_paths, key_by_q, guidelines_text))

    run_history = []
    for r_idx, r_map in enumerate([run_prev, run_curr], start=1):
        run_history.append({
            "run": r_idx,
            "scores": {q: normalize_score(r_map[q]["Score"], key_by_q[q]["total_marks"])[0] for q in valid_questions if q in r_map}
        })

    # Check if 2 consecutive runs match on every single question; resolve any disagreements until 2 consecutive runs match
    max_rounds = 8
    round_num = 2
    converged = False
    while round_num <= max_rounds:
        disagreed_qs = []
        disagreement_details = {}
        for q in valid_questions:
            s_prev, v_prev = normalize_score(run_prev.get(q, {}).get("Score", "0"), key_by_q[q]["total_marks"])
            s_curr, v_curr = normalize_score(run_curr.get(q, {}).get("Score", "0"), key_by_q[q]["total_marks"])
            curr_reason = run_curr.get(q, {}).get("Reason", "")
            curr_obs = run_curr.get(q, {}).get("observed_work", "")
            rl = curr_reason.lower()
            tl = rl + " " + curr_obs.lower()
            extra_flag = None
            if int(q) <= 20 and v_curr == 1.0 and any(w in rl for w in ["incorrect option", "incorrect answer", "wrong option", "not attempted", "left blank"]):
                extra_flag = "MCQ Score=1 contradicts Reason saying incorrect/blank."
            elif q in ("36", "37", "38"):
                pts = re.findall(r"\b([012](?:\.5)?)/([12])\b", curr_reason)
                if len(pts) == 3:
                    sp = sum(float(a) for a, _ in pts)
                    if sp <= 4.0 and abs(sp - v_curr) > 1e-6:
                        extra_flag = f"Subpart scores {pts} sum to {sp}, NOT {v_curr}."
            if not extra_flag and int(q) > 20 and v_curr >= float(key_by_q[q]["total_marks"]) - 1e-6:
                if any(w in tl for w in ["incorrect formula", "incorrect subtraction", "median formula", "swapped", "incomplete", "864 - 27.72", "3pi*r^2 - pi"]):
                    extra_flag = "Full marks contradicts flaw described in Reason/observed_work."
            if s_prev != s_curr or extra_flag:
                disagreed_qs.append(q)
                disagreement_details[q] = {
                    "previous_run": {"Score": s_prev, "Reason": run_prev.get(q, {}).get("Reason", "")},
                    "latest_run": {"Score": s_curr, "Reason": curr_reason},
                }
                if extra_flag:
                    disagreement_details[q]["audit_flag"] = extra_flag

        if not disagreed_qs:
            converged = True
            sys.stderr.write(f"   CONVERGED after {round_num} consecutive runs: all {len(valid_questions)} questions match!\n")
            break

        if round_num == max_rounds:
            sys.stderr.write(f"   Reached max rounds ({max_rounds}); remaining differences on {disagreed_qs}\n")
            break

        round_num += 1
        sys.stderr.write(f"6. Disagreement on {disagreed_qs} -> Running tie-breaker check (Run {round_num})...\n")
        retry_items = [key_by_q[q] for q in disagreed_qs]
        resolved = run_grading_pass(
            retry_items, q_to_pages, upright_paths, key_by_q, guidelines_text, disagreements=disagreement_details
        )
        run_prev = dict(run_curr)
        run_curr = dict(run_curr)
        run_curr.update(resolved)
        run_history.append({
            "run": round_num,
            "rechecked": disagreed_qs,
            "scores": {q: normalize_score(run_curr[q]["Score"], key_by_q[q]["total_marks"])[0] for q in disagreed_qs if q in run_curr}
        })

    ordered_grades = []
    earned_total = 0.0
    possible_total = 0.0
    for q in valid_questions:
        total_m = float(key_by_q[q]["total_marks"])
        possible_total += total_m
        g = run_curr.get(
            q,
            {
                "Question": f"Q{q}",
                "observed_work": "",
                "Score": f"0/{key_by_q[q]['total_marks']}",
                "Reason": "Not graded / missing.",
            },
        )
        norm_score, e_val = normalize_score(g.get("Score", "0"), total_m)
        earned_total += e_val
        ordered_grades.append({
            "Question": f"Q{q}",
            "Score": norm_score,
            "Reason": str(g.get("Reason", "")).strip(),
            "observed_work": str(g.get("observed_work", "")).strip(),
        })

    earned_str = f"{int(earned_total)}" if earned_total.is_integer() else f"{earned_total:.1f}".rstrip("0").rstrip(".")
    possible_str = f"{int(possible_total)}" if possible_total.is_integer() else f"{possible_total}"
    total_score_str = f"{earned_str}/{possible_str}"

    if student_name == "Student":
        fallback = os.path.splitext(os.path.basename(pdf_path))[0]
        student_name = f"Unknown ({fallback})"
    clean_name = re.sub(r"[^a-zA-Z0-9_\- ]", "", student_name).strip().replace(" ", "_") or "Student"
    result_sheets_dir = os.path.join(out_dir, "result_sheets")
    grades_dir = os.path.join(out_dir, "grades")
    os.makedirs(result_sheets_dir, exist_ok=True)
    os.makedirs(grades_dir, exist_ok=True)

    out_filename = f"{clean_name}_Result_Sheet.pdf"
    out_pdf_path = os.path.join(result_sheets_dir, out_filename)
    make_result_sheet(ordered_grades, out_pdf_path, student_name=student_name, total_score=total_score_str)

    out_json_path = os.path.join(grades_dir, f"{clean_name}_grades.json")
    with open(out_json_path, "w") as f:
        json.dump(
            {
                "student_name": student_name,
                "phone": phone,
                "phone_status": phone_status,
                "total_score": total_score_str,
                "converged_two_consecutive_runs": converged,
                "total_runs": round_num,
                "page_map": q_to_pages,
                "run_history": run_history,
                "grades": ordered_grades,
            },
            f,
            indent=2,
        )

    pdf_url = f"{url_prefix.rstrip('/')}/result_sheets/{out_filename}"
    output_payload = {
        "success": True,
        "name": student_name,
        "phone": phone,
        "phoneStatus": phone_status,
        "score": total_score_str,
        "totalMarks": possible_total,
        "pdfUrl": pdf_url,
        "converged": converged,
        "runs": round_num,
        "whatsappStatus": "ready" if phone else "missing_phone",
    }
    print(json.dumps(output_payload))


if __name__ == "__main__":
    if len(sys.argv) < 5:
        print("Usage: python grade_paper.py <student_pdf> <key_json> <out_dir> <url_prefix>")
        sys.exit(1)
    grade_submission(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4])

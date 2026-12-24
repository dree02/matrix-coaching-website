import json
import os
import sys
import time
from google import genai
from google.genai import types

sys.path.insert(0, os.path.dirname(__file__))
from generate_key import get_api_key_cycle, make_answer_key_pdf

MODELS_PRIORITY = [
    "gemini-3.1-flash-lite",
    "gemini-3.1-flash-lite-preview",
    "gemini-3-flash-preview",
    "gemini-flash-lite-latest",
]


def _validate_key(data):
    if not isinstance(data, list) or not data:
        raise ValueError("Refined answer key must be a non-empty JSON array")
    cleaned = []
    for item in data:
        if not isinstance(item, dict):
            raise ValueError("Each answer key entry must be an object")
        q = str(item.get("question", "")).strip()
        ans = str(item.get("correct_answer", "")).strip()
        pts = item.get("marking_points", [])
        if isinstance(pts, str):
            pts = [pts] if pts.strip() else []
        if not isinstance(pts, list):
            pts = [str(pts)]
        marks = float(item.get("total_marks", 0))
        marks_out = int(marks) if marks.is_integer() else round(marks, 2)
        cleaned.append(
            {
                "question": q,
                "correct_answer": ans,
                "marking_points": [str(p).strip() for p in pts if str(p).strip()],
                "total_marks": marks_out,
            }
        )
    return cleaned


def refine_key(key_json_path, out_pdf_path, instruction):
    with open(key_json_path, "r") as f:
        current_key = json.load(f)

    prompt = f"""You are an expert mathematics teacher updating an exam marking scheme JSON.

Current answer key JSON:
{json.dumps(current_key, indent=2)}

Teacher instruction:
{instruction}

Apply ONLY the requested changes cleanly (keep all other questions identical).
Return ONLY the full updated JSON array with exact schema per item:
[
  {{
    "question": "1",
    "correct_answer": "Final correct answer or proof conclusion",
    "marking_points": ["Point 1 for 1 mark", "Point 2 for 1 mark"],
    "total_marks": 2
  }}
]
No extra text or markdown fences.
"""

    api_key_cycle = get_api_key_cycle()
    last_err = None

    for attempt in range(7):
        api_key = next(api_key_cycle)
        try:
            client = genai.Client(api_key=api_key)
        except Exception as e:
            last_err = e
            continue

        for model_name in MODELS_PRIORITY:
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=[prompt],
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.1,
                    ),
                )
                updated = _validate_key(json.loads(response.text))
                with open(key_json_path, "w") as f:
                    json.dump(updated, f, indent=2)
                make_answer_key_pdf(updated, out_pdf_path)
                print(
                    json.dumps(
                        {"success": True, "count": len(updated), "model": model_name}
                    )
                )
                return
            except Exception as err:
                last_err = err
                sys.stderr.write(f"Model {model_name} failed (key ...{api_key[-4:]}): {err}\n")
                if "429" in str(err):
                    break
                time.sleep(1)

    print(json.dumps({"success": False, "error": f"Refinement failed: {last_err}"}))
    sys.exit(1)


if __name__ == "__main__":
    if len(sys.argv) < 4:
        print("Usage: python refine_key.py <key_json> <out_pdf> <instruction>")
        sys.exit(1)
    refine_key(sys.argv[1], sys.argv[2], sys.argv[3])

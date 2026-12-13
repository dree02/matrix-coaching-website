# AI Grader Calibration & Known Misses Log

This document is loaded automatically by `grade_paper.py` on every grading run so the AI checker never repeats previously observed mistakes. Append new entries whenever an audit catches a miss.

## Critical Checking Rules (Learned from Real Answer Sheet Audits)

1. **Multi-Column & Top-Margin Questions (Missed Question Index Prevention — e.g. Q14 on crowded MCQ page):**
   - Students frequently pack 5–7 MCQs/Assertion-Reason questions onto one page using BOTH the left side and the right side (top-right, middle-right), or start a question right at the very top ruled line under the header fold.
   - During page indexing, scan **top-left, top-right, middle-left, middle-right, and bottom** of every page. Never miss a question sitting at the top edge or right column (e.g., Q14 on top-left while Q19/Q20 sit on top-right).
   - If a question number (e.g., Q14) falls numerically between two questions mapped on nearby pages (e.g., Q13 on Page 23, Q16 on Page 24), double-check those pages carefully before marking it unattempted.

2. **Blank Circled Question Numbers (e.g. Q25):**
   - If a student writes/circles a question number in the margin (e.g., `(25)`) followed only by blank lines or crossed-out false starts with no real solution, mark it as unattempted (`0 / total_marks`). NEVER invent or award marks for blank space.

3. **Trigonometric & Algebraic "Prove that LHS = RHS" Proofs (e.g. Q28):**
   - Do NOT stop checking just because the student got a valid intermediate step (like `tan θ + sec θ`) and wrote `"H.P."` / `"Hence proved"` at the bottom.
   - Literally read the student's **very last derived expression** and compare it symbol-for-symbol against the required RHS:
     - Example miss caught in audit: Student correctly reached `tan θ + sec θ`, then mistakenly inverted it to `1 / (tan θ + sec θ)`, rationalized, and ended with `= sec θ - tan θ` instead of `= 1 / (sec θ - tan θ)`.
     - Whenever a proof ends with the reciprocal, wrong sign, or different expression from the target RHS (or performs an invalid inversion), you MUST deduct `0.5` to `1` mark (`2/3` or `2.5/3`, NEVER `3/3`).

4. **Silent Algebra Fudging & Diagram Label Swaps (e.g. Q35):**
   - Check EVERY algebraic expansion coefficient line-by-line even when the student's final boxed `x` looks right!
     - Example miss caught in audit: Student wrote `(1/2) * 4 * (6 + x) = 12 + x` (dropped factor of `2` on `x`) and `12 + x + 28 + 16 + x = √((14+x)(8)(6)(x))`, then crossed terms out nonsensically to reach `28 = 4x -> x = 7`. Deduct `1` mark for invalid algebra/fudging.
   - Check diagram labels against the question (`BD = 8, DC = 6` -> `AB = 15 cm, AC = 13 cm`). If the student swapped `AB` and `AC` (`AC = 15 cm, AB = 13 cm`), deduct `0.5` mark.

5. **MCQ Option Letters vs Rough Work (e.g. Q1, Q2, Q11, Q13, Q16, Q19):**
   - Always check the actual final Option Letter (`A/B/C/D`) and final value written by the student — even if intermediate formula lines look right (e.g., Q16 got `Mode = 6t`, `8/6`, then wrote Option `(A) 8:9` -> must get `0/1`!).

6. **Quadratic / Digit Word Problem Completeness (e.g. Q31, Q32):**
   - In Q31 (`y² = 8x`, `y² = 144`): `y = -12` is valid (`(-12)² = 144 = 8 × 18`). Deduct `0.5` mark if student wrongly rejects `-12`.
   - In Q32 ("digits differ by 2"): requires BOTH `x - y = 2` and `y - x = 2` (numbers `24` and `42`). Deduct `1` to `1.5` marks if one case is omitted.

7. **Case-Study Subparts & Wrong Geometric Formulas (e.g. Q36, Q37):**
   - Read exact formula requested: e.g. Q37(i) asks for **base area** of cube (`a² = 144 cm²`), NOT total surface area (`6a² = 864 cm²`) -> `0/1` for Q37(i).
   - For internal `OR` subparts (`(iii)` OR `(iv)`), if the student attempts both, award full marks for the better valid attempt.
   - If a later subpart `(ii)` depends directly on a wrong value from `(i)` (e.g., `1500 - 550 = 950` instead of `3750 - 550 = 3200`), verify strict CBSE marking (`0/1` when completely wrong arithmetic/formula carried from `(i)`).
   - Never award marks for an incomplete case study subpart where the student only writes `a_n = 4n - 10`, lists `a1, a2, a3`, and stops without computing `S_16` (`0.5/2` max for partial setup, NEVER `2/2` or `4/4`).

8. **Next-Page Unnumbered Continuations & Nonsense Proofs (e.g. Radhika Q27/Q30, Rohit Q29):**
   - Students frequently finish a question on the top half of the next page without repeating the question number (e.g. Q27 roots on Page 10, sum/product verification on top of Page 11). Always inspect the continuation page when evaluating the last question of a page.
   - For geometry/mensuration proofs (Q29, Q30), verify the actual equations written (e.g. do NOT award `3/3` if the student writes `AB = PQ given, ∠ABD = 90° By BPT` or uses `θ/360 * πr² = 77/720` for Q29). Score strictly for valid mathematical statements only (`0/3` to `1/3`).

9. **Deterministic Partial-Credit Anchors for Failed Proofs / Trigonometry (prevents oscillation):**
   - For Q28 (`Prove that (sin θ - cos θ + 1)/(sin θ + cos θ - 1) = 1/(sec θ - tan θ)`): if the student divides by `sin θ` instead of `cos θ` (getting `1 - cot θ + cosec θ`), gets stuck, and never proves RHS, award strictly **`0.5/3`** (for valid trig conversion attempt, no rubric milestones completed).
   - For Q33 (5 marks height & distance): if the student draws a correct figure with `h = 3600√3` and angles `60°, 30°`, writes `tan 60° = √3, tan 30° = 1/√3`, but sets up wrong fractions (`√3/x = 3600√3/30` or `x = 1/120`), award strictly **`1/5`** (1 mark for diagram, 0 for broken ratios/calculations).

## Audit History
- **2026-12-13 (`Satakshi Jaitly` - Full Syllabus Test 3):**
  - Run 1 (old `grade_paper.py` w/ `flash-lite`, raw sideways PDF): `79/80` — failed badly (missed Q1, Q11, Q13, Q15, Q16, Q19, Q25 blank, Q35, Q36, Q37).
  - Run 2 (upright + focused batches): `64.5/80` — caught Q1–Q25, Q31, Q32, Q35, Q36, Q37; missed Q28 final-step reciprocal slip (`3/3` instead of `2–2.5/3`).
  - Run 3 (`observed_work` verification): `63.5/80` — caught Q35 cleanly (`3.5/5`), but indexer dropped Q14 on top-left of Page 24 (`0/1` instead of `1/1`) and still gave `3/3` on Q28.
  - Fix applied: Added dual-pass indexing + neighbor gap-check (prevents Q14 drop), explicit proof final-expression check (catches Q28), and automatic 2-consecutive-run consensus loop across every question.
- **2026-12-13 (Batch 2 — 7 PDFs audit):**
  - Caught Q27 continuation cut-off on Radhika Page 11, Q30 nonsense proof (`AB=PQ given`), Rohit Q29 wrong formula (`77/720` scored `3/3` in Run 4), Akshit Q36 incomplete `(iii)` oscillation, and unnamed Page 1 on `student_scan_5.pdf`.
  - Fix applied: Auto-include next page (`p+1`) for last subjective question on page `p`, remove anchoring bias in tie-breaker prompt, increase `max_rounds` to 8 so all papers converge on 2 consecutive runs, and fall back to source PDF filename when student name is unwritten.

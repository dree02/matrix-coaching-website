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
   - If a later subpart `(ii)` depends directly on a wrong value from `(i)` (e.g., `1500 - 550 = 950` or `600 - 550 = 50` instead of `3750 - 550 = 3200`), verify strict CBSE marking (`0/1` with NO error-carried-forward half-mark when `(i)` used the wrong formula).
   - If the student writes ONLY the generic formula `Sn = n/2[2a+(n-1)d]` in Q36(iii) without finding `a, d` or substituting values, award strictly `0/2` (`0/4` total if `(i)` and `(ii)` are also wrong). Never award marks for an incomplete subpart where the student only lists `a1, a2, a3` and stops without computing `S_16` (`0.5/2` max for partial setup, NEVER `2/2` or `4/4`).

8. **Next-Page Unnumbered Continuations & Nonsense Proofs (e.g. Radhika Q27/Q30, Rohit Q29):**
   - Students frequently finish a question on the top half of the next page without repeating the question number (e.g. Q27 roots on Page 10, sum/product verification on top of Page 11). Always inspect the continuation page when evaluating the last question of a page.
   - For geometry/mensuration proofs (Q29, Q30), verify the actual equations written (e.g. do NOT award `3/3` if the student writes `AB = PQ given, ∠ABD = 90° By BPT` or uses `θ/360 * πr² = 77/720` for Q29). Score strictly for valid mathematical statements only (`0/3` to `1/3`).

9. **Deterministic Partial-Credit Anchors for Failed Proofs / Trigonometry (prevents oscillation):**
   - For Q28 (`Prove that (sin θ - cos θ + 1)/(sin θ + cos θ - 1) = 1/(sec θ - tan θ)`): if the student divides by `sin θ` instead of `cos θ` (getting `1 - cot θ + cosec θ`), gets stuck, and never proves RHS, award strictly **`0.5/3`** (for valid trig conversion attempt, no rubric milestones completed).
   - For Q33 (5 marks height & distance): if the student draws a correct figure with `h = 3600√3` and angles `60°, 30°`, writes `tan 60° = √3, tan 30° = 1/√3`, but sets up wrong fractions (`√3/x = 3600√3/30` or `x = 1/120`), OR swaps/inverts trig values (`tan 60° = 1/√3` and `tan 30° = √3`) to fudge `10800 - 3600 = 7200` and `240 m/s`, award strictly **`1/5`** (1 mark for diagram, 0 for broken/swapped ratios and fudged calculations).

10. **Q26 (`√2 + √3` Irrationality Proof):**
    - The question explicitly gives `√6` is irrational and requires squaring `√2 + √3 = p/q` to isolate `√6`. If the student instead proves `√2` is irrational and then claims *"sum of two irrationals is always irrational"* (which is mathematically false), award strictly **`1/3`** (1 mark for `√2` irrational proof attempt, 0 for invalid sum claim).

11. **Q34 OR (`15-20..50-55` Teacher-Student Ratio — Mode & Mean):**
    - Remember Q34 has an **`OR`** choice (`Classes 15-20 to 50-55, fi = 3, 8, 9, 10, 3, 0, 0, 2`, total `35`, `Mode = 30.63`, `Mean = 29.2`)! NEVER give `0/5` claiming "student didn't solve missing frequencies `f1, f2`" when the student attempted the `OR` option!
    - Split 5 marks cleanly: Mode (`2.5M`: modal class `30-35`, formula, `30.62` or `30.63`), Mean (`2M`: `xi`, `Σfi xi`, `Mean = 29.2`), Interpretation (`0.5M`). If student correctly calculates `Mode = 30.62/30.63` and builds a partial `xi`/`fi xi` table without finishing Mean/interpretation, award strictly **`3/5`**.

12. **Case-Study / Subpart Arithmetic Sum & Scratched-Out Work (Q36–Q38):**
    - Always check your own subpart arithmetic before outputting `Score`: `Score` MUST equal the exact sum of marks awarded to `(i) + (ii) + (iii)/(iv)`. Examples:
      - Q36: `(i) 0/1 + (ii) 0/1 + (iii) 2/2 = 2/4` (NEVER write `3/4`!).
      - Q38: `(i) 1/1 + (ii) 1/1 + (iii) 0/2 = 2/4` (NEVER write `3/4`!).
    - For Q38 `(iii)` (`2 marks`, shadow of tower = `60 m` via sun ratio `20/12 = 5/3`): if the student only writes a crossed-out/scratched expression like `(100 / 1.67)` without computing `60 m`, award strictly **`0/2`** (leaving `(i) 1/1 + (ii) 1/1 + (iii) 0/2 = 2/4`).

## Audit History
- **2026-12-13 (`Satakshi Jaitly` - Full Syllabus Test 3):**
  - Run 1 (old `grade_paper.py` w/ `flash-lite`, raw sideways PDF): `79/80` — failed badly (missed Q1, Q11, Q13, Q15, Q16, Q19, Q25 blank, Q35, Q36, Q37).
  - Run 2 (upright + focused batches): `64.5/80` — caught Q1–Q25, Q31, Q32, Q35, Q36, Q37; missed Q28 final-step reciprocal slip (`3/3` instead of `2–2.5/3`).
  - Run 3 (`observed_work` verification): `63.5/80` — caught Q35 cleanly (`3.5/5`), but indexer dropped Q14 on top-left of Page 24 (`0/1` instead of `1/1`) and still gave `3/3` on Q28.
  - Fix applied: Added dual-pass indexing + neighbor gap-check (prevents Q14 drop), explicit proof final-expression check (catches Q28), and automatic 2-consecutive-run consensus loop across every question.
- **2026-12-13 (Batch 2 — 7 PDFs audit):**
  - Caught Q27 continuation cut-off on Radhika Page 11, Q30 nonsense proof (`AB=PQ given`), Rohit Q29 wrong formula (`77/720` scored `3/3` in Run 4), Akshit Q36 incomplete `(iii)` oscillation, and unnamed Page 1 on `student_scan_5.pdf`.
  - Fix applied: Auto-include next page (`p+1`) for last subjective question on page `p`, remove anchoring bias in tie-breaker prompt, increase `max_rounds` to 8 so all papers converge on 2 consecutive runs, and fall back to source PDF filename when student name is unwritten.
- **2026-12-13 (Batch 2 cont. — Scans 9–14):**
  - Caught Q34 `OR` option (`15-20..50-55` Mode & Mean) misgraded on `Shreyank Nagar`, Q26 invalid `"sum of two irrationals"` proof on `Atharv Raghav`, and Q38 subpart sum mismatch (`1 + 1 + 0 = 3/4` instead of `2/4` or `3/4` consistently) + cursive `Atharv` misread.
  - Fix applied: Added Rules 10–12 (`Q26`, `Q34 OR`, `Q36–Q38` subpart sum & scratched work); all 14 sheets converged cleanly across 2 consecutive runs.
- **2026-12-13 (Batch 3 — Scans 15–19):**
  - Caught Q33 swapped trig fudge (`tan 60° = 1/√3`, `tan 30° = √3` -> `240 m/s`) oscillating `1/5..5/5`, Q36 subpart sum slip (`0/1 + 0/1 + 2/2 = 3/4` instead of `2/4`), and incomplete Q22/Q35 hallucination on `Tejas` (`student_scan_15.pdf`); also caught Q35 missing page double-counting Q33 (`+5` marks) and Q37 `(iv)` wrong formula (`1418.4` given `4/4`) on `Ram Arora` (`student_scan_16.pdf`).
  - Fix applied: Added Strict Question-Topic Match rule (never double-count neighbor Q33 as Q35), Reason-before-Score ordering, and explicit anti-hallucination literal-transcription rule.
- **2026-12-13 (Batch 4 — Scans 20–25):**
  - Caught Q38 leaking Q33 (`240 m/s`) & slashed-out Q36 (`0/4`) on `Anvi Aggarwal` (`68 -> 64/80`), Q37 `(iv)` wrong `6a^2 + 2πr^2 = 891.72` & Q31 `+180` sign slip on `Mohd. Ayaan` (`63.5 -> 56/80`), and Q33 oscillation on `Aryan Dhal` (`31.5/80`).
  - Fix applied: Extended topic-match rule to Q38, voided slashed work, capped OR `(iii/iv)` combined max 2 marks, and converged all 25/25 sheets.
- **2026-12-13 (Batch 5 — Scans 26–28):**
  - Caught Q32 (`x+y=66 -> 354/372`) & Q33 (`x=0.34`, swapped `30°/60°`) hallucinations on `Supriya` (`51.5 -> 42/80`), plus daily 429 quota exhaustion on `3.5-flash-lite` (`0/7`).
  - Fix applied: Switched `call_gemini_vision` to per-(model, key) cooldown with `gemini-3-flash-preview` / `gemini-3.1-flash-lite` priority, added Q32 (`354/372`) & Q33 (`0.34`) rules; converged all 28/28 sheets.
- **2026-12-14 (Full 37-Sheet Page-by-Page Visual Audit — Batches 1–6):**
  - Visually inspected all **759 pages** across `student_scan_1.pdf` through `student_scan_37.pdf` and rebuilt all 37 `grades/*.json` and `result_sheets/*.pdf`.
  - Systemic misses corrected across sheets: blank MCQ rows / crossed-out attempts graded from rough margins; fabricated Q30/Q32/Q38 proofs where pages were unattempted or diagram-only; `"median bisects the vertex angle"` invalid AA proofs in Q30 (`1/3`, never `3/3`); Q34 missing-frequency sheets using wrong `ui` sign or fudged `f1=28, f2=24` without solving a second equation; missed valid work outside narrow `page_map` windows (e.g. `Aryan Dhal` Q24–Q27, Q31, Q36, Q37; `Anisha` `"ON LAST PAGE"` Q28).

15. **Full 37-Sheet Visual Audit Calibration Rules:**
    - **MCQs (`Q1–Q20`):** Blank answer rows (`0/1`) NEVER get credit from incomplete/wrong margin rough work; always enforce exact printed option letter `(A/B/C/D)` (`Q12` MUST be `(C) -1, 7`, `Q10` MUST be `(D) -3, 5`, `Q15` MUST be `(C) 36 cm^2`).
    - **Q30 Similarity Proof:** NEVER award `3/3` if the student claims medians `AD, PM` bisect angles (`angle BAD = angle QPM`) or equal `90°` (`angle ADB = angle PMQ = 90°`) to use AA instead of `BC = 2BD, QR = 2QM` + SAS (`1/3` to `2/3` max).
    - **Q26 Irrationality Proof:** Dropping the cross term `+2√6` when squaring (`(√2+√3)^2 = 5`, `0.5/3` max) or multiplying by `√2` to prove `2+√6` irrational without linking back to `√2+√3` (`1/3` max) NEVER earns `3/3`.
    - **Q33 Arithmetic & Units:** Verify `3600 × 3 = 10800 m` and `10800 - 3600 = 7200 m` literally (`11800` / fudged `7200` deducts `1` mark -> `4/5`); wrong unit (`240 km/hr`) deducts `0.5` mark (`4.5/5`).
    - **Unmapped & Back-Page Continuations:** Always check `"ON LAST PAGE"` notes and high-page-number tails (`p26–p30`) so valid solutions (e.g. Q24–Q37) are never zeroed out due to narrow `page_map` spans.

13. **Strict Question-Topic Match & Literal Number Verification:**
    - NEVER treat another question's solution attached via neighbor pages as the target question (e.g., if `page_map["35"]` or `page_map["38"]` includes Q33's `3600√3 / 240 m/s` pages, `Q35` = **`0/5`** and `Q38` = **`0/4`** unless their own exact problems—inscribed circle `r=4` / house-tower shadows `100m, 40m, 60m`—are solved!).
    - In `Q37 (iv)`: NEVER award marks for `TSA(cube) + TSA(hemisphere) - πr^2 = 6a^2 + 3πr^2 - πr^2 = 6a^2 + 2πr^2` (`1418.4 cm^2` or `891.72 cm^2`)! That formula is conceptually WRONG (it uses `3πr^2` instead of CSA `2πr^2`, leaving `+2πr^2` instead of `+πr^2`!), so `(iv)` MUST get **`0/2`** (so `(i) 1/1 + (ii) 1/1 + (iv) 0/2 = 2/4`, NEVER `4/4`!). Also NEVER double-count `(iii)` AND `(iv)` (max `2` marks combined).
    - In `Q35`: if student stops at unsimplified/wrong Heron's expression (e.g. writes `s = 14x` instead of `x + 14`, or multiplies sub-triangle areas as `(8+x) × 14 × (6+x)` instead of adding them, never solving `x = 7`), award strictly **`1/5`** (1 mark for tangent lengths/diagram setup, 0 for broken perimeter & area algebra), NEVER `5/5`.
    - In `Q33`: literally verify `tan 60°` and `tan 30°` ratios written by student (`tan 60° = 1/√3` is WRONG -> strictly `1/5` even if `240 m/s` appears at the end). If diagram swaps `30°`/`60°` and calculation ends with wrong `x = 0.34` (NO `7200 m` / `240 m/s`), award strictly **`1/5`**, NEVER `5/5`. If diagram is right (`1M`) AND `tan 60° = 3600√3 / AB => AB = 3600 m` is right (`1.5M`) before breaking `tan 30° = 7200 / AD -> 360√3 km/hr`, award strictly **`2.5/5`**.
    - In `Q32`: if student writes `x + y = 66` (instead of `11(x+y)=66 -> x+y=6`) and gets `x = 32, y = 34, Number = 354/372`, award strictly **`1.5/5`** (setup + `x-y=2` only).
    - In `Q31`: if student writes `x = 8y` instead of `y^2 = 8x` and gets `7y^2 = 180` / `y^2 = 180/7`, award strictly **`0/3`**, NEVER `3/3`. If student defines `n, y` (`n^2 - y^2 = 180` and `n^2 = 8y`), writes `y^2 - 8y + 180 = 0` (`+180` sign slip) while factoring `(y-18)(y+10)=0`, and concludes `1st no is 12 & 2nd is 18` (omitting `-12`), award strictly **`2/3`**!
    - In `Q23`: literally verify final boxed values (`x = 7, y = 2` is WRONG for both coordinates -> max **`1/2`** for midpoint setup, NEVER `2/2`).
    - In `Q36`: if all subparts (`5(3000 - 450)`) are slashed/crossed out and `36. (i)` below is blank, award strictly **`0/4`**. Do NOT double-count BOTH `(iii)` and `(iv)` (`S_16=384` + `a_13=-26`) to turn `0 + 0 + 2` into `4/4` — `Q36` = `(i) + (ii) + max((iii), (iv))` = **`2/4`** max when `(i)` & `(ii)` got `0`!

14. **Full-Batch Calibration Rules (Post-Audit 1–37):**
    - Use ONLY `0.5`-step scores (NEVER `4.2/5`!). For Q32 missing one case, award strictly **`3.5/5`**.
    - In `Q34` (missing frequencies `f1, f2` with **Mean = 50**): NEVER give `5/5` if student wrongly applies the **Median** formula (`cf = 17+f1`, `f1+f2=42`, `f1 = 7 + 21 = 28` fudge -> award strictly **`1/5`** for class/table setup only!). In `Q34 OR` (Modes & Mean `29.2`): if student computes Mode `30.625` right (`2.5M`) but gets completely wrong Mean `11.031` instead of `29.2`, award strictly **`3/5`** (`2.5 + 0.5`), NEVER `5/5`!
    - In `Q31`: NEVER count Q32's digit problem (`42 and 24`) as Q31! Check if student solved `Q31 OR` (two taps `1/x + 1/(x-10) = 8/75` -> `25 hrs, 15 hrs`) even if mislabelled `Q30 (or)`.
    - In `Q36`: if subpart `(i)` solves `n=11` (`0/1`), `(ii)` writes `550-10=540` (`0/1`), and `(iii)/(iv)` stops at `n=25` without computing `a13=-26`, award strictly **`1/4`**, NEVER `4/4`.
    - In `Q37 (iii/iv)`: if `(i)` base area `a^2 = 144` is missing/blank and `(iii/iv)` stops unfinished with wrong `3πr^2` (`864 - 13.86 + 41.58 = 864 - 27.72`), `(iii/iv)` MUST get `0/2` (total **`1/4`** for `(ii) 2.1` only!).

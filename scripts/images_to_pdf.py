import json
import os
import sys
from PIL import Image, ImageOps


def build_pdf_from_images(out_pdf_path, image_paths, rotations=None):
    if not image_paths:
        raise ValueError("No images provided")
    rotations = rotations or []
    rgb_pages = []
    for idx, img_path in enumerate(image_paths):
        im = Image.open(img_path)
        im = ImageOps.exif_transpose(im)
        cw_deg = int(rotations[idx]) % 360 if idx < len(rotations) else 0
        if cw_deg in (90, 180, 270):
            im = im.rotate(360 - cw_deg, expand=True)
        if im.mode != "RGB":
            im = im.convert("RGB")
        # Cap giant camera dimensions gently so PDFs stay crisp and fast to upload/grade
        if max(im.size) > 2200:
            im.thumbnail((2200, 2200), Image.Resampling.LANCZOS)
        rgb_pages.append(im)

    os.makedirs(os.path.dirname(os.path.abspath(out_pdf_path)), exist_ok=True)
    first, rest = rgb_pages[0], rgb_pages[1:]
    first.save(out_pdf_path, "PDF", resolution=150.0, save_all=True, append_images=rest, quality=85)
    for im in rgb_pages:
        im.close()
    return len(image_paths)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(json.dumps({"success": False, "error": "Usage: images_to_pdf.py <out_pdf> <rotations_json> <img1> ..."}))
        sys.exit(1)
    out_pdf = sys.argv[1]
    try:
        rots = json.loads(sys.argv[2])
        if not isinstance(rots, list):
            rots = []
    except Exception:
        rots = []
    imgs = sys.argv[3:]
    try:
        pages = build_pdf_from_images(out_pdf, imgs, rots)
        print(json.dumps({"success": True, "pages": pages, "outPdf": out_pdf}))
    except Exception as e:
        print(json.dumps({"success": False, "error": str(e)}))
        sys.exit(1)

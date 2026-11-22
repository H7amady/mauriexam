from pathlib import Path
import sys
import fitz

source = Path(sys.argv[1])
target = Path(sys.argv[2])
target.mkdir(parents=True, exist_ok=True)
doc = fitz.open(source)
print(f"{source.name}: {len(doc)} pages")
for i, page in enumerate(doc):
    pix = page.get_pixmap(matrix=fitz.Matrix(1.5, 1.5), alpha=False)
    pix.save(target / f"page-{i+1:02d}.png")
    print(f"rendered page {i+1}")

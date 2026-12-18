"""Build a static, public visual preview without the Flask API."""
from pathlib import Path
import shutil

root = Path(__file__).resolve().parent
out = root / "preview"
out.mkdir(exist_ok=True)
html = (root / "templates/index.html").read_text(encoding="utf-8")
scene = (root / "templates/scene.html").read_text(encoding="utf-8")
html = html.replace("{% include 'scene.html' %}", scene)
html = html.replace("{{ csrf }}", "")
html = html.replace('<script src="/static/app.js" defer></script>', "")
html = html.replace("/static/", "static/")
html = html.replace("/docs/", "docs/")
html = html.replace("<body>", '<body><div style="position:relative;z-index:10000;background:#123b2a;color:white;text-align:center;padding:10px;font:600 14px sans-serif">Visual preview only · Accounts and live data are unavailable</div>')
html = html.replace("</body>", '<script src="preview.js" defer></script></body>')
(out / "index.html").write_text(html, encoding="utf-8")
(out / "static").mkdir(exist_ok=True)
for name in ("site.js", "riverline3d.js", "riverline.css"):
    shutil.copy2(root / "static" / name, out / "static" / name)
(out / "docs").mkdir(exist_ok=True)
for name in ("Project_Report.html", "Data_Dictionary.html", "ERD.png", "Portal_Guide.html"):
    shutil.copy2(root / "docs" / name, out / "docs" / name)
(out / "preview.js").write_text('''document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-signup],#publicLogin').forEach(button => {
    button.addEventListener('click', event => {
      event.preventDefault();
      alert('This is a visual preview. Accounts and database features are available in the local app.');
    });
  });
});
''', encoding="utf-8")

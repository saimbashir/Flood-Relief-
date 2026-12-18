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
html = html.replace("<body>", '<body><div class="demo-banner">Interactive demo with fictional sample activity. Changes are not saved.</div>')
html = html.replace('<button class="btn btn-ghost" id="publicLogin">Sign in</button>', '<div class="demo-header-menu"><button class="btn btn-ghost" id="publicLogin" aria-expanded="false" aria-controls="demoRoleMenu">Explore dashboards ▾</button><div class="demo-role-menu hidden" id="demoRoleMenu"><button data-demo-role="Volunteer">Volunteer</button><button data-demo-role="NGOStaff">NGO relief team</button><button data-demo-role="Family">Family</button><button data-demo-role="Donor">Donor</button><button data-demo-role="Admin">Administrator</button></div></div>')
html = html.replace("</head>", '<link rel="stylesheet" href="demo.css"></head>')
html = html.replace("</body>", '<script src="preview.js" defer></script></body>')
(out / "index.html").write_text(html, encoding="utf-8")
(out / "static").mkdir(exist_ok=True)
for name in ("site.js", "riverline3d.js", "riverline.css"):
    shutil.copy2(root / "static" / name, out / "static" / name)
(out / "docs").mkdir(exist_ok=True)
for name in ("Project_Report.html", "Data_Dictionary.html", "ERD.png", "Portal_Guide.html"):
    shutil.copy2(root / "docs" / name, out / "docs" / name)

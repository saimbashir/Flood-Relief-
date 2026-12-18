# Deploying FloodRelief360

## Vercel: public visual preview

`vercel.json` serves the checked-in `preview/` folder. In Vercel, import the GitHub repository, choose **Other** as the framework, and set the Root Directory to the repository root (the folder containing `vercel.json`). No build command or environment variables are needed for this preview. Deploy, then share its `*.vercel.app` URL with your reviewer in Germany. Future pushes to the production branch trigger new deployments once the Vercel GitHub app has access to the repository.

The preview is an interactive, read-only walkthrough. The header menu opens five fictional role dashboards. Volunteer assignments, NGO reviews and operations, family registration and request screens, donor impact, reports, camps, and sample records can be explored. Forms explain that they do not save changes. Do not use this URL to demonstrate real account creation or saved records.

## Live sign-in and records

The working application is the Flask app in `main.py`, with routes and role checks in `app/`, page templates in `templates/`, and SQL Server access through `pyodbc`. The browser calls same-origin `/api/*` routes and uses session cookies and CSRF tokens. A static Vercel deployment cannot serve these routes or connect to the local SQL Server on your PC.

To demonstrate the complete application remotely:

1. Provision a SQL Server database reachable from a hosted backend. Use a separate demo database with fictional records. Apply the schema and role scripts in `database/` using the documented classroom order. Create only the demo users you intend to share, and replace every published demo password before making the app accessible.
2. Deploy the Flask app on a host that supports Python and installation of Microsoft ODBC Driver 18 for SQL Server. Run it behind HTTPS with a production WSGI server. The host must be able to reach the SQL Server port over a restricted network connection.
3. Set host environment variables `SQL_SERVER`, `SQL_DATABASE`, `ODBC_DRIVER`, `SQL_TRUSTED_CONNECTION=no`, `SQL_USERNAME`, `SQL_PASSWORD`, and a long random `SECRET_KEY`. Never commit `.env` or database credentials. The current `app/db.py` connection string disables SQL encryption; change it to require and validate TLS before exposing a remote SQL Server.
4. Serve the full website from the Flask host URL. This keeps HTML, `/api/*`, session cookies, and CSRF on one origin. Share this HTTPS URL for sign-in and record creation. Keep the Vercel URL as a visual preview only.

Do not expose your laptop's local SQL Server directly to the internet. Do not enter real family identity or relief data into this academic demo.

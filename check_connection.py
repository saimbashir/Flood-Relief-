"""Diagnose the SQL Server connection and save the working settings into .env.

Run:  .venv\\Scripts\\python.exe check_connection.py
"""
import sys, secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if not (ROOT / '.env').exists():
    (ROOT / '.env').write_text((ROOT / '.env.example').read_text(encoding='utf-8')
                               .replace('replace-with-a-random-secret', secrets.token_urlsafe(48)), encoding='utf-8')

import pyodbc
from dotenv import load_dotenv
load_dotenv(ROOT / '.env')
from app import db


def main():
    print('Python', sys.version.split()[0], '64-bit' if sys.maxsize > 2**32 else '32-bit')
    print('ODBC drivers:', ', '.join(d for d in pyodbc.drivers() if 'SQL' in d) or 'NONE')
    services = db.sql_services()
    if services:
        print('SQL Server services:', ', '.join(n + ' = ' + s for n, s in services))
    instances = db.installed_instances()
    if instances:
        print('Installed instances:', ', '.join(instances))
    print('Database name:', db.database_name())
    print('Searching for SQL Server:')
    try:
        driver, server = db.discover(verbose=True)
    except pyodbc.Error as e:
        print('\n' + '=' * 70 + '\n' + str(e) + '\n' + '=' * 70)
        return 1
    db.save_env(SQL_SERVER=server, ODBC_DRIVER=driver, SQL_DATABASE=db.database_name())
    print('\nOK - using SQL_SERVER=' + server + ' with ' + driver + ' (saved in .env)')
    return 0


if __name__ == '__main__':
    sys.exit(main())

"""Create the FloodRelief360 SQL Server database and fill it with demo data.

Safe to run any number of times: it only creates what is missing (database,
18 tables, 3 views, 5 indexes, 6 triggers, 5 procedures) and never deletes data.
"""
import re, sys, secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if not (ROOT / '.env').exists():
    (ROOT / '.env').write_text((ROOT / '.env.example').read_text(encoding='utf-8')
                               .replace('replace-with-a-random-secret', secrets.token_urlsafe(48)), encoding='utf-8')

from app import connect, database_name, SCHEMA
from app.db import active_server

SCRIPTS = ['01_schema_classroom.sql', '03_views_indexes_classroom.sql',
           '04_triggers_classroom.sql', '05_stored_procedures_classroom.sql']


def first_code_line(batch):
    for line in batch.splitlines():
        if line.strip() and not line.strip().startswith('--'):
            return line.strip()
    return ''


def install():
    db = database_name()
    c = connect('master'); c.autocommit = True
    try:
        server, driver = active_server()
        print('Connected to SQL Server:', server, '(' + driver + ')')
        if c.cursor().execute('SELECT DB_ID(?)', db).fetchone()[0] is None:
            c.cursor().execute('CREATE DATABASE [' + db.replace(']', ']]') + ']')
            print('Created database', db)
        else:
            print('Database', db, 'found; existing data is kept.')
    finally:
        c.close()

    c = connect(db); c.autocommit = True
    cur = c.cursor()
    created = 0
    try:
        for name in SCRIPTS:
            text = (ROOT / 'database' / name).read_text(encoding='utf-8')
            for batch in re.split(r'^\s*GO\s*$', text, flags=re.M | re.I):
                head = first_code_line(batch)
                if not head or re.match(r'(CREATE\s+DATABASE|USE)\b', head, re.I):
                    continue
                m = re.match(r'CREATE\s+(TABLE|VIEW|TRIGGER|PROCEDURE|PROC)\s+(?:\[?dbo\]?\.)?\[?(\w+)\]?', head, re.I)
                if m:
                    if cur.execute('SELECT OBJECT_ID(?)', 'dbo.' + m.group(2)).fetchone()[0] is None:
                        cur.execute(batch)
                        created += 1
                        print('  created', m.group(1).lower(), m.group(2))
                    continue
                # Index batch: one CREATE INDEX per line.
                for line in batch.splitlines():
                    ix = re.match(r'\s*CREATE\s+(?:UNIQUE\s+)?(?:NONCLUSTERED\s+)?INDEX\s+(\w+)\s+ON\s+(\w+)', line, re.I)
                    if ix and not cur.execute('SELECT 1 FROM sys.indexes WHERE name=? AND object_id=OBJECT_ID(?)',
                                              ix.group(1), 'dbo.' + ix.group(2)).fetchone():
                        cur.execute(line)
                        created += 1
                        print('  created index', ix.group(1))
        print('Schema ready' + (' (' + str(created) + ' objects created).' if created else ' (nothing was missing).'))
    finally:
        c.close()


def verify():
    c = connect()
    try:
        cur = c.cursor()
        print('\nTable row counts in', database_name() + ':')
        for table in SCHEMA:
            print('  {:<20} {}'.format(table, cur.execute('SELECT COUNT(*) FROM dbo.[' + table + ']').fetchone()[0]))
        n = dict(cur.execute("SELECT RTRIM(type), COUNT(*) FROM sys.objects WHERE RTRIM(type) IN ('U','V','TR','P') "
                             "AND is_ms_shipped=0 GROUP BY RTRIM(type)").fetchall())
        print('Tables {} / Views {} / Triggers {} / Procedures {}'.format(
            n.get('U', 0), n.get('V', 0), n.get('TR', 0), n.get('P', 0)))
    finally:
        c.close()


if __name__ == '__main__':
    try:
        install()
        from seed import seed
        seed()
        from portal_seed import seed_portals
        seed_portals()
        verify()
        print('\nDatabase is connected and ready.')
    except Exception as e:
        print('\n' + '=' * 70 + '\nSETUP STOPPED\n' + str(e) + '\n' + '=' * 70)
        sys.exit(1)

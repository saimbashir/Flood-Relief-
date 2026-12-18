"""SQL Server connection with automatic driver and server discovery.

Tries the server in .env first, then every SQL Server instance installed on this
computer (read from the Windows registry), then the usual defaults:
localhost\\SQLEXPRESS, localhost, (localdb)\\MSSQLLocalDB and tcp:127.0.0.1,1433.
The first server that works is remembered and saved back into .env.
"""
import os, re, sys, subprocess
from pathlib import Path
import pyodbc

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = ROOT / '.env'
DEFAULT_DATABASE = 'FloodRelief360_Classroom'
PREFERRED_DRIVERS = ['ODBC Driver 18 for SQL Server', 'ODBC Driver 17 for SQL Server',
                     'ODBC Driver 13 for SQL Server', 'SQL Server Native Client 11.0', 'SQL Server']
_state = {'server': None, 'driver': None}


class DatabaseConnectionError(pyodbc.OperationalError):
    """Raised with a readable explanation when no SQL Server can be reached."""


def database_name():
    return (os.getenv('SQL_DATABASE') or DEFAULT_DATABASE).strip()


def pick_driver():
    installed = pyodbc.drivers()
    wanted = (os.getenv('ODBC_DRIVER') or '').strip()
    if wanted and wanted.lower() != 'auto' and wanted in installed:
        return wanted
    for name in PREFERRED_DRIVERS:
        if name in installed:
            return name
    bits = '64-bit' if sys.maxsize > 2**32 else '32-bit'
    raise DatabaseConnectionError(
        'No SQL Server ODBC driver is installed for this ' + bits + ' Python. '
        'Install "ODBC Driver 18 for SQL Server" (x64) from '
        'https://learn.microsoft.com/sql/connect/odbc/download-odbc-driver-for-sql-server '
        'and run START_WINDOWS.bat again. Drivers found: ' + (', '.join(installed) or 'none'))


def installed_instances():
    """SQL Server instance names registered on this Windows computer."""
    names = []
    if sys.platform != 'win32':
        return names
    import winreg
    for view in (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):
        try:
            key = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE,
                                 r'SOFTWARE\Microsoft\Microsoft SQL Server\Instance Names\SQL',
                                 0, winreg.KEY_READ | view)
        except OSError:
            continue
        with key:
            i = 0
            while True:
                try:
                    names.append(winreg.EnumValue(key, i)[0])
                except OSError:
                    break
                i += 1
    return list(dict.fromkeys(names))


def sql_services():
    """(service name, state) for every SQL Server engine service on this computer."""
    if sys.platform != 'win32':
        return []
    try:
        out = subprocess.run(['sc', 'query', 'type=', 'service', 'state=', 'all'],
                             capture_output=True, text=True, timeout=15).stdout
    except Exception:
        return []
    found, name = [], None
    for line in out.splitlines():
        line = line.strip()
        if line.startswith('SERVICE_NAME:'):
            name = line.split(':', 1)[1].strip()
        elif line.startswith('STATE') and name and (name == 'MSSQLSERVER' or name.upper().startswith('MSSQL$')):
            found.append((name, line.split()[-1]))
            name = None
    return found


def candidate_servers():
    servers = []
    configured = (os.getenv('SQL_SERVER') or '').strip()
    if configured and configured.lower() != 'auto':
        servers.append(configured)
    for inst in installed_instances():
        servers.append('localhost' if inst.upper() == 'MSSQLSERVER' else 'localhost\\' + inst)
    servers += ['localhost\\SQLEXPRESS', 'localhost', '(localdb)\\MSSQLLocalDB', 'tcp:127.0.0.1,1433']
    host = os.getenv('COMPUTERNAME')
    if host:
        servers.append(host + '\\SQLEXPRESS')
    seen, unique = set(), []
    for s in servers:
        if s.lower() not in seen:
            seen.add(s.lower())
            unique.append(s)
    return unique


def connection_string(driver, server, database):
    if (os.getenv('SQL_TRUSTED_CONNECTION') or 'yes').strip().lower() in ('yes', 'true', '1'):
        auth = 'Trusted_Connection=yes;'
    else:
        auth = 'UID=' + os.getenv('SQL_USERNAME', '') + ';PWD={' + os.getenv('SQL_PASSWORD', '').replace('}', '}}') + '};'
    # Encrypt=no is accepted by Driver 17 and 18 (Driver 17 rejects "Optional").
    tls = 'Encrypt=no;TrustServerCertificate=yes;' if driver.startswith('ODBC Driver') else ''
    return 'DRIVER={' + driver + '};SERVER=' + server + ';DATABASE=' + database + ';' + auth + tls


def _open(driver, server, database):
    wait = 20 if 'localdb' in server.lower() else 8   # LocalDB may need to start first
    return pyodbc.connect(connection_string(driver, server, database), timeout=wait)


def save_env(**values):
    """Write the working settings into .env so the next start connects at once."""
    lines = ENV_FILE.read_text(encoding='utf-8').splitlines() if ENV_FILE.exists() else []
    for key, value in values.items():
        os.environ[key] = value
        for i, line in enumerate(lines):
            if re.match(r'\s*' + key + r'\s*=', line):
                lines[i] = key + '=' + value
                break
        else:
            lines.append(key + '=' + value)
    try:
        ENV_FILE.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    except OSError:
        pass


def discover(verbose=False):
    """Find a reachable SQL Server. Prefers one that already holds the project database."""
    driver = pick_driver()
    db = database_name()
    errors, fallback = [], None
    for server in candidate_servers():
        if verbose:
            print('  trying', server, '...', end=' ', flush=True)
        try:
            c = _open(driver, server, 'master')
        except pyodbc.Error as e:
            msg = str(e.args[1] if len(e.args) > 1 else e)
            msg = re.sub(r'\[Microsoft\]|\[ODBC[^\]]*\]|\[SQL Server\]', '', msg).strip()
            errors.append((server, msg[:220]))
            if verbose:
                print('no')
            continue
        try:
            has_db = c.cursor().execute('SELECT DB_ID(?)', db).fetchone()[0] is not None
        finally:
            c.close()
        if verbose:
            print('CONNECTED' + (' (database found)' if has_db else ' (database not created yet)'))
        configured = (os.getenv('SQL_SERVER') or '').strip().lower()
        if has_db or server.lower() == configured:
            return driver, server
        fallback = fallback or server
    if fallback:
        return driver, fallback
    raise DatabaseConnectionError(explain_failure(driver, errors))


def explain_failure(driver, errors):
    lines = ['FloodRelief360 could not connect to SQL Server using ' + driver + '.', 'Servers tried:']
    lines += ['  - ' + s + ': ' + m for s, m in errors]
    services = sql_services()
    if services:
        stopped = [n for n, st in services if st != 'RUNNING']
        lines.append('SQL Server services on this PC: ' + ', '.join(n + ' = ' + st for n, st in services))
        if stopped:
            lines.append('FIX: start the stopped service. Press Win+R, type services.msc, find "SQL Server ('
                         + stopped[0].replace('MSSQL$', '') + ')", right-click > Start. Then run START_WINDOWS.bat again.')
    elif sys.platform == 'win32':
        lines.append('FIX: no SQL Server service was found on this PC. Install SQL Server Express '
                     '(https://www.microsoft.com/sql-server/sql-server-downloads), then run START_WINDOWS.bat again.')
    if any('Login failed' in m for _, m in errors):
        lines.append('FIX: SQL Server is running but refused your Windows login. Open SSMS as the account '
                     'that installed SQL Server and add your login, or set SQL_TRUSTED_CONNECTION=no with '
                     'SQL_USERNAME / SQL_PASSWORD in .env.')
    lines.append('If your server has another name, put it in .env as SQL_SERVER=YOURPC\\INSTANCENAME '
                 '(it is the "Server name" you type in SSMS).')
    return '\n'.join(lines)


def connect(database=None):
    """Open a connection to the project database (or to `database`, e.g. 'master')."""
    db = database or database_name()
    if _state['server']:
        try:
            return _open(_state['driver'], _state['server'], db)
        except pyodbc.Error as e:
            if '4060' in str(e):   # server fine, database missing
                raise DatabaseConnectionError('Database ' + db + ' does not exist on ' + _state['server']
                                              + '. Run START_WINDOWS.bat (or python bootstrap.py) to create it.')
            _state['server'] = None   # server went away: search again
    driver, server = discover()
    _state.update(driver=driver, server=server)
    if (os.getenv('SQL_SERVER') or '') != server or (os.getenv('ODBC_DRIVER') or '') != driver:
        save_env(SQL_SERVER=server, ODBC_DRIVER=driver, SQL_DATABASE=database_name())
    try:
        return _open(driver, server, db)
    except pyodbc.Error as e:
        if '4060' in str(e):
            raise DatabaseConnectionError('Database ' + db + ' does not exist on ' + server
                                          + '. Run START_WINDOWS.bat (or python bootstrap.py) to create it.')
        raise


def active_server():
    return _state['server'], _state['driver']

@echo off
setlocal
cd /d "%~dp0"
title FloodRelief360

echo [1/4] Checking Python environment...
if not exist ".venv\Scripts\python.exe" goto makevenv
".venv\Scripts\python.exe" -c "import sys" >nul 2>&1
if not errorlevel 1 goto haveenv
echo The .venv folder was made on another computer. Rebuilding it for this PC...
rmdir /s /q ".venv"

:makevenv
where py >nul 2>&1
if not errorlevel 1 (
  py -3 -m venv --system-site-packages .venv
) else (
  python -m venv --system-site-packages .venv
)
if not exist ".venv\Scripts\python.exe" goto nopython

:haveenv
".venv\Scripts\python.exe" -c "import flask, pyodbc, dotenv, werkzeug" >nul 2>&1
if errorlevel 1 (
  echo Installing Flask, pyodbc and python-dotenv...
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 goto fail
)

echo.
echo [2/4] Finding SQL Server...
".venv\Scripts\python.exe" check_connection.py
if errorlevel 1 goto fail

echo.
echo [3/4] Creating tables and demo data if missing...
".venv\Scripts\python.exe" bootstrap.py
if errorlevel 1 goto fail

echo.
echo [4/4] Starting FloodRelief360 at http://127.0.0.1:5058  (keep this window open)
".venv\Scripts\python.exe" launch.py
pause
exit /b

:nopython
echo.
echo Python 3 was not found. Install Python 3.12 from https://www.python.org/downloads/
echo and tick "Add python.exe to PATH" during setup. Then run this file again.
pause
exit /b 1

:fail
echo.
echo Setup stopped. Read the FIX lines above, then run START_WINDOWS.bat again.
pause
exit /b 1

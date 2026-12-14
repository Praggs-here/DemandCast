@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" goto deps
where py >nul 2>&1
if errorlevel 1 (
 python -m venv .venv
) else (
 py -3 -m venv .venv
)
if errorlevel 1 goto fail
:deps
if exist ".venv\demandcast-ready" goto launch
".venv\Scripts\python.exe" -m pip install -r backend\requirements.txt
if errorlevel 1 goto fail
echo installed>.venv\demandcast-ready
:launch
echo Open http://127.0.0.1:8000 after startup.
".venv\Scripts\python.exe" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
if errorlevel 1 goto fail
exit /b 0
:fail
echo Check your Python installation, internet connection and port 8000.
pause
exit /b 1

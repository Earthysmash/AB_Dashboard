@echo off
rem X2 Reception Console - double-click to start. First run installs Python packages (needs internet once).
cd /d "%~dp0"
title X2 Reception Console
if not exist ".venv\Scripts\python.exe" (
    echo First run: creating the Python environment ...
    python -m venv .venv || goto :nopython
    ".venv\Scripts\python.exe" -m pip install --upgrade pip
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt || goto :pipfail
)
echo Starting X2 Reception Console ... (close this window to stop it)
".venv\Scripts\python.exe" run.py %*
pause
exit /b

:nopython
echo Python 3.10+ is required: https://www.python.org/downloads/ (tick "Add python.exe to PATH")
pause
exit /b 1

:pipfail
echo Installing packages failed. Check the internet connection and run this file again.
rmdir /s /q .venv
pause
exit /b 1

@echo off
cd /d "%~dp0.."
set "TERRALERT_EXECUTION_TRIGGER=schedule"
if not exist "logs\science" mkdir "logs\science"
echo START %date% %time%>>"logs\science\firms_scheduler.log"
".venv\Scripts\python.exe" -m scripts.run_scientific_pipeline --satellite-only >>"logs\science\firms_scheduler.log" 2>&1
set "RC=%ERRORLEVEL%"
echo EXIT %RC%>>"logs\science\firms_scheduler.log"
exit /b %RC%

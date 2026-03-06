@echo off
setlocal

cd /d "%~dp0"
set PORT=8080
set URL=http://localhost:%PORT%/index.html

echo ======================================
echo   NEON PAWTLET LOCAL SERVER
echo   Folder: %CD%
echo   URL:    %URL%
echo ======================================
echo.

where /Q py
if %ERRORLEVEL%==0 goto run_py

where /Q python
if %ERRORLEVEL%==0 goto run_python

where /Q npx
if %ERRORLEVEL%==0 goto run_npx

echo [ERROR] Python 3 or Node.js was not found in PATH.
echo Install Python 3 or Node.js, then run this file again.
pause
exit /b 1

:run_py
start "" cmd /c "timeout /t 1 /nobreak >nul && start "" "%URL%""
py -3 -m http.server %PORT%
goto end

:run_python
start "" cmd /c "timeout /t 1 /nobreak >nul && start "" "%URL%""
python -m http.server %PORT%
goto end

:run_npx
start "" cmd /c "timeout /t 2 /nobreak >nul && start "" "%URL%""
npx --yes http-server . -p %PORT% -c-1
goto end

:end
endlocal
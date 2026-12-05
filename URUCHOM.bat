@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Zainstaluj Node.js 22 LTS lub nowszy i uruchom ponownie ten plik.
  pause
  exit /b 1
)
if not exist node_modules (
  call npm ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo Gra: http://127.0.0.1:5173 - haslo: Nym
call npm run dev -- --host 127.0.0.1
pause

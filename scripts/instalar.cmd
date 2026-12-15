@echo off
setlocal
cd /d "%~dp0.."

echo === RestMai - instalacion ===
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Falta Node.js 22 o superior.
  echo Instalalo desde https://nodejs.org y volve a ejecutar este archivo.
  pause
  exit /b 1
)

call npm ci
if errorlevel 1 goto error

if not exist ".env" (
  for /f %%s in ('powershell -NoProfile -Command "[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')"') do set JWT=%%s
  > .env echo NODE_ENV=production
  >> .env echo SERVE_WEB=true
  >> .env echo HOST=0.0.0.0
  >> .env echo PORT=3001
  >> .env echo JWT_SECRET=%JWT%
  echo Creamos .env con un secreto nuevo.
)

if not exist "data\maiRest.db" (
  echo.
  echo === Primer arranque: datos del local ===
  call npm run setup:first
  if errorlevel 1 goto error
) else (
  call npm run db:migrate
  if errorlevel 1 goto error
)

call npm run build
if errorlevel 1 goto error

powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\crear-acceso-directo.ps1"
if errorlevel 1 goto error

echo.
echo Listo. En el escritorio esta "RestMai": doble clic y se abre la pagina.
echo Si el celular no conecta, permiti Node.js en el firewall (red privada).
pause
exit /b 0

:error
echo.
echo Fallo la instalacion. Revisa el mensaje de arriba.
pause
exit /b 1

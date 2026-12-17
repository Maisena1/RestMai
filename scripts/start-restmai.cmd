@echo off
setlocal
cd /d "%~dp0.."

if not exist ".env" (
  echo Falta configurar el sistema. Ejecuta instalar.cmd una vez.
  pause
  exit /b 1
)

rem Si la API ya responde, solo abre la pagina.
rem Se usa 127.0.0.1: en esta PC PowerShell tarda mas de 2 segundos en resolver localhost y el chequeo daba timeout.
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:3001/health | Out-Null; exit 0 } catch { exit 1 }"
if %errorlevel%==0 goto open

start "RestMai API" /min cmd /c "npm run start --workspace @restmai/api"

powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 90;$i++){ try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:3001/health | Out-Null; $ok=$true; break } catch { Start-Sleep -Milliseconds 500 } }; if(-not $ok){ exit 1 }"
if errorlevel 1 (
  echo La API no respondio. Revisa la ventana minimizada "RestMai API".
  pause
  exit /b 1
)

:open
start "" http://localhost:3001
endlocal

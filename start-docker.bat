@echo off
setlocal EnableExtensions
title AgriTrace - Docker

set "ROOT=%~dp0"
set "COMPOSE_FILE=%ROOT%docker-compose.yml"
set "BUILD_LOG="
set "DOCKER_DESKTOP=%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe"
if not exist "%DOCKER_DESKTOP%" set "DOCKER_DESKTOP=%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
if not exist "%DOCKER_DESKTOP%" set "DOCKER_DESKTOP=%LOCALAPPDATA%\Docker\Docker Desktop.exe"

set "FAST_MODE=0"
if "%~1"=="" goto :args_done
if /i "%~1"=="stop" goto :stop
if /i "%~1"=="logs" goto :logs
if /i "%~1"=="status" goto :status
if /i "%~1"=="seed" goto :seed
if /i "%~1"=="fast" (
  set "FAST_MODE=1"
  goto :args_done
)
if /i "%~1"=="--no-build" (
  set "FAST_MODE=1"
  goto :args_done
)
if /i "%~1"=="help" goto :usage
if /i "%~1"=="--help" goto :usage
if /i "%~1"=="-h" goto :usage
if "%~1"=="/?" goto :usage
echo Tham so khong hop le: "%~1"
echo Cach dung: start-all.bat [fast ^| --no-build ^| stop ^| status ^| logs ^| seed ^| help]
exit /b 1

:args_done
call :require_docker
if errorlevel 1 goto :fail

cd /d "%ROOT%"
echo.
echo [1/4] Kiem tra cau hinh Docker Compose...
docker compose -f "%COMPOSE_FILE%" config --quiet
if errorlevel 1 goto :fail

if "%FAST_MODE%"=="1" goto :start_fast

echo [2/4] Build va khoi dong AgriTrace...
call :run_compose_build
if not errorlevel 1 (
  call :cleanup_build_log
  goto :start_built
)

call :is_offline_build_error "%BUILD_LOG%"
set "IS_OFFLINE_ERR=%ERRORLEVEL%"
call :cleanup_build_log

if not "%IS_OFFLINE_ERR%"=="0" goto :build_non_network_error

call :has_local_images
if not errorlevel 1 goto :fallback_offline

echo.
echo Lan build dau gap loi mang/registry va chua du image cuc bo ("%MISSING_IMAGE%"). Thu build lai mot lan...
call :sleep 5
docker compose -f "%COMPOSE_FILE%" build
if errorlevel 1 goto :build_fail
goto :start_built

:build_non_network_error
call :has_local_images
if not errorlevel 1 (
  echo.
  echo Loi build Docker khong phai do mat mang/offline ^(xem chi tiet loi o tren^).
  echo Dung khoi dong de tranh che giau loi build bang image cuc bo cu.
  echo Neu ban muon chay tam image cuc bo da build truoc do, hay chay: start-all.bat fast
  goto :build_fail
)

echo.
echo Lan build dau khong thanh cong va chua du image cuc bo ("%MISSING_IMAGE%"). Thu build lai mot lan...
call :sleep 5
docker compose -f "%COMPOSE_FILE%" build
if errorlevel 1 goto :build_fail

:start_built
docker compose -f "%COMPOSE_FILE%" up --detach --no-build --wait --wait-timeout 240
if not errorlevel 1 goto :after_up

echo.
echo Lan khoi dong dau khong thanh cong. Thu lai mot lan...
call :sleep 5
docker compose -f "%COMPOSE_FILE%" up --detach --no-build --wait --wait-timeout 240
if errorlevel 1 goto :compose_fail
goto :after_up

:fallback_offline
echo.
echo Canh bao: Khong the build/cap nhat image do loi mang/registry ^(offline^).
echo Dang chuyen sang khoi dong bang image cuc bo da build san ^(--no-build --pull never^)...
call :up_no_build_offline
if errorlevel 1 goto :compose_fail
goto :after_up

:start_fast
echo [2/4] Khoi dong nhanh AgriTrace tu image cuc bo (--no-build --pull never)...
call :has_local_images
if not errorlevel 1 goto :start_fast_ready
echo.
echo Khong tim thay du image cuc bo ("%MISSING_IMAGE%").
echo Hay chay start-all.bat (khong dung "fast") khi co mang de build/tai image truoc.
goto :fail

:start_fast_ready
call :up_no_build_offline
if errorlevel 1 goto :compose_fail

:after_up
echo [3/4] Dong bo du lieu va trang thai blockchain...
docker compose -f "%COMPOSE_FILE%" exec -T api sh -c "set -a; [ -f /shared/contract.env ] && . /shared/contract.env; set +a; node dist/scripts/sync-blockchain-state.js --seed-if-empty"
if errorlevel 1 (
  echo Canh bao: Khong the tu dong dong bo du lieu/blockchain. Kiem tra log API neu can.
)

echo [4/4] He thong da san sang.
echo.
docker compose -f "%COMPOSE_FILE%" ps
echo.
echo Web:      http://localhost:3000
echo API:      http://localhost:5000
echo MediaMTX: http://localhost:8889
echo Lenh phu: start-all.bat [fast ^| stop ^| status ^| logs ^| seed]
echo.
if not defined AGRITRACE_NO_BROWSER start "" http://localhost:3000
exit /b 0

:up_no_build_offline
docker compose -f "%COMPOSE_FILE%" up --detach --no-build --pull never --wait --wait-timeout 240
if not errorlevel 1 exit /b 0
echo.
echo Lan khoi dong tu image cuc bo khong thanh cong. Thu lai mot lan...
call :sleep 5
docker compose -f "%COMPOSE_FILE%" up --detach --no-build --pull never --wait --wait-timeout 240
exit /b %ERRORLEVEL%

:run_compose_build
set "BUILD_LOG=%TEMP%\agritrace-build-%RANDOM%-%RANDOM%.log"
if exist "%BUILD_LOG%" del /f /q "%BUILD_LOG%" >nul 2>nul
where powershell >nul 2>nul
if not errorlevel 1 goto :run_compose_build_ps
docker compose -f "%COMPOSE_FILE%" build >"%BUILD_LOG%" 2>&1
set "BUILD_EXIT=%ERRORLEVEL%"
if exist "%BUILD_LOG%" type "%BUILD_LOG%"
exit /b %BUILD_EXIT%

:run_compose_build_ps
powershell -NoProfile -Command "$ErrorActionPreference='Continue'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $sw=[System.IO.StreamWriter]::new($env:BUILD_LOG,$false,[System.Text.UTF8Encoding]::new($false)); try { & docker compose -f $env:COMPOSE_FILE build 2>&1 | ForEach-Object { if ($null -ne $_) { $l=$_.ToString(); [Console]::WriteLine($l); $sw.WriteLine($l) } }; $c=$LASTEXITCODE } finally { $sw.Dispose() }; exit $c"
exit /b %ERRORLEVEL%

:cleanup_build_log
if defined BUILD_LOG if exist "%BUILD_LOG%" del /f /q "%BUILD_LOG%" >nul 2>nul
set "BUILD_LOG="
exit /b 0

:is_offline_build_error
if "%~1"=="" exit /b 1
if not exist "%~1" exit /b 1
findstr /i /c:"/bin/sh -c npm run build" /c:"Failed to compile." /c:": error TS" "%~1" >nul 2>nul
if not errorlevel 1 exit /b 1
findstr /i /c:"failed to resolve source metadata" /c:"failed to do request" /c:"failed to authorize" /c:"failed to fetch oauth token" /c:"no such host" /c:"dial tcp" /c:"i/o timeout" /c:"tls handshake timeout" /c:"network is unreachable" /c:"no route to host" /c:"host is unreachable" /c:"connection refused" /c:"connection reset by peer" /c:"connectex:" /c:"proxyconnect" /c:"server misbehaving" /c:"context deadline exceeded" /c:"toomanyrequests" /c:"temporary failure in name resolution" "%~1" >nul 2>nul
if not errorlevel 1 exit /b 0
findstr /i /c:"temporary failure resolving" /c:"could not resolve host" /c:"could not resolve proxy" /c:"could not connect to" /c:"e: failed to fetch" /c:"failed to fetch http" /c:"enotfound" /c:"eai_again" /c:"etimedout" /c:"econnrefused" /c:"econnreset" /c:"enetunreach" /c:"getaddrinfo" /c:"hh502" /c:"could not download compiler" /c:"err_socket_timeout" /c:"npm error network" /c:"npm err! network" "%~1" >nul 2>nul
if not errorlevel 1 exit /b 0
exit /b 1

:has_local_images
set "MISSING_IMAGE="
set "IMAGE_COUNT=0"
pushd "%ROOT%" >nul 2>nul
if errorlevel 1 (
  set "MISSING_IMAGE=unknown"
  exit /b 1
)
for /f "usebackq delims=" %%I in (`docker compose -f docker-compose.yml config --images 2^>nul`) do (
  set /a IMAGE_COUNT+=1
  docker image inspect "%%I" >nul 2>nul
  if errorlevel 1 if not defined MISSING_IMAGE set "MISSING_IMAGE=%%I"
)
popd
if "%IMAGE_COUNT%"=="0" (
  set "MISSING_IMAGE=unknown"
  exit /b 1
)
if defined MISSING_IMAGE exit /b 1
exit /b 0

:require_docker
where docker >nul 2>nul
if errorlevel 1 (
  echo Khong tim thay Docker CLI. Hay cai Docker Desktop roi chay lai.
  exit /b 1
)

docker compose version >nul 2>nul
if errorlevel 1 (
  echo Docker Compose plugin chua san sang. Hay cap nhat Docker Desktop.
  exit /b 1
)

docker info >nul 2>nul
if not errorlevel 1 exit /b 0

if not exist "%DOCKER_DESKTOP%" (
  echo Docker Desktop chua chay va khong tim thay tai:
  echo "%DOCKER_DESKTOP%"
  exit /b 1
)

echo Dang mo Docker Desktop...
start "" "%DOCKER_DESKTOP%"
set /a WAIT_COUNT=0

:wait_docker
docker info >nul 2>nul
if not errorlevel 1 (
  echo Docker da san sang.
  exit /b 0
)
set /a WAIT_COUNT+=1
if %WAIT_COUNT% GEQ 60 (
  echo Docker Desktop khong san sang sau 120 giay.
  echo Hay mo Docker Desktop va kiem tra WSL 2 truoc khi chay lai.
  exit /b 1
)
call :sleep 2
goto :wait_docker

:sleep
set /a SLEEP_PINGS=%~1+1
timeout /t %~1 /nobreak >nul 2>nul
if errorlevel 1 ping -n %SLEEP_PINGS% 127.0.0.1 >nul
exit /b 0

:pause_on_explorer
setlocal EnableDelayedExpansion
set "RAW_CMD=!cmdcmdline!"
set "SAFE_CMD=!RAW_CMD:"=#!"
set "IS_EXPLORER=0"
if not "!SAFE_CMD:/c ##=!"=="!SAFE_CMD!" if "!SAFE_CMD:~-3!"=="# #" set "IS_EXPLORER=1"
if not "!SAFE_CMD:/c #=!"=="!SAFE_CMD!" if "!SAFE_CMD:~-2!"=="# " set "IS_EXPLORER=1"
if "!IS_EXPLORER!"=="0" (
  endlocal
  exit /b 0
)
timeout /t 0 /nobreak >nul 2>nul
if errorlevel 1 (
  endlocal
  exit /b 0
)
echo.
pause
endlocal
exit /b 0

:build_fail
echo.
echo Build Docker that bai. Khong the khoi dong AgriTrace.
call :pause_on_explorer
exit /b 1

:compose_fail
echo.
echo Docker Compose khoi dong that bai. Trang thai hien tai:
docker compose -f "%COMPOSE_FILE%" ps -a
echo.
echo Log 120 dong gan nhat:
docker compose -f "%COMPOSE_FILE%" logs --tail 120
call :pause_on_explorer
exit /b 1

:usage
echo Cach dung: start-all.bat [lenh]
echo.
echo   ^(khong tham so^)  Build/cap nhat image neu can, khoi dong he thong va dong bo du lieu.
echo                    Tu dong fallback sang image cuc bo neu gap loi mang/offline.
echo   fast, --no-build Khoi dong nhanh tu image cuc bo da build san ^(chay offline^).
echo   stop             Dung va xoa container ^(giu nguyen du lieu MongoDB^).
echo   status           Xem trang thai cac container.
echo   logs             Xem log truc tiep cua cac container.
echo   seed             Chuan hoa/nap lai du lieu demo.
echo   help             Hien thi huong dan nay.
exit /b 0

:stop
call :require_docker
if errorlevel 1 goto :fail
cd /d "%ROOT%"
docker compose -f "%COMPOSE_FILE%" down
exit /b %ERRORLEVEL%

:logs
call :require_docker
if errorlevel 1 goto :fail
cd /d "%ROOT%"
docker compose -f "%COMPOSE_FILE%" logs --tail 200 --follow
exit /b %ERRORLEVEL%

:status
call :require_docker
if errorlevel 1 goto :fail
cd /d "%ROOT%"
docker compose -f "%COMPOSE_FILE%" ps -a
exit /b %ERRORLEVEL%

:seed
call :require_docker
if errorlevel 1 goto :fail
cd /d "%ROOT%"
docker compose -f "%COMPOSE_FILE%" exec -T api sh -c "set -a; [ -f /shared/contract.env ] && . /shared/contract.env; set +a; node dist/scripts/normalize-mongo-data.js"
if errorlevel 1 (
  echo.
  echo Khong the nap du lieu demo. Hay dam bao he thong dang chay ^(chay start-all.bat truoc^).
  exit /b 1
)
exit /b 0

:fail
echo.
echo Khong the khoi dong AgriTrace. Xem thong bao loi phia tren.
call :pause_on_explorer
exit /b 1

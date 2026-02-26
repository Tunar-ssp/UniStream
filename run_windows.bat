@echo off
setlocal

if "%UNISTREAM_WS_URL%"=="" set UNISTREAM_WS_URL=ws://localhost:8080/ws

echo --- Starting UniStream (Windows) ---
echo Signaling HTTP: http://localhost:8080
echo Teacher UI:     http://localhost:8080/?role=teacher

set PY=python
if not "%PYTHON%"=="" set PY=%PYTHON%

start "unistream-server" %PY% -m uvicorn server:app --host 0.0.0.0 --port 8080

set EXE=%~dp0streamer\build\unistream.exe
if not exist "%EXE%" (
  echo Streamer binary not found: %EXE%
  echo Build it first from streamer\build (cmake .. ^&^& cmake --build . --config Release)
  exit /b 1
)

start "unistream-streamer" "%EXE%" "%UNISTREAM_WS_URL%" --fps 30 --bitrate 4000
echo Started. Close the two console windows to stop.

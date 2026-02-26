# UniStream — Screen Sharing for Classrooms

A minimal screen sharing system for teaching. Teacher shares their screen, students watch in any browser.

## Architecture

```
┌─────────────┐      WebRTC (H264)      ┌─────────────┐
│ C++ Streamer│ ───────────────────────→│ Browser     │
│ (Teacher PC)│    Peer-to-peer video     │ (Students)  │
└──────┬──────┘                           └──────┬──────┘
       │ WebSocket signaling                     │
       └───────────────┐         ┌───────────────┘
                       ▼         ▼
              ┌─────────────────────┐
              │ Python Signaling    │
              │ FastAPI server:8080   │
              └─────────────────────┘
```

**Components:**
1. **C++ Streamer** (`streamer/`): Captures screen, encodes to H264, streams via WebRTC
2. **Python Signaling** (`server.py`): WebSocket routing for WebRTC handshake
3. **Browser Viewer** (`static/`): Receives stream via WebRTC, shows video + chat

## Quick Start

### Linux (Ubuntu/Debian)

```bash
# 1. Install dependencies
sudo apt update
sudo apt install cmake g++ pkg-config libx264-dev libxcb1-dev libxcb-shm0-dev \
    libdatachannel-dev python3 python3-pip python3-venv

# 2. Build C++ streamer
cd streamer && mkdir build && cd build
cmake .. && make -j$(nproc)
cd ../..

# 3. Setup Python
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

# 4. Run
./run.sh
```

Students open: `http://TEACHER_IP:8080`

Teacher UI: `http://TEACHER_IP:8080?role=teacher`

### Windows

**Option A: Prebuilt binary (easiest)**
1. Download `unistream.exe` from releases
2. Double-click `run_windows.bat`

**Option B: Build from source**
1. Install Visual Studio Build Tools with C++ workload
2. Install CMake, Python, and dependencies (x264, libdatachannel)
3. Build: `cd streamer && mkdir build && cd build && cmake .. && cmake --build . --config Release`
4. Run: `python -m uvicorn server:app --port 8080` then `streamer\build\unistream.exe`

**Note:** Windows build uses DXGI Desktop Duplication for capture. No remote control (streaming-only).

## File Structure

| File | Purpose |
|------|---------|
| `server.py` | FastAPI WebSocket signaling server |
| `run.sh` | Linux: Starts server + streamer |
| `run_windows.bat` | Windows: Starts server + streamer |
| `run_windows.ps1` | Windows PowerShell alternative |
| `requirements.txt` | Python dependencies |
| `pytest.ini` | Test configuration (10s timeout) |
| `.gitignore` | Excludes venv, build artifacts |
| `streamer/CMakeLists.txt` | C++ build configuration |
| `streamer/src/main.cpp` | Entry point, capture loop |
| `streamer/src/screen_capture.cpp` | **Linux:** XCB/XSHM capture; **Windows:** DXGI capture |
| `streamer/src/encoder.cpp` | x264 H264 encoding |
| `streamer/src/streamer.cpp` | WebRTC peer management (libdatachannel) |
| `streamer/src/input_controller.cpp` | **Linux:** XTest remote control; **Windows:** disabled |
| `static/index.html` | Browser UI (teacher/student viewer) |
| `static/js/app.js` | UI logic, WebSocket/RTC handling |
| `static/js/signaling.js` | WebSocket client |
| `static/js/webrtc.js` | WebRTC peer connection |
| `static/css/style.css` | UI styling |
| `tests/test_signaling.py` | Automated tests |

## How It Works

### Data Flow

1. **C++ Streamer** connects to signaling server via WebSocket
2. **Browser** connects to same server, gets assigned role (student/teacher)
3. **Signaling** exchanges WebRTC offers/answers/ICE candidates
4. **Direct P2P** connection established between streamer and each browser
5. **Video** flows: Streamer → (H264/RTP) → Browser
6. **Chat** can flow through WebSocket fallback or WebRTC data channel

### Identity & Reconnection

- Each browser tab gets a unique `client_id` stored in `sessionStorage`
- Server remembers `client_id` → `peer_id` mapping
- On refresh/reconnect: same `peer_id` reused, old socket closed
- Prevents duplicate participant entries

### Roles

| Role | ID Pattern | Permissions |
|------|-----------|-------------|
| Streamer | `teacher` | Shares screen, receives control events |
| Teacher UI | `teacher_ui-N` | Can make others presenter, grant screen share |
| Student | `student-IP-N` | View only, can request to share screen |

## Testing

```bash
# Run tests (10s timeout prevents hangs)
python -m pytest -q

# Run with verbose output
python -m pytest -v
```

## CLI Options

**Streamer:**
```
./streamer/build/unistream [SIGNALING_URL] [OPTIONS]

  SIGNALING_URL    WebSocket URL (default: ws://localhost:8080/ws)
  --fps N          Target frame rate (default: 30)
  --bitrate KBPS   Target bitrate in kbps (default: 4000)
```

**Examples:**
```bash
# High quality
./streamer/build/unistream ws://localhost:8080/ws --fps 60 --bitrate 8000

# Low bandwidth
./streamer/build/unistream ws://localhost:8080/ws --fps 15 --bitrate 1500
```

## Troubleshooting

| Problem | Solution |
|---------|----------|
| Tests hang/timeout | Already fixed - tests now have 10s timeout via `pytest-timeout` |
| "Failed to connect to X server" | Check `echo $DISPLAY`, ensure X11 not Wayland |
| No video in browser | Check C++ streamer shows "Viewer joined" in logs |
| High CPU usage | Lower FPS: `--fps 15` or reduce bitrate |
| Windows: black screen | Ensure not running over RDP (DXGI limitation) |
| Windows: firewall prompt | Allow Python and unistream.exe in Windows Firewall |

## Windows vs Linux

| Feature | Linux | Windows |
|---------|-------|---------|
| Screen capture | XCB + SHM | DXGI Desktop Duplication |
| Remote control | Yes (XTest) | No (streaming-only) |
| Build complexity | Medium | Medium-High |
| Dependencies | x264, X11, libdatachannel | x264, libdatachannel, Windows SDK |

**Note on Windows C++:** You said "there is no c++ in windows" — Windows absolutely supports C++. We use MSVC (Visual Studio compiler). The streamer is native C++ code that compiles to `.exe` using CMake.

## Development

```bash
# Install dev dependencies
pip install -r requirements.txt

# Run tests
pytest -q

# Run server only (for testing UI)
python -m uvicorn server:app --reload --port 8080
```

## License

MIT

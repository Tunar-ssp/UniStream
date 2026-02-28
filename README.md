# UniStream

Screen sharing over local network for university presentations. Built because the university had computers in a classroom but no projector. Teachers broadcast desktop to student computers via WebRTC. Fast and simple.
![UniStream Active Session](screenshots/waiting_screen.png)
![UniStream Active Session](screenshots/active_stream.png)

Windows: streaming only (no input control). Linux(currently not tested): streaming + remote mouse/keyboard control.

## Overview

UniStream enables educators to:
- **Stream their desktop** directly to student browsers (H.264 video codec)
- **Support multiple concurrent viewers** with peer-to-peer connections
- **Control who can present** via role-based access management
- **Chat and collaborate** through integrated messaging
- **Monitor connection quality** with real-time statistics (bitrate, FPS, latency)

No external cloud service required—everything runs on your local network.

### System Architecture

```
┌──────────────────┐                 ┌──────────────────┐
│  C++ Streamer    │                 │  Web Browsers    │
│  (Teacher PC)    │                 │  (Students)      │
│                  │                 │                  │
│ • Screen Capture ├─── WebRTC ──────┤ • H.264 Decode   │
│ • H.264 Encode   │   (P2P Media)    │ • Video Display  │
│ • Input Recv.    │                 │ • Chat           │
└────────┬─────────┘                 └────────┬─────────┘
         │                                    │
         │         WebSocket Signaling        │
         └────────────────┬────────────────────┘
                          │
                   ┌──────▼────────┐
                   │  Python Server │
                   │  (FastAPI)     │
                   │ :8080/ws       │
                   └────────────────┘
                   Peer coordination
```

**Three-tier Design:**
1. **C++ Streamer** (`streamer/`): Native performance — screen capture, video encoding, WebRTC media
2. **Python Signaling** (`server/`): WebSocket coordination — peer registration, message routing, state management
3. **Web Frontend** (`static/`): Modern UI — video playback, role management, chat, statistics

## Start
Open browser: http://TEACHER_IP:8080

Windows:
```
Download prebuilt: unistream.exe + server.exe
Run UniStream_Portable/UniStream.vbs
```

## File Structure

streamer/ - C++ native code
  src/main.cpp - Entry point, capture loop
  src/screen_capture.cpp/h - XCB (Linux), DXGI (Windows)
  src/encoder.cpp/h - H.264 encoding
  src/streamer.cpp/h - WebRTC peer management
  src/input_controller.cpp/h - Remote input (Linux only)
  CMakeLists.txt - Build config

server/ - Python FastAPI
  api.py - FastAPI app, HTTP routes
  ws.py - WebSocket endpoint
  routing.py - Message dispatch
  state.py - In-memory peer state
  config.py - Configuration
  security.py - Client ID validation

static/ - Browser UI
  index.html - Single page app
  js/ - app.js, signaling.js, webrtc.js, etc
  css/style.css - Styling

UniStream_Portable/ - Prebuilt distribution
## How to Run (Portable)

Windows users: double-click UniStream_Portable/UniStream.vbs
(for runing you only need this UniStream_Portable)
This runs UniStream.ps1 which:
1. Check that server.exe and unistream.exe exist
2. Start server.exe on port 8080
3. Start unistream.exe
Browser opens to http://localhost:8080/?role=teacher&share=false

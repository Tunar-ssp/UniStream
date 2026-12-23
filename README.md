![UniStream](docs/images/banner.png)

One of our university classrooms had computers but no projector. So I made this: the teacher shares their screen, and everyone else opens a link in the browser and watches it live.

It runs on the local network. Students don't install anything.

![A student's browser, watching my neural snake run on the other computer](docs/images/demo.gif)

This is what a student sees. The other computer is running my [neural snake](https://github.com/Tunar-ssp/neural-snake-from-scratch). The orange dot is the teacher's mouse.

## How it works

![The streamer captures and encodes the teacher's screen once and sends it to every student. The Python server only connects them and carries the chat](docs/images/how-it-works.png)

- `streamer/` is the C++ part. It captures the screen (DXGI on Windows, XCB on Linux), encodes it with x264 and sends it with libdatachannel.
- `server/` is a small FastAPI server. It helps the computers find each other and carries the chat. The video doesn't go through it.
- `static/` is the web page, in plain JavaScript.

Every frame is encoded once and the same data goes to everyone, so more students means more network traffic but not more encoding.

## What it does

- Up to 4K and 120 FPS. The teacher can change both while streaming
- Share the whole screen, or just one window from the browser
- Shows the teacher's mouse
- Chat and a list of who is connected
- If someone refreshes or joins late, the video comes back by itself
- `F` for fullscreen, `C` for chat

![The teacher's page](docs/images/teacher.png)

## Speed

![Most frames reach the student in under 100 ms, and encoding a frame takes 5 to 11 ms](docs/images/speed.png)

At 1080p the delay is usually about 76 ms. I measured it with the streamer, server and browser all on one 2-core Linux machine, so a real network adds a bit more.

720p isn't faster to encode than 1080p here, because the picture has to be scaled down first.

## Running it

**Windows:** download the repo and double-click `UniStream_Portable/UniStream.vbs`. The teacher's page opens, and the address for students is at the top.

**Linux:** you need CMake, a C++17 compiler, x264, the XCB/X11 dev packages and [libdatachannel](https://github.com/paullouisageneau/libdatachannel) (I used 0.25).

```bash
pip install -r requirements.txt
cmake -S streamer -B streamer/build -DCMAKE_BUILD_TYPE=Release
cmake --build streamer/build

python -m server                  # terminal 1
./streamer/build/unistream        # terminal 2
```

The teacher opens `http://localhost:8080/?role=teacher`.

## Problems

- There is no login. Anyone on the network can open the teacher's page, so don't use it on public Wi-Fi.
- No sound yet, only video.
- Students can't share their own screen. Browsers only allow that over HTTPS.

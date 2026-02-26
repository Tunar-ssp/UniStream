#!/bin/bash
# UniStream V2 Launcher
WS_URL=${1:-"ws://localhost:8080/ws"}

echo "--- Starting Signaling Server ---"
python3 server.py > server.log 2>&1 &
SERVER_PID=$!
echo $SERVER_PID > server.pid

sleep 2

echo "--- Starting C++ Streamer ---"
./streamer/build/unistream "$WS_URL" --fps 30 --bitrate 4000 > streamer.log 2>&1 &
STREAMER_PID=$!
echo $STREAMER_PID > streamer.pid

echo "UniStream is running!"
echo "Signaling: http://localhost:8080"
echo "Teacher: http://localhost:8080?role=teacher"
echo "Server PID: $SERVER_PID, Streamer PID: $STREAMER_PID"
echo "Logs available in server.log and streamer.log"

trap "kill $SERVER_PID $STREAMER_PID 2>/dev/null; rm -f server.pid streamer.pid; exit" INT TERM EXIT
wait

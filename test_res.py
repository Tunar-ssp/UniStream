import asyncio
import websockets
import json

async def mock_teacher():
    uri = "ws://localhost:8080/ws"
    async with websockets.connect(uri) as websocket:
        # Hello as teacher
        await websocket.send(json.dumps({"type": "viewer", "role": "teacher"}))
        
        # Wait for welcome
        welcome = await websocket.recv()
        print(f"Mock Teacher Welcome: {welcome}")
        
        # Send resolution change to 'teacher' (the C++ streamer)
        res_msg = {
            "type": "set_resolution",
            "target": "teacher",
            "res": "720p"
        }
        await websocket.send(json.dumps(res_msg))
        print("Sent set_resolution: 720p")
        
        await asyncio.sleep(1)

if __name__ == "__main__":
    asyncio.run(mock_teacher())

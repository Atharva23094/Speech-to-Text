
import asyncio
import json
import websockets


async def test_websocket():

    uri = "ws://127.0.0.1:8000/ws/transcribe"

    async with websockets.connect(uri) as websocket:

        print("Connected to WebSocket server!")

        # Receive connection confirmation
        response = await websocket.recv()
        print("Server:", json.loads(response))

        # Send a sample binary message
        audio_chunk = b"This is a sample audio chunk"

        await websocket.send(audio_chunk)

        # Receive acknowledgment
        response = await websocket.recv()

        print("Server acknowledgment:")
        print(json.loads(response))


asyncio.run(test_websocket())

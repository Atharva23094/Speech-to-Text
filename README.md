# Real-Time Speech-to-Text Application

A real-time Speech-to-Text application that converts spoken English into text using **Faster-Whisper (Whisper Large V3 Turbo)**. The application uses a React frontend and FastAPI backend, with WebSocket communication for streaming audio and receiving transcription results.

## Features

- Real-time speech-to-text conversion
- Microphone-based audio recording
- Live audio streaming using WebSockets
- Interim transcription while speaking
- Final transcription results
- Whisper Large V3 Turbo model
- Faster-Whisper for efficient inference
- Audio waveform visualization
- Recording status and transcription interface
- Copy transcribed text

## Technology Stack

### Frontend
- React
- TypeScript
- Vite
- Tailwind CSS
- Web Audio API
- WebSocket API

### Backend
- Python 3.10
- FastAPI
- Uvicorn
- Faster-Whisper
- Whisper Large V3 Turbo
- WebSockets

## Project Structure

```text
speech-to-text/
│
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   └── services/
│   │       └── speech_service.py
│   │
│   ├── requirements.txt
│   └── .env.example
│
├── frontend/
│   ├── src/
│   ├── public/
│   ├── package.json
│   ├── package-lock.json
│   └── index.html
│
├── .gitignore
└── README.md
```

## Prerequisites

Install the following before running the application:

| Software | Requirement |
|---|---|
| Python | 3.10 recommended |
| Node.js | LTS version |
| npm | Installed with Node.js |
| Git | Latest stable version |
| Microphone | Required for live recording |

Check your installations:

```powershell
python --version
node --version
npm --version
git --version
```

## Installation and Setup

### 1. Clone the Repository

```powershell
git clone https://github.com/YOUR-USERNAME/speech-to-text.git
```

Navigate to the project:

```powershell
cd speech-to-text
```

### 2. Backend Setup

Open a terminal in the project directory:

```powershell
cd backend
```

Create a Python virtual environment:

```powershell
python -m venv .venv
```

Activate the environment on Windows PowerShell:

```powershell
.\.venv\Scripts\Activate.ps1
```

If PowerShell blocks script execution, run:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
```

Then activate the environment again:

```powershell
.\.venv\Scripts\Activate.ps1
```

Upgrade pip:

```powershell
python -m pip install --upgrade pip
```

Install backend dependencies:

```powershell
pip install -r requirements.txt
```

### 3. Start the Backend Server

From the backend directory, start FastAPI:

```powershell
uvicorn app.main:app --reload
```

The command above assumes that the FastAPI instance is named `app` inside `backend/app/main.py`. If your actual entry point differs, use the corresponding module path.

The backend will typically be available at:

```text
http://127.0.0.1:8000
```

FastAPI documentation:

```text
http://127.0.0.1:8000/docs
```

Keep this terminal running.

### 4. Frontend Setup

Open a second terminal.

Navigate to the frontend directory:

```powershell
cd speech-to-text/frontend
```

Install frontend dependencies:

```powershell
npm install
```

Start the Vite development server:

```powershell
npm run dev
```

Vite will display the frontend URL in the terminal. It is typically:

```text
http://localhost:5173
```

Open that URL in your browser.

## Running the Application

Both servers must be running simultaneously.

| Component | Command | Typical URL |
|---|---|---|
| Backend | `uvicorn app.main:app --reload` | `http://127.0.0.1:8000` |
| Frontend | `npm run dev` | `http://localhost:5173` |

Allow microphone access when prompted by your browser.

## How It Works

1. The user opens the React frontend and grants microphone access.
2. The frontend captures audio using the Web Audio API.
3. Audio is processed into chunks and streamed to the backend through a WebSocket connection.
4. FastAPI receives the audio data.
5. Faster-Whisper processes the audio using the Whisper Large V3 Turbo model.
6. Interim transcription results are sent to the frontend while the user is speaking.
7. Final transcription results are displayed in the interface.

## Model Information

This project uses:

- **Model:** Whisper Large V3 Turbo
- **Inference Engine:** Faster-Whisper
- **Language:** English (`en`)

The model may need to be downloaded when the backend first loads it. This requires an internet connection and sufficient disk space.

The first startup can take longer than subsequent startups.

## Troubleshooting

### 1. Python or pip not recognized

Check that Python is installed and added to the system PATH.

```powershell
python --version
python -m pip --version
```

### 2. npm not recognized

Install Node.js and reopen PowerShell.

```powershell
node --version
npm --version
```

### 3. WebSocket connection failed

Check that:

- The backend server is running.
- The frontend WebSocket URL points to the correct backend address and port.
- The WebSocket endpoint matches the backend route.
- Firewall settings are not blocking the connection.

### 4. Microphone not working

- Allow microphone access in the browser.
- Check the operating system's microphone permissions.
- Use localhost or HTTPS for browser microphone access.

### 5. Model loading takes time

The model may need to download before its first use. Check your internet connection and backend terminal logs.

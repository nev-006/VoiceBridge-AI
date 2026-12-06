
# VoiceBridge AI 🌐

### Intelligent Multilingual Voice Communication Platform

VoiceBridge AI is a full-stack Generative AI application designed to simplify communication across language barriers using speech recognition, multilingual translation, intelligent AI responses, and neural text-to-speech.

## 🚀 Features

- AI Voice Assistant
- Live Two-Person Interpreter
- Smart Multilingual Translator
- Voice-to-Action Automation
- AI-Powered Reply Generation
- Conversation History
- Male and Female Neural Voices
- Language Explorer
- Customizable Settings

## 🌍 Supported Languages

- English
- Malayalam
- Hindi
- Tamil
- Telugu
- Kannada
- Bengali
- Marathi
- Arabic
- French

## 🛠️ Technology Stack

### Frontend
- React.js
- Vite
- JavaScript
- CSS
- Axios

### Backend
- Python
- FastAPI
- Google Gemini API
- Microsoft Edge TTS
- SQLite
- WebSocket

## 🧠 How It Works

1. User enters text or speaks through a microphone.
2. The application processes the input.
3. AI detects and understands the language.
4. Gemini generates a response or translation.
5. Edge TTS converts text into speech when requested.
6. The result is displayed or played to the user.

## 📁 Project Structure

VoiceBridge-AI/
- backend/
- frontend/
- .gitignore
- README.md

## ⚙️ Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/nev-006/VoiceBridge-AI.git
cd VoiceBridge-AI
```

### 2. Backend Setup

```bash
cd backend
python -m venv venv
```

Activate the environment on Windows:

```powershell
.\venv\Scripts\Activate.ps1
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Create a `.env` file in the backend folder and add your Gemini API key:

```env
GEMINI_API_KEY=your_api_key_here
```

Start the backend:

```bash
uvicorn app.main:app --reload
```

### 3. Frontend Setup

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

## 🔗 Application URLs

- Frontend: http://localhost:5173
- Backend: http://127.0.0.1:8000
- API Documentation: http://127.0.0.1:8000/docs

## 🔐 Security

- API keys are stored in backend environment variables.
- Environment files are excluded from Git uploads.
- Input validation and error handling are used.

## 🎯 Project Objective

To build an intelligent multilingual communication platform that combines Generative AI, speech recognition, translation, and voice automation in one application.

## 👨‍💻 Developer

Developed as a full-stack Generative AI project.

---

⭐ If you find this project interesting, consider giving it a star!

## 📸 Project Screenshots

### Overview Dashboard
![Dashboard](screenshots/dashboard.png)

### AI Voice Assistant
![Voice Assistant](screenshots/voice-assistant.png)

### Live Interpreter
![Live Interpreter](screenshots/live-interpreter.png)

### Smart Translator
![Translator](screenshots/translator.png)

### Voice-to-Action
![Voice to Action](screenshots/voice-to-action.png)
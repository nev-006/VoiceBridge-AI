import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import API, {
  WS_BASE_URL,
  clearConversations,
  fetchAnalytics,
  fetchConversationDetail,
  fetchConversations,
  fetchHealth,
  fetchLanguages,
  fetchProjectInfo,
  postAssistantMessage,
  postInterpreterTurn,
  postPodcast,
  postSpeechToText,
  postTranslation,
  postVoiceToAction,
  removeConversation,
} from "./api";
import heroWaveImg from "./assets/vb-hero-wave.jpg";
import studioPrismImg from "./assets/vb-studio-prism.jpg";
import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCopy,
  IconDashboard,
  IconGlobe,
  IconHeadphones,
  IconHistory,
  IconInterpreter,
  IconMenu,
  IconMic,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconSliders,
  IconSparkles,
  IconStop,
  IconSwap,
  IconTranslate,
  IconTrash,
  IconVolume,
} from "./components/Icons";
import { VoiceOrb } from "./components/VoiceOrb";
import {
  LANGUAGES,
  findLanguageByCode,
  findLanguageByName,
} from "./constants/languages";
import "./App.css";

const PREFS_STORAGE_KEY = "voicebridge_preferences_v2";

const DEFAULT_PREFS = {
  userName: "Neville",
  theme: "midnight",
  autoSpeak: false,
  autoSpeakInterpreter: true,
  useAiSttFallback: false,
  defaultSourceCode: "en-US",
  defaultResponseLang: "Malayalam",
  defaultTranslateTarget: "Malayalam",
  gender: "Female",
  ratePercent: 10,
};

function loadPreferences() {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    if (parsed.userName === "Alex") parsed.userName = "Neville";
    return { ...DEFAULT_PREFS, ...parsed };
  } catch {
    return DEFAULT_PREFS;
  }
}

function formatLanguageOption(item) {
  if (item.nativeName && item.nativeName !== item.name) {
    return `${item.flag} ${item.name} (${item.nativeName})`;
  }
  return `${item.flag} ${item.name}`;
}

function formatRateString(ratePercent) {
  const num = Number(ratePercent) || 0;
  return num >= 0 ? `+${num}%` : `${num}%`;
}

function formatDateTime(isoString) {
  if (!isoString) return "";
  try {
    return new Date(isoString).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return isoString;
  }
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function extractErrorMessage(err, fallback = "Something went wrong. Please try again.") {
  const detail = err?.response?.data?.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    return detail
      .map((item) => (typeof item === "string" ? item : item?.msg || JSON.stringify(item)))
      .join("; ");
  }
  if (detail && typeof detail === "object") {
    return detail.msg || detail.message || JSON.stringify(detail);
  }
  if (typeof err?.message === "string" && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

const NAV_GROUPS = [
  {
    label: "Workspace",
    items: [
      { id: "overview", label: "Overview", icon: IconDashboard },
      { id: "assistant", label: "AI Voice Assistant", icon: IconMic },
      { id: "interpreter", label: "Live Interpreter", icon: IconInterpreter },
      { id: "translator", label: "Smart Translator", icon: IconTranslate },
    ],
  },
  {
    label: "Intelligence",
    items: [
      { id: "podcast", label: "AI Podcast", icon: IconHeadphones },
      { id: "composer", label: "Voice-to-Action", icon: IconSparkles },
      { id: "history", label: "Conversations", icon: IconHistory },
      { id: "studio", label: "Voice Studio", icon: IconSliders },
      { id: "languages", label: "Language Explorer", icon: IconGlobe },
    ],
  },
  {
    label: "System",
    items: [{ id: "settings", label: "Settings", icon: IconSettings }],
  },
];

const VIEW_TITLES = {
  overview: { subtitle: "COMMAND CENTER", title: "Overview" },
  assistant: { subtitle: "MULTILINGUAL VOICE ENGINE", title: "AI Voice Assistant" },
  interpreter: { subtitle: "REAL-TIME DUAL SPEECH", title: "Live Interpreter" },
  translator: { subtitle: "CONTEXTUAL NEURAL TRANSLATION", title: "Smart Translator" },
  podcast: { subtitle: "DUAL-VOICE NEURAL AUDIO SHOW", title: "AI Podcast Studio" },
  composer: { subtitle: "SPOKEN NOTE TO TASKS & REPLY", title: "Voice-to-Action" },
  history: { subtitle: "PERSISTENT ARCHIVE", title: "Conversations" },
  studio: { subtitle: "EDGE NEURAL SYNTHESIS", title: "Voice Studio" },
  languages: { subtitle: "10 SUPPORTED LANGUAGES", title: "Language Explorer" },
  settings: { subtitle: "WORKSPACE & AUDIO CONFIG", title: "Settings" },
};

function App() {
  const initialPrefs = useMemo(() => loadPreferences(), []);

  // Navigation & Layout
  const [activeView, setActiveView] = useState("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Preferences
  const [prefs, setPrefs] = useState(initialPrefs);

  // Core Voice & Assistant State (preserving all original capabilities)
  const [message, setMessage] = useState("");
  const [lastSubmittedMessage, setLastSubmittedMessage] = useState("");
  const [sourceLanguage, setSourceLanguage] = useState(initialPrefs.defaultSourceCode);
  const [language, setLanguage] = useState(initialPrefs.defaultResponseLang);
  const [translateSourceLang, setTranslateSourceLang] = useState("English");
  const [targetLanguage, setTargetLanguage] = useState(
    initialPrefs.defaultTranslateTarget === "English"
      ? "Malayalam"
      : initialPrefs.defaultTranslateTarget
  );
  const [gender, setGender] = useState(initialPrefs.gender);
  const [ratePercent, setRatePercent] = useState(initialPrefs.ratePercent);

  const [conversationId, setConversationId] = useState(null);
  const [response, setResponse] = useState("");
  const [correctedMessage, setCorrectedMessage] = useState("");
  const [detectedLanguage, setDetectedLanguage] = useState("");
  const [detectedCode, setDetectedCode] = useState("");
  const [detectionConfidence, setDetectionConfidence] = useState("");
  const [translatedText, setTranslatedText] = useState("");
  const [detectedSourceLang, setDetectedSourceLang] = useState("");

  // Operational States
  const [loading, setLoading] = useState(false);
  const [translateLoading, setTranslateLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBins, setAudioBins] = useState([]);
  const [copiedId, setCopiedId] = useState("");

  // Backend Data States
  const [health, setHealth] = useState({
    status: "checking",
    gemini: "Checking",
    tts: "Edge TTS",
    database: "SQLite",
    version: "2.0.0",
  });
  const [projectInfo, setProjectInfo] = useState(null);
  const [languageCatalog, setLanguageCatalog] = useState(LANGUAGES);
  const [conversations, setConversations] = useState([]);
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [historySearch, setHistorySearch] = useState("");
  const [analytics, setAnalytics] = useState({
    total_conversations: 0,
    total_messages: 0,
    assistant_interactions: 0,
    translations: 0,
    interpreter_turns: 0,
    tts_generations: 0,
    stt_transcriptions: 0,
    language_usage: [],
    daily_activity: [],
    recent_activity: [],
  });

  // Live Interpreter State
  const [personALang, setPersonALang] = useState("English");
  const [personBLang, setPersonBLang] = useState("Malayalam");
  const [personAText, setPersonAText] = useState("");
  const [personBText, setPersonBText] = useState("");
  const [interpreterTurns, setInterpreterTurns] = useState([]);
  const [interpreterListeningFor, setInterpreterListeningFor] = useState(null);
  const [interpreterLoading, setInterpreterLoading] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  // Voice-to-Action Composer State
  const [actionNote, setActionNote] = useState("");
  const [actionTargetLang, setActionTargetLang] = useState(initialPrefs.defaultResponseLang);
  const [actionTone, setActionTone] = useState("Professional");
  const [actionChannel, setActionChannel] = useState("WhatsApp");
  const [actionLoading, setActionLoading] = useState(false);
  const [actionResult, setActionResult] = useState(null);
  const [checkedTasks, setCheckedTasks] = useState({});

  // AI Podcast Studio State
  const [podcastTopic, setPodcastTopic] = useState("");
  const [podcastLang, setPodcastLang] = useState(initialPrefs.defaultResponseLang);
  const [podcastStyle, setPodcastStyle] = useState("Conversational");
  const [podcastTurns, setPodcastTurns] = useState(6);
  const [podcastSentences, setPodcastSentences] = useState(2);
  const [podcastLoading, setPodcastLoading] = useState(false);
  const [podcastEpisode, setPodcastEpisode] = useState(null);
  const [podcastPlayingIndex, setPodcastPlayingIndex] = useState(-1);

  // Refs
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);
  const audioCacheRef = useRef({});
  const podcastActiveRef = useRef(false);
  const playPodcastTurnRef = useRef(null);
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const analyserRafRef = useRef(null);
  const audioContextRef = useRef(null);
  const wsRef = useRef(null);
  const speakTextRef = useRef(null);
  const submitInterpreterTurnRef = useRef(null);
  const autoSpeakInterpreterRef = useRef(initialPrefs.autoSpeakInterpreter);
  const mutedRef = useRef(false);

  // Apply theme & persist prefs
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", prefs.theme || "midnight");
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota issues
    }
  }, [prefs]);

  const refreshBackendData = useCallback(async (searchTerm = "") => {
    try {
      const [h, convs, stats] = await Promise.all([
        fetchHealth().catch(() => ({
          status: "offline",
          gemini: "Unavailable",
          tts: "Unavailable",
          database: "Offline",
          version: "2.0.0",
        })),
        fetchConversations(searchTerm).catch(() => ({ conversations: [] })),
        fetchAnalytics().catch(() => null),
      ]);
      setHealth(h);
      setConversations(convs.conversations || []);
      if (stats) setAnalytics(stats);
    } catch {
      // Handled per-request
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchHealth().catch(() => ({
        status: "offline",
        gemini: "Unavailable",
        tts: "Unavailable",
        database: "Offline",
        version: "2.0.0",
      })),
      fetchConversations("").catch(() => ({ conversations: [] })),
      fetchAnalytics().catch(() => null),
      fetchLanguages().catch(() => null),
      fetchProjectInfo().catch(() => null),
    ]).then(([h, convs, stats, langData, info]) => {
      if (!active) return;
      setHealth(h);
      setConversations(convs.conversations || []);
      if (stats) setAnalytics(stats);
      if (Array.isArray(langData?.catalog) && langData.catalog.length > 0) {
        setLanguageCatalog(
          langData.catalog.map((item) => ({
            ...findLanguageByName(item.name),
            ...item,
          }))
        );
      }
      if (info) setProjectInfo(info);
    });
    return () => {
      active = false;
    };
  }, []);

  // Recording duration timer
  useEffect(() => {
    if (!listening && !interpreterListeningFor) return undefined;
    const timer = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    return () => {
      window.clearInterval(timer);
      setRecordingSeconds(0);
    };
  }, [listening, interpreterListeningFor]);

  // Live Interpreter WebSocket connection
  useEffect(() => {
    let closedByUser = false;
    let reconnectTimer = null;

    const connect = () => {
      try {
        const ws = new WebSocket(`${WS_BASE_URL}/ws/interpreter`);
        wsRef.current = ws;

        ws.onopen = () => setWsConnected(true);
        ws.onclose = () => {
          setWsConnected(false);
          if (!closedByUser) {
            reconnectTimer = window.setTimeout(connect, 4000);
          }
        };
        ws.onerror = () => setWsConnected(false);
        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload.event === "interpretation") {
              setInterpreterLoading(false);
              if (payload.conversation_id) setConversationId(payload.conversation_id);
              setInterpreterTurns((prev) => [payload, ...prev]);
              refreshBackendData(historySearch);
              if (
                autoSpeakInterpreterRef.current &&
                !mutedRef.current &&
                payload.translated_text
              ) {
                speakTextRef.current?.(payload.translated_text, payload.target_language);
              }
            } else if (payload.event === "error") {
              setInterpreterLoading(false);
              setVoiceError(payload.detail || "Live interpretation error.");
            }
          } catch {
            setInterpreterLoading(false);
          }
        };
      } catch {
        setWsConnected(false);
      }
    };

    connect();
    return () => {
      closedByUser = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, [historySearch, refreshBackendData]);

  // Stop audio playback & cleanup
  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setSpeaking(false);
  }, []);

  const stopVisualizer = useCallback(() => {
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setAudioBins([]);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopSpeaking();
      stopVisualizer();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore
        }
      }
    };
  }, [stopSpeaking, stopVisualizer]);

  // Audio cache & TTS playback
  const getAudioBlob = useCallback(
    (text, selectedLanguage, selectedGender = gender, selectedRate = formatRateString(ratePercent)) => {
      const key = JSON.stringify([text, selectedLanguage, selectedGender, selectedRate]);
      if (!audioCacheRef.current[key]) {
        audioCacheRef.current[key] = API.post(
          "/tts",
          {
            text,
            language: selectedLanguage,
            gender: selectedGender,
            rate: selectedRate,
          },
          { responseType: "blob" }
        )
          .then((res) => res.data)
          .catch((err) => {
            delete audioCacheRef.current[key];
            throw err;
          });
      }
      return audioCacheRef.current[key];
    },
    [gender, ratePercent]
  );

  const warmupSpeech = useCallback(
    (text, selectedLanguage) => {
      if (!text?.trim()) return;
      getAudioBlob(text, selectedLanguage).catch(() => {});
    },
    [getAudioBlob]
  );

  const speakText = useCallback(
    async (text, selectedLanguage) => {
      if (!text?.trim()) {
        setVoiceError("No text available for voice output.");
        return;
      }
      if (muted) return;

      stopSpeaking();
      setSpeaking(true);
      setVoiceError("");

      try {
        const audioBlob = await getAudioBlob(text, selectedLanguage);
        const audioUrl = URL.createObjectURL(audioBlob);
        audioUrlRef.current = audioUrl;

        const audio = new Audio(audioUrl);
        audioRef.current = audio;

        audio.onended = () => stopSpeaking();
        audio.onerror = () => {
          stopSpeaking();
          setVoiceError("Unable to play generated audio.");
        };

        await audio.play();
      } catch (err) {
        stopSpeaking();
        if (err?.name === "NotAllowedError") {
          setVoiceError("Tap Listen or Play to allow audio playback on this mobile browser.");
          return;
        }
        setVoiceError(extractErrorMessage(err, "Unable to generate speech. Check backend connection."));
      }
    },
    [getAudioBlob, muted, stopSpeaking]
  );

  // Real-time Microphone Visualization Helper
  const startAudioMeter = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioContextRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteFrequencyData(data);
          const bins = Array.from({ length: 24 }, (_, idx) => {
            const val = data[idx % data.length] || 0;
            return Math.max(0.16, Math.min(1, val / 190));
          });
          setAudioBins(bins);
          analyserRafRef.current = requestAnimationFrame(tick);
        };
        tick();
      }
      return stream;
    } catch {
      return null;
    }
  };

  // Start AI Audio Recording fallback (/speech-to-text)
  const startAiAudioCapture = async (langCode, onTranscriptReady) => {
    setVoiceError("");
    if (
      typeof window !== "undefined" &&
      !window.isSecureContext &&
      window.location.hostname !== "localhost" &&
      window.location.hostname !== "127.0.0.1"
    ) {
      setVoiceError(
        "Microphone access on mobile browsers requires HTTPS (or localhost). Text input, translation, and voice playback still work."
      );
      return;
    }
    const stream = await startAudioMeter();
    if (!stream || typeof MediaRecorder === "undefined") {
      setVoiceError("Microphone access denied or audio recording is not supported in this browser.");
      return;
    }

    audioChunksRef.current = [];
    const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
    const chosenType =
      typeof MediaRecorder.isTypeSupported === "function"
        ? candidates.find((t) => MediaRecorder.isTypeSupported(t)) || ""
        : "";
    const recorder = chosenType ? new MediaRecorder(stream, { mimeType: chosenType }) : new MediaRecorder(stream);
    const actualMime = (recorder.mimeType || chosenType || "audio/mp4").split(";")[0];
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
    };

    recorder.onstop = async () => {
      setListening(false);
      setInterpreterListeningFor(null);
      stopVisualizer();

      const blob = new Blob(audioChunksRef.current, { type: actualMime });
      if (blob.size < 400) return;

      try {
        setLoading(true);
        const base64 = await blobToBase64(blob);
        const langObj = findLanguageByCode(langCode);
        const stt = await postSpeechToText({
          audio_base64: base64,
          mime_type: actualMime,
          language: langObj.name,
        });
        if (stt.transcript) {
          onTranscriptReady(stt.transcript);
        } else {
          setVoiceError("No clear speech detected in recording.");
        }
      } catch (err) {
        setVoiceError(extractErrorMessage(err, "AI speech transcription failed."));
      } finally {
        setLoading(false);
      }
    };

    setListening(true);
    recorder.start();
  };

  // Primary Microphone Start (Web Speech API + optional Gemini AI Audio fallback)
  const startListening = async () => {
    setVoiceError("");
    stopSpeaking();

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (prefs.useAiSttFallback || !SpeechRecognition) {
      const prev = message.trim();
      await startAiAudioCapture(sourceLanguage, (transcript) => {
        setMessage(prev ? `${prev} ${transcript}` : transcript);
      });
      return;
    }

    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.lang = sourceLanguage;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    const baseText = message.trim();
    let capturedAny = false;

    recognition.onstart = () => {
      setListening(true);
    };

    recognition.onresult = (event) => {
      let combined = "";
      for (let i = 0; i < event.results.length; i += 1) {
        combined += event.results[i][0].transcript;
      }
      if (combined.trim()) {
        capturedAny = true;
        setMessage(baseText ? `${baseText} ${combined.trim()}` : combined.trim());
      }
    };

    recognition.onerror = (event) => {
      setListening(false);
      if (event.error === "aborted" || (event.error === "no-speech" && capturedAny)) {
        return;
      }
      if (event.error === "no-speech") {
        setVoiceError("No speech detected. Speak closer to the mic or type your message below.");
        return;
      }
      setVoiceError(
        `Browser mic error (${event.error}). Click "Use AI Mic" to record with Gemini Audio instead.`
      );
    };

    recognition.onend = () => {
      setListening(false);
    };

    try {
      recognition.start();
    } catch (err) {
      setListening(false);
      stopVisualizer();
      setVoiceError("Unable to start microphone: " + err.message);
    }
  };

  const stopListening = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
    }
    setListening(false);
    setInterpreterListeningFor(null);
    stopVisualizer();
  };

  // Send message to Gemini (/message)
  const sendMessage = async (overrideText, autoSpeakOverride) => {
    const textToSend = typeof overrideText === "string" ? overrideText : message;
    const shouldAutoSpeak =
      typeof autoSpeakOverride === "boolean" ? autoSpeakOverride : prefs.autoSpeak;

    if (!textToSend.trim()) {
      setVoiceError("Please enter or speak a message first.");
      return;
    }

    setVoiceError("");
    setLoading(true);
    setLastSubmittedMessage(textToSend);
    setResponse("");
    setCorrectedMessage("");
    setDetectedLanguage("");
    setDetectedCode("");
    setDetectionConfidence("");
    stopSpeaking();

    try {
      const data = await postAssistantMessage({
        text: textToSend,
        target_language: language,
        source_language: findLanguageByCode(sourceLanguage).name,
        conversation_id: conversationId,
      });

      setConversationId(data.conversation_id || conversationId);
      setDetectedLanguage(data.detected_language || "Unknown");
      setDetectedCode(data.detected_code || "");
      setDetectionConfidence(data.detection_confidence || "");
      setCorrectedMessage(data.corrected_message || textToSend);
      setResponse(data.response);

      refreshBackendData(historySearch);

      if (shouldAutoSpeak && !muted) {
        await speakText(data.response, language);
      } else {
        warmupSpeech(data.response, language);
      }
    } catch (err) {
      setVoiceError(extractErrorMessage(err, "Unable to reach VoiceBridge backend."));
    } finally {
      setLoading(false);
    }
  };

  // Smart Translation (/translate)
  const translateMessage = async () => {
    if (!message.trim()) {
      setVoiceError("Please enter text to translate.");
      return;
    }

    setVoiceError("");
    setTranslateLoading(true);
    setTranslatedText("");
    setDetectedSourceLang("");
    stopSpeaking();

    try {
      const data = await postTranslation({
        text: message,
        source_language: translateSourceLang,
        target_language: targetLanguage,
        conversation_id: conversationId,
      });
      setConversationId(data.conversation_id || conversationId);
      setTranslatedText(data.translated_text);
      setDetectedSourceLang(data.detected_source_language || translateSourceLang);
      warmupSpeech(data.translated_text, targetLanguage);
      refreshBackendData(historySearch);
    } catch (err) {
      setVoiceError(extractErrorMessage(err, "Translation failed. Please try again."));
    } finally {
      setTranslateLoading(false);
    }
  };

  const swapTranslationLanguages = () => {
    const prevSource = translateSourceLang;
    const prevTarget = targetLanguage;
    setTranslateSourceLang(prevTarget);
    setTargetLanguage(prevSource);
    if (translatedText.trim()) {
      setMessage(translatedText);
      setTranslatedText(message);
    }
  };

  // Live Interpreter turn submission (WebSocket with REST fallback)
  const submitInterpreterTurn = useCallback(
    async (speakerLabel, overrideText) => {
      const isA = speakerLabel === "Person A";
      const text = (
        typeof overrideText === "string"
          ? overrideText
          : isA
            ? personAText
            : personBText
      ).trim();
      const srcLang = isA ? personALang : personBLang;
      const tgtLang = isA ? personBLang : personALang;

      if (!text) {
        setVoiceError(`Enter or speak a message for ${speakerLabel}.`);
        return;
      }

      setVoiceError("");
      setInterpreterLoading(true);
      if (isA) setPersonAText("");
      else setPersonBText("");

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            action: "interpret",
            text,
            speaker_label: speakerLabel,
            source_language: srcLang,
            target_language: tgtLang,
            conversation_id: conversationId,
            include_history: true,
          })
        );
        return;
      }

      try {
        const turn = await postInterpreterTurn({
          text,
          speaker_label: speakerLabel,
          source_language: srcLang,
          target_language: tgtLang,
          conversation_id: conversationId,
          include_history: true,
        });
        if (turn.conversation_id) setConversationId(turn.conversation_id);
        setInterpreterTurns((prev) => [turn, ...prev]);
        refreshBackendData(historySearch);
        if (prefs.autoSpeakInterpreter && !muted && turn.translated_text) {
          await speakText(turn.translated_text, turn.target_language);
        }
      } catch (err) {
        setVoiceError(extractErrorMessage(err, "Interpreter failed."));
      } finally {
        setInterpreterLoading(false);
      }
    },
    [
      conversationId,
      historySearch,
      muted,
      personALang,
      personAText,
      personBLang,
      personBText,
      prefs.autoSpeakInterpreter,
      refreshBackendData,
      speakText,
    ]
  );

  useEffect(() => {
    speakTextRef.current = speakText;
    submitInterpreterTurnRef.current = submitInterpreterTurn;
    autoSpeakInterpreterRef.current = prefs.autoSpeakInterpreter;
    mutedRef.current = muted;
  }, [muted, prefs.autoSpeakInterpreter, speakText, submitInterpreterTurn]);

  const startInterpreterMic = async (speakerLabel) => {
    const langName = speakerLabel === "Person A" ? personALang : personBLang;
    const langObj = findLanguageByName(langName);
    stopSpeaking();
    setInterpreterListeningFor(speakerLabel);

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (prefs.useAiSttFallback || !SpeechRecognition) {
      await startAiAudioCapture(langObj.code, (transcript) => {
        if (prefs.autoSpeakInterpreter) {
          submitInterpreterTurnRef.current?.(speakerLabel, transcript);
        } else if (speakerLabel === "Person A") {
          setPersonAText(transcript);
        } else {
          setPersonBText(transcript);
        }
      });
      return;
    }

    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.lang = langObj.code;
    recognition.continuous = false;
    recognition.interimResults = true;

    let latestTranscript = "";

    recognition.onstart = () => {};
    recognition.onresult = (event) => {
      let t = "";
      for (let i = 0; i < event.results.length; i += 1) {
        t += event.results[i][0].transcript;
      }
      latestTranscript = t.trim();
      if (speakerLabel === "Person A") setPersonAText(latestTranscript);
      else setPersonBText(latestTranscript);
    };
    recognition.onerror = (event) => {
      setInterpreterListeningFor(null);
      if (event.error !== "aborted" && event.error !== "no-speech") {
        setVoiceError(`Browser mic error (${event.error}). Try switching to AI Audio STT in Settings.`);
      }
    };
    recognition.onend = () => {
      setInterpreterListeningFor(null);
      if (prefs.autoSpeakInterpreter && latestTranscript) {
        submitInterpreterTurnRef.current?.(speakerLabel, latestTranscript);
      }
    };
    recognition.start();
  };

  const composeActionsFromNote = async () => {
    if (!actionNote.trim()) {
      setVoiceError("Speak or enter a voice note first.");
      return;
    }
    setVoiceError("");
    setActionLoading(true);
    setActionResult(null);
    setCheckedTasks({});
    stopSpeaking();

    try {
      const data = await postVoiceToAction({
        text: actionNote,
        target_language: actionTargetLang,
        tone: actionTone,
        channel: actionChannel,
        conversation_id: conversationId,
      });
      if (data.conversation_id) setConversationId(data.conversation_id);
      setActionResult(data);
      warmupSpeech(data.draft_reply, actionTargetLang);
      refreshBackendData(historySearch);
    } catch (err) {
      setVoiceError(extractErrorMessage(err, "Unable to compose voice actions."));
    } finally {
      setActionLoading(false);
    }
  };

  const startComposerMic = async () => {
    setVoiceError("");
    stopSpeaking();
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (prefs.useAiSttFallback || !SpeechRecognition) {
      const prev = actionNote.trim();
      await startAiAudioCapture(sourceLanguage, (transcript) => {
        setActionNote(prev ? `${prev} ${transcript}` : transcript);
      });
      return;
    }

    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.lang = sourceLanguage;
    recognition.continuous = false;
    recognition.interimResults = true;
    const baseText = actionNote.trim();

    recognition.onstart = () => {
      setListening(true);
    };
    recognition.onresult = (event) => {
      let combined = "";
      for (let i = 0; i < event.results.length; i += 1) {
        combined += event.results[i][0].transcript;
      }
      if (combined.trim()) {
        setActionNote(baseText ? `${baseText} ${combined.trim()}` : combined.trim());
      }
    };
    recognition.onerror = (event) => {
      setListening(false);
      if (event.error !== "aborted" && event.error !== "no-speech") {
        setVoiceError(`Speech recognition error (${event.error}).`);
      }
    };
    recognition.onend = () => {
      setListening(false);
    };
    recognition.start();
  };

  const stopPodcast = useCallback(() => {
    podcastActiveRef.current = false;
    setPodcastPlayingIndex(-1);
    stopSpeaking();
  }, [stopSpeaking]);

  const playPodcastTurn = useCallback(
    async (episode, index) => {
      if (!episode || !Array.isArray(episode.script) || index >= episode.script.length) {
        podcastActiveRef.current = false;
        setPodcastPlayingIndex(-1);
        stopSpeaking();
        return;
      }
      if (!podcastActiveRef.current || mutedRef.current) return;

      const line = episode.script[index];
      setPodcastPlayingIndex(index);

      // Pre-fetch next speaker line in background for smooth handoff
      const nextLine = episode.script[index + 1];
      if (nextLine) {
        getAudioBlob(nextLine.text, episode.target_language, nextLine.gender).catch(() => {});
      }

      stopSpeaking();
      setSpeaking(true);
      setVoiceError("");

      try {
        const audioBlob = await getAudioBlob(line.text, episode.target_language, line.gender);
        if (!podcastActiveRef.current) {
          setSpeaking(false);
          return;
        }
        const audioUrl = URL.createObjectURL(audioBlob);
        audioUrlRef.current = audioUrl;
        const audio = new Audio(audioUrl);
        audioRef.current = audio;

        audio.onended = () => {
          if (podcastActiveRef.current) {
            playPodcastTurnRef.current?.(episode, index + 1);
          } else {
            stopSpeaking();
            setPodcastPlayingIndex(-1);
          }
        };
        audio.onerror = () => {
          stopPodcast();
          setVoiceError("Unable to play podcast audio.");
        };

        await audio.play();
      } catch (err) {
        stopPodcast();
        setVoiceError(extractErrorMessage(err, "Unable to generate podcast speech."));
      }
    },
    [getAudioBlob, stopPodcast, stopSpeaking]
  );

  useEffect(() => {
    playPodcastTurnRef.current = playPodcastTurn;
  }, [playPodcastTurn]);

  const startPodcastPlayback = (episode, startIndex = 0) => {
    if (!episode?.script?.length) return;
    if (muted) {
      setVoiceError("Audio is muted. Unmute audio to listen to the podcast.");
      return;
    }
    podcastActiveRef.current = true;
    playPodcastTurn(episode, startIndex);
  };

  const generatePodcast = async () => {
    if (!podcastTopic.trim()) {
      setVoiceError("Enter a topic or paste notes for your podcast episode.");
      return;
    }
    stopPodcast();
    setVoiceError("");
    setPodcastLoading(true);
    setPodcastEpisode(null);

    try {
      const data = await postPodcast({
        topic: podcastTopic,
        target_language: podcastLang,
        style: podcastStyle,
        turns: Number(podcastTurns) || 6,
        sentences_per_turn: Number(podcastSentences) || 2,
        conversation_id: conversationId,
      });
      if (data.conversation_id) setConversationId(data.conversation_id);
      setPodcastEpisode(data);
      if (data.script?.[0]) {
        getAudioBlob(data.script[0].text, data.target_language, data.script[0].gender).catch(
          () => {}
        );
      }
      refreshBackendData(historySearch);
    } catch (err) {
      setVoiceError(extractErrorMessage(err, "Unable to generate AI podcast."));
    } finally {
      setPodcastLoading(false);
    }
  };

  const startNewConversation = () => {
    stopPodcast();
    setConversationId(null);
    setMessage("");
    setLastSubmittedMessage("");
    setResponse("");
    setCorrectedMessage("");
    setDetectedLanguage("");
    setDetectedCode("");
    setDetectionConfidence("");
    setTranslatedText("");
    setVoiceError("");
    stopSpeaking();
    setActiveView("assistant");
    setMobileMenuOpen(false);
  };

  const handleCopy = async (text, id) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(""), 1800);
    } catch {
      setVoiceError("Clipboard permission denied.");
    }
  };

  const handleOpenConversation = async (convId) => {
    try {
      const detail = await fetchConversationDetail(convId);
      setSelectedConversation(detail);
    } catch {
      setVoiceError("Unable to load conversation details.");
    }
  };

  const handleDeleteConversation = async (convId) => {
    try {
      await removeConversation(convId);
      if (selectedConversation?.id === convId) setSelectedConversation(null);
      if (conversationId === convId) setConversationId(null);
      refreshBackendData(historySearch);
    } catch {
      setVoiceError("Unable to delete conversation.");
    }
  };

  const handleClearAllHistory = async () => {
    try {
      await clearConversations();
      setSelectedConversation(null);
      setConversationId(null);
      refreshBackendData("");
    } catch {
      setVoiceError("Unable to clear conversation history.");
    }
  };

  // Compute VoiceOrb visual state
  const orbState = voiceError
    ? "error"
    : listening
      ? "listening"
      : loading
        ? response
          ? "responding"
          : "processing"
        : speaking
          ? "speaking"
          : "idle";

  const isBackendOnline = health.status === "healthy";
  const currentVoiceMeta = findLanguageByName(language);
  const viewMeta = VIEW_TITLES[activeView] || VIEW_TITLES.overview;

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${mobileMenuOpen ? "visible" : ""}`}
        onClick={() => setMobileMenuOpen(false)}
      />

      {/* LEFT NAVIGATION SIDEBAR */}
      <aside
        className={`sidebar ${sidebarCollapsed ? "collapsed" : ""} ${
          mobileMenuOpen ? "mobile-open" : ""
        }`}
      >
        <div className="sidebar-top">
          <div className="brand">
            <div className="brand-icon">
              <img
                src={studioPrismImg}
                alt="VoiceBridge AI Emblem"
                className="brand-prism-img"
              />
            </div>
            <div className="brand-text">
              <h2>VoiceBridge</h2>
              <span>AI Studio</span>
            </div>
          </div>

          <button
            type="button"
            className="collapse-btn"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? <IconChevronRight /> : <IconChevronLeft />}
          </button>
        </div>

        <button
          type="button"
          className="new-chat-button"
          onClick={startNewConversation}
        >
          <IconPlus size={16} />
          <span className="new-chat-label">New Session</span>
        </button>

        <nav className="sidebar-nav" aria-label="Primary Navigation">
          {NAV_GROUPS.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-group-label">{group.label}</p>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`sidebar-link ${activeView === item.id ? "active" : ""}`}
                    onClick={() => {
                      setActiveView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    title={item.label}
                  >
                    <span className="nav-icon">
                      <Icon size={18} />
                    </span>
                    <span className="nav-label">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="profile-pill">
            <div className="profile-avatar">
              {(prefs.userName || "N").charAt(0).toUpperCase()}
            </div>
            <div className="profile-meta">
              <p className="profile-name">{prefs.userName || "Neville"}</p>
              <div className="profile-status">
                <span className={`online-dot ${isBackendOnline ? "" : "offline"}`} />
                <span>{isBackendOnline ? "AI Connected" : "Backend Offline"}</span>
              </div>
            </div>
          </div>
          <span className="version">v{health.version || "2.0"}</span>
        </div>
      </aside>

      {/* MAIN WORKSPACE */}
      <main className="main-content">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
            >
              <IconMenu />
            </button>
            <div>
              <p className="topbar-subtitle">{viewMeta.subtitle}</p>
              <h2>{viewMeta.title}</h2>
            </div>
          </div>
        </header>

        {voiceError && (
          <div className="error-banner" role="alert">
            <span>{voiceError}</span>
            <button
              type="button"
              className="small-action-button"
              onClick={() => setVoiceError("")}
            >
              Dismiss
            </button>
          </div>
        )}

        {/* 1. OVERVIEW / DASHBOARD */}
        {activeView === "overview" && (
          <section className="page-view">
            <div className="welcome-section">
              <img
                src={heroWaveImg}
                alt=""
                className="welcome-backdrop"
                aria-hidden="true"
              />
              <div className="welcome-scrim" />

              <div className="welcome-copy">
                <span className="card-kicker">
                  <IconSparkles size={14} /> INTELLIGENT VOICE PLATFORM
                </span>
                <h1>
                  {getGreeting()}, {prefs.userName || "Neville"}.
                  <br />
                  Bridge every language in real time.
                </h1>
                <p>
                  Speak naturally across 10 languages with Gemini contextual
                  understanding, automatic language detection, grammar correction,
                  and neural Edge TTS voices.
                </p>
                <div className="welcome-cta-row">
                  <button
                    type="button"
                    className="vb-btn vb-btn-primary"
                    onClick={() => setActiveView("assistant")}
                  >
                    <IconMic size={16} /> Launch Voice Assistant
                  </button>
                  <button
                    type="button"
                    className="vb-btn vb-btn-ghost"
                    onClick={() => setActiveView("interpreter")}
                  >
                    <IconInterpreter size={16} /> Open Live Interpreter
                  </button>
                  <button
                    type="button"
                    className="vb-btn vb-btn-ghost"
                    onClick={() => setActiveView("translator")}
                  >
                    <IconTranslate size={16} /> Smart Translator
                  </button>
                </div>
              </div>

              <div className="welcome-visual-card">
                <img
                  src={studioPrismImg}
                  alt="VoiceBridge Neural Acoustic Core"
                  className="prism-showcase-img"
                />
                <div className="prism-caption">
                  <strong>Neural Voice Core Active</strong>
                </div>
              </div>
            </div>

            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-head">
                  <span>Total Conversations</span>
                  <span className="stat-icon">
                    <IconHistory size={16} />
                  </span>
                </div>
                <div className="stat-value">{analytics.total_conversations}</div>
              </div>

              <div className="stat-card">
                <div className="stat-head">
                  <span>Supported Languages</span>
                  <span className="stat-icon cyan">
                    <IconGlobe size={16} />
                  </span>
                </div>
                <div className="stat-value">{languageCatalog.length}</div>
                <span className="stat-sub">Indian, Arabic & European</span>
              </div>

              <div className="stat-card">
                <div className="stat-head">
                  <span>AI & Voice Runs</span>
                  <span className="stat-icon">
                    <IconMic size={16} />
                  </span>
                </div>
                <div className="stat-value">
                  {analytics.assistant_interactions + analytics.tts_generations}
                </div>
                <span className="stat-sub">
                  {analytics.assistant_interactions} replies · {analytics.tts_generations} audio
                </span>
              </div>

              <div className="stat-card">
                <div className="stat-head">
                  <span>Translation Activity</span>
                  <span className="stat-icon cyan">
                    <IconTranslate size={16} />
                  </span>
                </div>
                <div className="stat-value">
                  {analytics.translations + analytics.interpreter_turns}
                </div>
                <span className="stat-sub">
                  {analytics.translations} studio · {analytics.interpreter_turns} live turns
                </span>
              </div>
            </div>

            <div className="dashboard-split">
              <div className="glass-card">
                <div className="result-header">
                  <div>
                    <span className="card-kicker">RECENT CONVERSATIONS</span>
                    <h3 style={{ margin: 0 }}>Latest Saved Sessions</h3>
                  </div>
                  <button
                    type="button"
                    className="small-action-button"
                    onClick={() => setActiveView("history")}
                  >
                    View All
                  </button>
                </div>

                {conversations.length === 0 ? (
                  <div className="empty-state">
                    <IconHistory size={28} />
                    <h4>No conversations recorded yet</h4>
                    <p>Start talking in AI Voice Assistant or Smart Translator to save real sessions.</p>
                  </div>
                ) : (
                  <div className="history-list">
                    {conversations.slice(0, 4).map((conv) => (
                      <div className="history-item" key={conv.id}>
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ color: "#fff", display: "block" }}>{conv.title}</strong>
                          <p style={{ margin: "4px 0 8px", color: "var(--muted)", fontSize: "13px" }}>
                            {conv.last_preview || "No preview"}
                          </p>
                          <div className="badge-row">
                            <span className="meta-badge">
                              {conv.source_language} → {conv.target_language}
                            </span>
                            <span className="meta-badge">{formatDateTime(conv.updated_at)}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="small-action-button"
                          onClick={() => {
                            handleOpenConversation(conv.id);
                            setActiveView("history");
                          }}
                        >
                          Open
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="glass-card">
                <span className="card-kicker">QUICK ACTIONS & INSIGHTS</span>
                <h3 style={{ margin: "0 0 14px" }}>Jump Right In</h3>
                <div className="quick-actions-grid">
                  <button
                    type="button"
                    className="quick-tile"
                    onClick={() => {
                      setLanguage("Malayalam");
                      setActiveView("assistant");
                    }}
                  >
                    <strong>🇮🇳 English → Malayalam</strong>
                    <span>Ask anything and hear Sobhana or Midhun neural voice.</span>
                  </button>
                  <button
                    type="button"
                    className="quick-tile"
                    onClick={() => setActiveView("interpreter")}
                  >
                    <strong>🎙️ Two-Person Interpreter</strong>
                    <span>Real-time WebSocket bilingual conversation bridge.</span>
                  </button>
                  <button
                    type="button"
                    className="quick-tile"
                    onClick={() => setActiveView("studio")}
                  >
                    <strong>🎛️ Neural Voice Studio</strong>
                    <span>Preview 20 Male & Female Edge TTS voices & speeds.</span>
                  </button>
                  <button
                    type="button"
                    className="quick-tile"
                    onClick={() => setActiveView("languages")}
                  >
                    <strong>Language Explorer</strong>
                    <span>Browse all 10 supported scripts, codes, and neural voices.</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 2. AI VOICE ASSISTANT */}
        {activeView === "assistant" && (
          <section className="page-view">
            <VoiceOrb
              state={orbState}
              durationSeconds={recordingSeconds}
              audioBins={audioBins}
              muted={muted}
              errorMessage={voiceError}
              onStart={startListening}
              onStop={stopListening}
              onToggleMute={() => {
                if (!muted) stopSpeaking();
                setMuted((m) => !m);
              }}
              onStopAudio={stopSpeaking}
              onClearError={() => setVoiceError("")}
              onUseAiMic={async () => {
                setVoiceError("");
                setPrefs((p) => ({ ...p, useAiSttFallback: true }));
                const prev = message.trim();
                await startAiAudioCapture(sourceLanguage, (transcript) => {
                  setMessage(prev ? `${prev} ${transcript}` : transcript);
                });
              }}
              disabled={loading || translateLoading}
            />

            <div className="glass-card">
              <div className="control-grid" style={{ marginBottom: "16px" }}>
                <div className="field-group">
                  <label htmlFor="source-lang-select">Your Speech Input Language</label>
                  <select
                    id="source-lang-select"
                    value={sourceLanguage}
                    onChange={(e) => setSourceLanguage(e.target.value)}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.code} value={item.code}>
                        {formatLanguageOption(item)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="ai-resp-lang-select">AI Response Language</label>
                  <select
                    id="ai-resp-lang-select"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.name} value={item.name}>
                        {formatLanguageOption(item)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="message-box">
                <textarea
                  value={message}
                  onChange={(e) => {
                    if (voiceError) setVoiceError("");
                    setMessage(e.target.value);
                  }}
                  placeholder="Speak using the glowing orb above or type your message in any supported language..."
                  rows={4}
                />
                <div className="message-box-footer">
                  <span>
                    {message.length} characters · STT Mode:{" "}
                    {prefs.useAiSttFallback ? "Gemini AI Audio" : "Web Speech API"}
                  </span>
                  <div className="action-row">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        setMessage("");
                        setResponse("");
                        setCorrectedMessage("");
                        setDetectedLanguage("");
                        setDetectedCode("");
                        setDetectionConfidence("");
                        setVoiceError("");
                        stopSpeaking();
                      }}
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => sendMessage()}
                      disabled={loading || listening || translateLoading}
                    >
                      <IconSparkles size={16} />
                      {loading ? "Thinking..." : "Ask VoiceBridge"}
                    </button>
                  </div>
                </div>
              </div>

              {voiceError && (
                <div className="error-banner" role="alert" style={{ marginTop: "14px" }}>
                  <span>{voiceError}</span>
                  <button
                    type="button"
                    className="small-action-button"
                    onClick={() => setVoiceError("")}
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>

            <div className="response-cards-grid">
              {/* Detected Language Card */}
              <div className="result-card">
                <div className="result-header">
                  <div className="result-title">
                    <span className="result-icon cyan">
                      <IconGlobe size={18} />
                    </span>
                    <div>
                      <h3>Detected Language</h3>
                      <p>Automatic language identification</p>
                    </div>
                  </div>
                </div>
                <div className="result-content">
                  {loading ? (
                    <div className="skeleton-stack">
                      <div className="skeleton-line short" />
                    </div>
                  ) : detectedLanguage ? (
                    <>
                      <strong style={{ color: "#fff", fontSize: "17px" }}>
                        {findLanguageByName(detectedLanguage).flag} {detectedLanguage}
                      </strong>
                      <div className="badge-row">
                        {detectedCode && <span className="meta-badge">{detectedCode}</span>}
                        {detectionConfidence && (
                          <span className="meta-badge">Confidence: {detectionConfidence}</span>
                        )}
                      </div>
                    </>
                  ) : (
                    "Detected language and confidence will appear after submitting."
                  )}
                </div>
              </div>

              {/* Original & Corrected Message Card */}
              <div className="result-card">
                <div className="result-header">
                  <div className="result-title">
                    <span className="result-icon">
                      <IconCheck size={18} />
                    </span>
                    <div>
                      <h3>Original & Corrected Message</h3>
                      <p>Spelling & grammar refinement</p>
                    </div>
                  </div>
                </div>
                <div className="result-content">
                  {loading ? (
                    <div className="skeleton-stack">
                      <div className="skeleton-line" />
                      <div className="skeleton-line short" />
                    </div>
                  ) : correctedMessage ? (
                    <>
                      {lastSubmittedMessage && lastSubmittedMessage !== correctedMessage && (
                        <div style={{ fontSize: "12.5px", color: "var(--muted)", marginBottom: "8px" }}>
                          Original: {lastSubmittedMessage}
                        </div>
                      )}
                      <div>{correctedMessage}</div>
                    </>
                  ) : (
                    "Your refined input message will appear here."
                  )}
                </div>
              </div>

              {/* AI Response Card */}
              <div className="result-card full-span">
                <div className="result-header">
                  <div className="result-title">
                    <span className="result-icon cyan">
                      <IconSparkles size={18} />
                    </span>
                    <div>
                      <h3>AI Response</h3>
                      <p>
                        Generated in {currentVoiceMeta.flag} {language}
                      </p>
                    </div>
                  </div>

                  <div className="result-actions">
                    {response && (
                      <>
                        <button
                          type="button"
                          className="small-action-button"
                          onClick={() => handleCopy(response, "ai-response")}
                        >
                          {copiedId === "ai-response" ? <IconCheck size={14} /> : <IconCopy size={14} />}
                          {copiedId === "ai-response" ? "Copied" : "Copy"}
                        </button>
                        <button
                          type="button"
                          className="small-action-button"
                          onClick={() => speakText(response, language)}
                          disabled={speaking || muted}
                        >
                          <IconVolume size={14} /> Listen
                        </button>
                        {speaking && (
                          <button
                            type="button"
                            className="small-action-button"
                            onClick={stopSpeaking}
                          >
                            <IconStop size={14} /> Stop
                          </button>
                        )}
                        <button
                          type="button"
                          className="small-action-button"
                          onClick={() => sendMessage(lastSubmittedMessage || message)}
                          disabled={loading || !(lastSubmittedMessage || message).trim()}
                        >
                          <IconRefresh size={14} /> Regenerate
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="result-content">
                  {loading ? (
                    <div className="skeleton-stack">
                      <div className="skeleton-line" />
                      <div className="skeleton-line" />
                      <div className="skeleton-line short" />
                    </div>
                  ) : (
                    response || "Ask a question above to receive a natural multilingual AI response."
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 3. LIVE INTERPRETER MODE */}
        {activeView === "interpreter" && (
          <section className="page-view">
            <div className="glass-card">
              <div className="result-header" style={{ marginBottom: 0 }}>
                <div>
                  <span className="card-kicker">TWO-PERSON LIVE BRIDGE</span>
                  <h3 style={{ margin: 0 }}>Real-Time Bilingual Interpreter</h3>
                </div>
                <div className="result-actions">
                  <button
                    type="button"
                    className={`small-action-button ${
                      prefs.autoSpeakInterpreter ? "vb-btn-primary" : ""
                    }`}
                    style={
                      prefs.autoSpeakInterpreter
                        ? { color: "#fff", borderColor: "rgba(34,211,238,0.45)" }
                        : undefined
                    }
                    onClick={() =>
                      setPrefs((p) => ({
                        ...p,
                        autoSpeakInterpreter: !p.autoSpeakInterpreter,
                      }))
                    }
                  >
                    <IconVolume size={14} />
                    Hands-Free Auto-Speak: {prefs.autoSpeakInterpreter ? "ON" : "OFF"}
                  </button>
                  {speaking && (
                    <button
                      type="button"
                      className="small-action-button"
                      onClick={stopSpeaking}
                    >
                      <IconStop size={14} /> Stop Audio
                    </button>
                  )}
                  <span className="meta-badge">
                    <span className={`online-dot ${wsConnected ? "" : "offline"}`} />
                    {wsConnected ? "WebSocket Live" : "REST Fallback Ready"}
                  </span>
                  <button
                    type="button"
                    className="small-action-button"
                    onClick={() => setInterpreterTurns([])}
                  >
                    Clear Turns
                  </button>
                </div>
              </div>
            </div>

            <div className="interpreter-grid">
              {/* Person A */}
              <div className="glass-card speaker-card speaker-a">
                <span className="card-kicker">SPEAKER A</span>
                <div className="field-group" style={{ marginBottom: "12px" }}>
                  <label htmlFor="person-a-lang">Person A Language</label>
                  <select
                    id="person-a-lang"
                    value={personALang}
                    onChange={(e) => setPersonALang(e.target.value)}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.name} value={item.name}>
                        {formatLanguageOption(item)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="message-box">
                  <textarea
                    rows={3}
                    value={personAText}
                    onChange={(e) => setPersonAText(e.target.value)}
                    placeholder={`Speak or type in ${personALang}...`}
                  />
                  <div className="message-box-footer">
                    <button
                      type="button"
                      className={
                        interpreterListeningFor === "Person A"
                          ? "vb-btn vb-btn-danger"
                          : "vb-btn vb-btn-ghost"
                      }
                      onClick={() =>
                        interpreterListeningFor === "Person A"
                          ? stopListening()
                          : startInterpreterMic("Person A")
                      }
                    >
                      {interpreterListeningFor === "Person A" ? (
                        <>
                          <IconStop size={15} /> Stop Mic
                        </>
                      ) : (
                        <>
                          <IconMic size={15} /> Speak ({personALang})
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="vb-btn vb-btn-primary"
                      onClick={() => submitInterpreterTurn("Person A")}
                      disabled={interpreterLoading}
                    >
                      Interpret → {personBLang}
                    </button>
                  </div>
                </div>
              </div>

              {/* Person B */}
              <div className="glass-card speaker-card speaker-b">
                <span className="card-kicker">SPEAKER B</span>
                <div className="field-group" style={{ marginBottom: "12px" }}>
                  <label htmlFor="person-b-lang">Person B Language</label>
                  <select
                    id="person-b-lang"
                    value={personBLang}
                    onChange={(e) => setPersonBLang(e.target.value)}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.name} value={item.name}>
                        {formatLanguageOption(item)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="message-box">
                  <textarea
                    rows={3}
                    value={personBText}
                    onChange={(e) => setPersonBText(e.target.value)}
                    placeholder={`Speak or type in ${personBLang}...`}
                  />
                  <div className="message-box-footer">
                    <button
                      type="button"
                      className={
                        interpreterListeningFor === "Person B"
                          ? "vb-btn vb-btn-danger"
                          : "vb-btn vb-btn-ghost"
                      }
                      onClick={() =>
                        interpreterListeningFor === "Person B"
                          ? stopListening()
                          : startInterpreterMic("Person B")
                      }
                    >
                      {interpreterListeningFor === "Person B" ? (
                        <>
                          <IconStop size={15} /> Stop Mic
                        </>
                      ) : (
                        <>
                          <IconMic size={15} /> Speak ({personBLang})
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="vb-btn vb-btn-primary"
                      onClick={() => submitInterpreterTurn("Person B")}
                      disabled={interpreterLoading}
                    >
                      Interpret → {personALang}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="glass-card">
              <span className="card-kicker">LIVE INTERPRETATION FEED</span>
              {interpreterTurns.length === 0 ? (
                <div className="empty-state">
                  <IconInterpreter size={28} />
                  <h4>Ready for two-way live interpretation</h4>
                  <p>Person A and Person B can speak or type in turn for instant spoken translation.</p>
                </div>
              ) : (
                <div className="feed-list">
                  {interpreterTurns.map((turn, idx) => (
                    <div className="feed-item" key={turn.message_id || idx}>
                      <div className="result-header" style={{ marginBottom: 0 }}>
                        <div className="badge-row" style={{ marginTop: 0 }}>
                          <span className="meta-badge">{turn.speaker_label}</span>
                          <span className="meta-badge">
                            {turn.detected_language} → {turn.target_language}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="small-action-button"
                          onClick={() => speakText(turn.translated_text, turn.target_language)}
                          disabled={speaking || muted}
                        >
                          <IconVolume size={14} /> Play Translation
                        </button>
                      </div>
                      <div style={{ fontSize: "13px", color: "var(--muted)" }}>
                        Original: {turn.original_text}
                      </div>
                      <div style={{ fontSize: "15.5px", color: "#fff", fontWeight: 500 }}>
                        {turn.translated_text}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 4. SMART TRANSLATOR */}
        {activeView === "translator" && (
          <section className="page-view">
            <div className="glass-card">
              <div className="translator-bar">
                <div className="field-group">
                  <label htmlFor="translate-src-lang">Source Language</label>
                  <select
                    id="translate-src-lang"
                    value={translateSourceLang}
                    onChange={(e) => setTranslateSourceLang(e.target.value)}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.name} value={item.name}>
                        {formatLanguageOption(item)}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  className="swap-btn"
                  onClick={swapTranslationLanguages}
                  aria-label="Swap languages"
                  title="Swap source and target languages"
                >
                  <IconSwap size={18} />
                </button>

                <div className="field-group">
                  <label htmlFor="translate-tgt-lang">Target Language</label>
                  <select
                    id="translate-tgt-lang"
                    value={targetLanguage}
                    onChange={(e) => setTargetLanguage(e.target.value)}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.name} value={item.name}>
                        {formatLanguageOption(item)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="action-row" style={{ marginTop: "16px" }}>
                <button
                  type="button"
                  className="primary-button"
                  onClick={translateMessage}
                  disabled={translateLoading || loading || listening}
                >
                  <IconTranslate size={16} />
                  {translateLoading ? "Translating..." : `Translate to ${targetLanguage}`}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setMessage("");
                    setTranslatedText("");
                    setDetectedSourceLang("");
                    stopSpeaking();
                  }}
                >
                  Clear Text
                </button>
                {speaking && (
                  <button
                    type="button"
                    className="stop-button"
                    onClick={stopSpeaking}
                  >
                    <IconStop size={15} /> Stop Audio
                  </button>
                )}
              </div>
            </div>

            <div className="translation-results">
              <div className="translation-card">
                <div className="translation-card-heading">
                  <span>
                    ORIGINAL TEXT · {findLanguageByName(translateSourceLang).flag}{" "}
                    {translateSourceLang}
                  </span>
                  <span>{message.length} chars</span>
                </div>
                <div className="message-box" style={{ padding: "10px 12px" }}>
                  <textarea
                    rows={6}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Enter or paste text in any language..."
                  />
                </div>
              </div>

              <div className="translation-card translated-card">
                <div className="translation-card-heading">
                  <span>
                    TRANSLATED · {findLanguageByName(targetLanguage).flag} {targetLanguage}
                  </span>
                  {detectedSourceLang && <span>Detected: {detectedSourceLang}</span>}
                </div>

                <div className="result-content" style={{ minHeight: "136px" }}>
                  {translateLoading ? (
                    <div className="skeleton-stack">
                      <div className="skeleton-line" />
                      <div className="skeleton-line" />
                      <div className="skeleton-line short" />
                    </div>
                  ) : (
                    translatedText || "Your translation will appear here."
                  )}
                </div>

                {translatedText && (
                  <div className="result-actions" style={{ marginTop: "14px" }}>
                    <button
                      type="button"
                      className="small-action-button"
                      onClick={() => handleCopy(translatedText, "translation")}
                    >
                      {copiedId === "translation" ? <IconCheck size={14} /> : <IconCopy size={14} />}
                      {copiedId === "translation" ? "Copied" : "Copy Translation"}
                    </button>
                    <button
                      type="button"
                      className="small-action-button"
                      onClick={() => speakText(translatedText, targetLanguage)}
                      disabled={speaking || muted}
                    >
                      <IconVolume size={14} /> Listen
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* 5. CONVERSATION HISTORY */}
        {activeView === "history" && (
          <section className="page-view">
            <div className="glass-card">
              <div className="result-header" style={{ marginBottom: 0 }}>
                <div className="field-group" style={{ flex: "1 1 260px", maxWidth: "460px" }}>
                  <label htmlFor="history-search">Search Saved Conversations</label>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <input
                      id="history-search"
                      type="search"
                      value={historySearch}
                      onChange={(e) => {
                        setHistorySearch(e.target.value);
                        refreshBackendData(e.target.value);
                      }}
                      placeholder="Search by keyword or language..."
                    />
                    <button
                      type="button"
                      className="vb-btn vb-btn-ghost"
                      onClick={() => refreshBackendData(historySearch)}
                      aria-label="Refresh history"
                    >
                      <IconSearch size={16} />
                    </button>
                  </div>
                </div>

                {conversations.length > 0 && (
                  <button
                    type="button"
                    className="vb-btn vb-btn-danger"
                    onClick={handleClearAllHistory}
                  >
                    <IconTrash size={15} /> Clear All History
                  </button>
                )}
              </div>
            </div>

            <div className="dashboard-split">
              <div className="glass-card">
                <span className="card-kicker">SAVED CONVERSATIONS ({conversations.length})</span>
                {conversations.length === 0 ? (
                  <div className="empty-state">
                    <IconHistory size={28} />
                    <h4>No saved conversations</h4>
                    <p>Real AI messages, translations, and interpreter turns will appear here automatically.</p>
                  </div>
                ) : (
                  <div className="history-list">
                    {conversations.map((conv) => (
                      <div className="history-item" key={conv.id}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <strong style={{ color: "#fff" }}>{conv.title}</strong>
                          <p style={{ margin: "4px 0 8px", fontSize: "13px", color: "var(--muted)" }}>
                            {conv.last_preview}
                          </p>
                          <div className="badge-row">
                            <span className="meta-badge">
                              {conv.source_language} → {conv.target_language}
                            </span>
                            <span className="meta-badge">{conv.message_count} turns</span>
                            <span className="meta-badge">{formatDateTime(conv.updated_at)}</span>
                          </div>
                        </div>
                        <div className="result-actions">
                          <button
                            type="button"
                            className="small-action-button"
                            onClick={() => handleOpenConversation(conv.id)}
                          >
                            View
                          </button>
                          <button
                            type="button"
                            className="small-action-button"
                            onClick={() => handleDeleteConversation(conv.id)}
                            aria-label="Delete conversation"
                          >
                            <IconTrash size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="glass-card">
                <span className="card-kicker">CONVERSATION INSPECTOR</span>
                {!selectedConversation ? (
                  <div className="empty-state">
                    <IconSparkles size={26} />
                    <h4>Select a conversation</h4>
                    <p>Click View on any item to inspect full transcripts, detected languages, and audio playback.</p>
                  </div>
                ) : (
                  <div className="feed-list">
                    <div className="result-header" style={{ marginBottom: "4px" }}>
                      <h3 style={{ margin: 0 }}>{selectedConversation.title}</h3>
                      <button
                        type="button"
                        className="small-action-button"
                        onClick={() => {
                          setConversationId(selectedConversation.id);
                          setLanguage(selectedConversation.target_language);
                          setActiveView("assistant");
                        }}
                      >
                        Resume in Assistant
                      </button>
                    </div>
                    {(selectedConversation.messages || []).map((msg) => (
                      <div className="feed-item" key={msg.id}>
                        <div className="badge-row" style={{ marginTop: 0 }}>
                          <span className="meta-badge">{msg.entry_type}</span>
                          {msg.detected_language && (
                            <span className="meta-badge">
                              {msg.detected_language} → {msg.target_language}
                            </span>
                          )}
                          <span className="meta-badge">{formatDateTime(msg.created_at)}</span>
                        </div>
                        <div style={{ fontSize: "13px", color: "var(--muted)" }}>
                          Input: {msg.original_text}
                        </div>
                        <div style={{ fontSize: "14.5px", color: "#fff" }}>
                          {msg.response_text}
                        </div>
                        <div className="result-actions">
                          <button
                            type="button"
                            className="small-action-button"
                            onClick={() => speakText(msg.response_text, msg.target_language)}
                            disabled={speaking || muted}
                          >
                            <IconVolume size={14} /> Listen
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* 6. VOICE STUDIO */}
        {activeView === "studio" && (
          <section className="page-view">
            <div className="glass-card studio-hero">
              <img
                src={studioPrismImg}
                alt="Neural Voice Synthesis Prism"
                className="studio-prism-large"
              />
              <div>
                <span className="card-kicker">EDGE NEURAL VOICE STUDIO</span>
                <h2 style={{ margin: "0 0 8px" }}>Customize Voice & Synthesis Speed</h2>
                <p style={{ margin: "0 0 14px", color: "var(--muted)", fontSize: "14px" }}>
                  Active Profile:{" "}
                  <strong style={{ color: "#fff" }}>
                    {currentVoiceMeta.flag} {language} · {gender} (
                    {gender === "Male" ? currentVoiceMeta.maleVoice : currentVoiceMeta.femaleVoice})
                  </strong>{" "}
                  at <strong style={{ color: "var(--cyan)" }}>{formatRateString(ratePercent)}</strong>
                </p>
                <div className="action-row">
                  <button
                    type="button"
                    className="vb-btn vb-btn-primary"
                    onClick={() => speakText(currentVoiceMeta.samplePhrase, language)}
                    disabled={speaking || muted}
                  >
                    <IconVolume size={16} /> Preview {language} Voice
                  </button>
                  {speaking && (
                    <button
                      type="button"
                      className="vb-btn vb-btn-danger"
                      onClick={stopSpeaking}
                    >
                      <IconStop size={15} /> Stop Audio
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="glass-card">
              <div className="control-grid" style={{ marginBottom: "18px" }}>
                <div className="field-group">
                  <label htmlFor="studio-lang">Voice Language</label>
                  <select
                    id="studio-lang"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.name} value={item.name}>
                        {formatLanguageOption(item)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="studio-speed">
                    Speaking Rate ({formatRateString(ratePercent)})
                  </label>
                  <input
                    id="studio-speed"
                    type="range"
                    min={-25}
                    max={40}
                    step={5}
                    value={ratePercent}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setRatePercent(val);
                      setPrefs((p) => ({ ...p, ratePercent: val }));
                    }}
                    className="range-slider"
                  />
                </div>
              </div>

              <div className="voice-gender-grid">
                <button
                  type="button"
                  className={`voice-option-card ${gender === "Female" ? "selected" : ""}`}
                  onClick={() => {
                    setGender("Female");
                    setPrefs((p) => ({ ...p, gender: "Female" }));
                  }}
                >
                  <span className="card-kicker" style={{ marginBottom: 0 }}>
                    NEURAL FEMALE VOICE
                  </span>
                  <strong style={{ fontSize: "17px" }}>{currentVoiceMeta.femaleVoice}</strong>
                  <span style={{ fontSize: "13px", color: "var(--muted)" }}>
                    Warm, natural articulation for {language}
                  </span>
                </button>

                <button
                  type="button"
                  className={`voice-option-card ${gender === "Male" ? "selected" : ""}`}
                  onClick={() => {
                    setGender("Male");
                    setPrefs((p) => ({ ...p, gender: "Male" }));
                  }}
                >
                  <span className="card-kicker" style={{ marginBottom: 0 }}>
                    NEURAL MALE VOICE
                  </span>
                  <strong style={{ fontSize: "17px" }}>{currentVoiceMeta.maleVoice}</strong>
                  <span style={{ fontSize: "13px", color: "var(--muted)" }}>
                    Clear, balanced tone for {language}
                  </span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 7. LANGUAGE EXPLORER */}
        {activeView === "languages" && (
          <section className="page-view">
            <div className="language-explorer-grid">
              {languageCatalog.map((item) => (
                <div className="lang-card" key={item.name}>
                  <div className="lang-card-top">
                    <span className="lang-flag">{item.flag}</span>
                    <span className="meta-badge">{item.code}</span>
                  </div>
                  <div>
                    <h3 style={{ margin: 0 }}>{item.name}</h3>
                    <div style={{ color: "var(--cyan-soft)", fontSize: "14px", marginTop: "2px" }}>
                      {item.nativeName} · {item.script}
                    </div>
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--muted)", lineHeight: 1.5 }}>
                    <div>Speech Recognition: {item.browserStt}</div>
                    <div>Male TTS: {item.maleVoice}</div>
                    <div>Female TTS: {item.femaleVoice}</div>
                  </div>
                  <div className="result-actions" style={{ marginTop: "auto" }}>
                    <button
                      type="button"
                      className="small-action-button"
                      onClick={() => speakText(item.samplePhrase, item.name)}
                      disabled={speaking || muted}
                    >
                      <IconVolume size={13} /> Sample
                    </button>
                    <button
                      type="button"
                      className="small-action-button"
                      onClick={() => {
                        setTargetLanguage(item.name);
                        setActiveView("translator");
                      }}
                    >
                      Translate →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 7. VOICE-TO-ACTION & REPLY COMPOSER */}
        {activeView === "composer" && (
          <section className="page-view">
            <div className="glass-card">
              <div className="result-header">
                <div>
                  <span className="card-kicker">VOICE NOTE → STRUCTURED WORKFLOW</span>
                  <h3 style={{ margin: 0 }}>Speak Once. Extract Tasks & Compose Replies.</h3>
                </div>
                <div className="result-actions">
                  <button
                    type="button"
                    className="small-action-button"
                    onClick={() =>
                      setActionNote(
                        "Hey tell Sarah tomorrow's client review moved to 4 PM and remind me to attach the updated budget sheet before noon."
                      )
                    }
                  >
                    Meeting Example
                  </button>
                  <button
                    type="button"
                    className="small-action-button"
                    onClick={() =>
                      setActionNote(
                        "Please ask the clinic receptionist if Dr. Nair is available Friday morning and confirm I should bring previous blood test reports."
                      )
                    }
                  >
                    Clinic Example
                  </button>
                </div>
              </div>

              <div className="control-grid" style={{ marginBottom: "16px" }}>
                <div className="field-group">
                  <label htmlFor="composer-lang">Reply Output Language</label>
                  <select
                    id="composer-lang"
                    value={actionTargetLang}
                    onChange={(e) => setActionTargetLang(e.target.value)}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.name} value={item.name}>
                        {formatLanguageOption(item)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="control-grid" style={{ gap: "12px" }}>
                  <div className="field-group">
                    <label htmlFor="composer-channel">Channel</label>
                    <select
                      id="composer-channel"
                      value={actionChannel}
                      onChange={(e) => setActionChannel(e.target.value)}
                    >
                      <option value="WhatsApp">WhatsApp</option>
                      <option value="Email">Email</option>
                      <option value="SMS">SMS</option>
                      <option value="Slack">Slack</option>
                    </select>
                  </div>

                  <div className="field-group">
                    <label htmlFor="composer-tone">Tone</label>
                    <select
                      id="composer-tone"
                      value={actionTone}
                      onChange={(e) => setActionTone(e.target.value)}
                    >
                      <option value="Professional">Professional</option>
                      <option value="Polite">Polite & Respectful</option>
                      <option value="Friendly">Friendly</option>
                      <option value="Urgent">Urgent</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="message-box">
                <textarea
                  rows={4}
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  placeholder="Speak or type a rough voice note (e.g., who to message, meeting updates, reminders)..."
                />
                <div className="message-box-footer">
                  <span>
                    Input Mic: {findLanguageByCode(sourceLanguage).flag}{" "}
                    {findLanguageByCode(sourceLanguage).name}
                    {listening ? ` · Recording ${recordingSeconds}s` : ""}
                  </span>
                  <div className="action-row">
                    {!listening ? (
                      <button
                        type="button"
                        className="vb-btn vb-btn-ghost"
                        onClick={startComposerMic}
                        disabled={actionLoading}
                      >
                        <IconMic size={16} /> Record Note
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="vb-btn vb-btn-danger"
                        onClick={stopListening}
                      >
                        <IconStop size={15} /> Stop Mic
                      </button>
                    )}
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        setActionNote("");
                        setActionResult(null);
                        setCheckedTasks({});
                        stopSpeaking();
                      }}
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      className="primary-button"
                      onClick={composeActionsFromNote}
                      disabled={actionLoading || listening}
                    >
                      <IconSparkles size={16} />
                      {actionLoading ? "Composing..." : "Extract & Compose"}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="response-cards-grid">
              <div className="result-card">
                <div className="result-header">
                  <div className="result-title">
                    <span className="result-icon cyan">
                      <IconCheck size={18} />
                    </span>
                    <div>
                      <h3>Extracted Action Items</h3>
                      <p>Detected tasks & reminders from your note</p>
                    </div>
                  </div>
                </div>
                <div className="result-content">
                  {actionLoading ? (
                    <div className="skeleton-stack">
                      <div className="skeleton-line" />
                      <div className="skeleton-line short" />
                    </div>
                  ) : !actionResult ? (
                    "Action items and timing will appear here after composing."
                  ) : actionResult.action_items.length === 0 ? (
                    "No explicit tasks detected in this note."
                  ) : (
                    <div className="feed-list">
                      {actionResult.action_items.map((item, idx) => (
                        <label
                          key={idx}
                          className="feed-item"
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: "12px",
                            cursor: "pointer",
                            opacity: checkedTasks[idx] ? 0.55 : 1,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(checkedTasks[idx])}
                            onChange={() =>
                              setCheckedTasks((prev) => ({
                                ...prev,
                                [idx]: !prev[idx],
                              }))
                            }
                          />
                          <div style={{ flex: 1 }}>
                            <div
                              style={{
                                color: "#fff",
                                textDecoration: checkedTasks[idx] ? "line-through" : "none",
                              }}
                            >
                              {item.task}
                            </div>
                            <div className="badge-row" style={{ marginTop: "6px" }}>
                              <span className="meta-badge">{item.timing}</span>
                              <span className="meta-badge">{item.priority}</span>
                            </div>
                          </div>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="result-card">
                <div className="result-header">
                  <div className="result-title">
                    <span className="result-icon">
                      <IconGlobe size={18} />
                    </span>
                    <div>
                      <h3>Cleaned Transcript & Summary</h3>
                      <p>Refined input and concise takeaway</p>
                    </div>
                  </div>
                </div>
                <div className="result-content">
                  {actionLoading ? (
                    <div className="skeleton-stack">
                      <div className="skeleton-line" />
                      <div className="skeleton-line short" />
                    </div>
                  ) : actionResult ? (
                    <>
                      <div className="badge-row" style={{ marginTop: 0, marginBottom: "10px" }}>
                        <span className="meta-badge">
                          Detected: {actionResult.detected_language}
                        </span>
                        <span className="meta-badge">{actionResult.channel}</span>
                        <span className="meta-badge">{actionResult.tone}</span>
                      </div>
                      <div style={{ fontSize: "13px", color: "var(--muted)", marginBottom: "8px" }}>
                        Cleaned: {actionResult.cleaned_transcript}
                      </div>
                      <div style={{ color: "#fff" }}>{actionResult.summary}</div>
                    </>
                  ) : (
                    "Summary and detected language will appear here."
                  )}
                </div>
              </div>

              <div className="result-card full-span">
                <div className="result-header">
                  <div className="result-title">
                    <span className="result-icon cyan">
                      <IconSparkles size={18} />
                    </span>
                    <div>
                      <h3>Ready-to-Send {actionChannel} Message</h3>
                      <p>
                        Composed in {findLanguageByName(actionTargetLang).flag} {actionTargetLang} ({actionTone})
                      </p>
                    </div>
                  </div>
                  {actionResult?.draft_reply && (
                    <div className="result-actions">
                      <button
                        type="button"
                        className="small-action-button"
                        onClick={() =>
                          handleCopy(
                            actionResult.draft_subject
                              ? `Subject: ${actionResult.draft_subject}\n\n${actionResult.draft_reply}`
                              : actionResult.draft_reply,
                            "composer-reply"
                          )
                        }
                      >
                        {copiedId === "composer-reply" ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        {copiedId === "composer-reply" ? "Copied" : "Copy Message"}
                      </button>
                      <button
                        type="button"
                        className="small-action-button"
                        onClick={() => speakText(actionResult.draft_reply, actionTargetLang)}
                        disabled={speaking || muted}
                      >
                        <IconVolume size={14} /> Listen
                      </button>
                      {speaking && (
                        <button
                          type="button"
                          className="small-action-button"
                          onClick={stopSpeaking}
                        >
                          <IconStop size={14} /> Stop
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="result-content">
                  {actionLoading ? (
                    <div className="skeleton-stack">
                      <div className="skeleton-line" />
                      <div className="skeleton-line" />
                      <div className="skeleton-line short" />
                    </div>
                  ) : actionResult ? (
                    <>
                      {actionResult.draft_subject && (
                        <div style={{ fontWeight: 600, color: "var(--cyan-soft)", marginBottom: "8px" }}>
                          Subject: {actionResult.draft_subject}
                        </div>
                      )}
                      <div>{actionResult.draft_reply}</div>
                    </>
                  ) : (
                    "Your formatted multilingual reply will appear here ready to copy or play aloud."
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 8. AI PODCAST STUDIO */}
        {activeView === "podcast" && (
          <section className="page-view">
            <div className="glass-card">
              <div className="result-header">
                <div>
                  <span className="card-kicker">10-LANGUAGE DUAL-VOICE RADIO SHOW</span>
                  <h3 style={{ margin: 0 }}>Topic or Notes → Two-Host Neural Audio Episode</h3>
                </div>
                <div className="result-actions">
                  <button
                    type="button"
                    className="small-action-button"
                    onClick={() => setPodcastTopic("How Wi-Fi and wireless internet work in simple terms")}
                  >
                    How Wi-Fi Works
                  </button>
                  <button
                    type="button"
                    className="small-action-button"
                    onClick={() => setPodcastTopic("How AI is transforming hospitals and medical care")}
                  >
                    AI in Healthcare
                  </button>
                  <button
                    type="button"
                    className="small-action-button"
                    onClick={() => setPodcastTopic("Top experiences in Kerala backwaters and culture")}
                  >
                    Kerala Backwaters
                  </button>
                </div>
              </div>

              <div className="control-grid" style={{ marginBottom: "16px" }}>
                <div className="field-group">
                  <label htmlFor="podcast-lang">Episode Language</label>
                  <select
                    id="podcast-lang"
                    value={podcastLang}
                    onChange={(e) => setPodcastLang(e.target.value)}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.name} value={item.name}>
                        {formatLanguageOption(item)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="podcast-style">Show Style</label>
                  <select
                    id="podcast-style"
                    value={podcastStyle}
                    onChange={(e) => setPodcastStyle(e.target.value)}
                  >
                    <option value="Conversational">Conversational</option>
                    <option value="Educational">Educational</option>
                    <option value="Interview">Interview</option>
                    <option value="Storytelling">Storytelling</option>
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="podcast-turns">Points / Turns (2–12)</label>
                  <input
                    id="podcast-turns"
                    type="number"
                    min={2}
                    max={12}
                    value={podcastTurns}
                    onChange={(e) => {
                      const val = Math.max(2, Math.min(12, Number(e.target.value) || 2));
                      setPodcastTurns(val);
                    }}
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="podcast-sentences">Sentences per Turn (1–5)</label>
                  <input
                    id="podcast-sentences"
                    type="number"
                    min={1}
                    max={5}
                    value={podcastSentences}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(5, Number(e.target.value) || 1));
                      setPodcastSentences(val);
                    }}
                  />
                </div>
              </div>

              <div className="message-box">
                <textarea
                  rows={3}
                  value={podcastTopic}
                  onChange={(e) => {
                    if (voiceError) setVoiceError("");
                    setPodcastTopic(e.target.value);
                  }}
                  placeholder="Enter any topic, question, or paste study notes to turn into a Male + Female host podcast..."
                />
                <div className="message-box-footer">
                  <span>
                    Voices: {findLanguageByName(podcastLang).maleVoice} &{" "}
                    {findLanguageByName(podcastLang).femaleVoice}
                  </span>
                  <div className="action-row">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        stopPodcast();
                        setPodcastTopic("");
                        setPodcastEpisode(null);
                      }}
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      className="primary-button"
                      onClick={generatePodcast}
                      disabled={podcastLoading}
                    >
                      <IconHeadphones size={16} />
                      {podcastLoading ? "Writing Episode..." : "Generate Podcast"}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {podcastLoading && (
              <div className="glass-card">
                <div className="skeleton-stack">
                  <div className="skeleton-line short" />
                  <div className="skeleton-line" />
                  <div className="skeleton-line" />
                  <div className="skeleton-line short" />
                </div>
              </div>
            )}

            {podcastEpisode && !podcastLoading && (
              <div className="glass-card">
                <div className="result-header">
                  <div>
                    <span className="card-kicker">
                      {findLanguageByName(podcastEpisode.target_language).flag}{" "}
                      {podcastEpisode.target_language} · {podcastEpisode.style}
                    </span>
                    <h2 style={{ margin: "0 0 6px" }}>{podcastEpisode.title}</h2>
                    {podcastEpisode.summary && (
                      <p style={{ margin: 0, color: "var(--muted)", fontSize: "13.5px" }}>
                        {podcastEpisode.summary}
                      </p>
                    )}
                  </div>

                  <div className="result-actions">
                    {podcastPlayingIndex >= 0 ? (
                      <button
                        type="button"
                        className="vb-btn vb-btn-danger"
                        onClick={stopPodcast}
                      >
                        <IconStop size={15} /> Stop Episode ({podcastPlayingIndex + 1}/
                        {podcastEpisode.script.length})
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="vb-btn vb-btn-primary"
                        onClick={() => startPodcastPlayback(podcastEpisode, 0)}
                      >
                        <IconPlay size={15} /> Play Full Episode
                      </button>
                    )}
                  </div>
                </div>

                <div className="feed-list" style={{ marginTop: "14px" }}>
                  {podcastEpisode.script.map((line, idx) => {
                    const isPlayingLine = podcastPlayingIndex === idx;
                    const isMale = line.gender === "Male";
                    return (
                      <div
                        key={idx}
                        className="feed-item"
                        style={{
                          borderColor: isPlayingLine
                            ? "var(--cyan)"
                            : isMale
                              ? "rgba(139, 92, 246, 0.28)"
                              : "rgba(34, 211, 238, 0.24)",
                          background: isPlayingLine
                            ? "linear-gradient(135deg, rgba(139,92,246,0.22), rgba(34,211,238,0.14))"
                            : undefined,
                        }}
                      >
                        <div className="result-header" style={{ marginBottom: 0 }}>
                          <div className="badge-row" style={{ marginTop: 0 }}>
                            <span className="meta-badge">
                              {line.speaker} ({line.gender})
                            </span>
                            {isPlayingLine && (
                              <span className="meta-badge" style={{ color: "#fff" }}>
                                Speaking Now
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="small-action-button"
                            onClick={() => startPodcastPlayback(podcastEpisode, idx)}
                          >
                            <IconPlay size={13} /> Play from here
                          </button>
                        </div>
                        <div style={{ fontSize: "14.5px", color: "#fff", lineHeight: 1.7 }}>
                          {line.text}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {/* 9. SETTINGS */}
        {activeView === "settings" && (
          <section className="page-view">
            <div className="glass-card">
              <span className="card-kicker">APPEARANCE & PERSONALIZATION</span>
              <h3 style={{ margin: "0 0 16px" }}>Workspace Preferences</h3>
              <div className="control-grid">
                <div className="field-group">
                  <label htmlFor="pref-username">Display Name</label>
                  <input
                    id="pref-username"
                    type="text"
                    value={prefs.userName}
                    onChange={(e) => setPrefs((p) => ({ ...p, userName: e.target.value }))}
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="pref-theme">Color Theme</label>
                  <select
                    id="pref-theme"
                    value={prefs.theme}
                    onChange={(e) => setPrefs((p) => ({ ...p, theme: e.target.value }))}
                  >
                    <option value="midnight">Midnight Violet & Cyan</option>
                    <option value="aurora">Aurora Electric Blue</option>
                    <option value="nebula">Deep Nebula Purple</option>
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="pref-src-lang">Default Speech Input Language</label>
                  <select
                    id="pref-src-lang"
                    value={prefs.defaultSourceCode}
                    onChange={(e) => {
                      setPrefs((p) => ({ ...p, defaultSourceCode: e.target.value }));
                      setSourceLanguage(e.target.value);
                    }}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.flag} {item.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="pref-resp-lang">Default AI Response Language</label>
                  <select
                    id="pref-resp-lang"
                    value={prefs.defaultResponseLang}
                    onChange={(e) => {
                      setPrefs((p) => ({ ...p, defaultResponseLang: e.target.value }));
                      setLanguage(e.target.value);
                    }}
                  >
                    {languageCatalog.map((item) => (
                      <option key={item.name} value={item.name}>
                        {item.flag} {item.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="action-row" style={{ marginTop: "18px" }}>
                <button
                  type="button"
                  className={`vb-btn ${prefs.autoSpeak ? "vb-btn-primary" : "vb-btn-ghost"}`}
                  onClick={() => setPrefs((p) => ({ ...p, autoSpeak: !p.autoSpeak }))}
                >
                  <IconVolume size={16} />
                  Auto-Speak AI Replies: {prefs.autoSpeak ? "ON" : "OFF"}
                </button>

                <button
                  type="button"
                  className={`vb-btn ${prefs.useAiSttFallback ? "vb-btn-primary" : "vb-btn-ghost"}`}
                  onClick={() =>
                    setPrefs((p) => ({ ...p, useAiSttFallback: !p.useAiSttFallback }))
                  }
                >
                  <IconMic size={16} />
                  Speech Capture: {prefs.useAiSttFallback ? "Gemini AI Audio (/speech-to-text)" : "Browser Web Speech API"}
                </button>
              </div>
            </div>

            <div className="glass-card">
              <span className="card-kicker">SYSTEM DIAGNOSTICS</span>
              <h3 style={{ margin: "0 0 12px" }}>Connected Backend Services</h3>
              <div className="badge-row">
                <span className="meta-badge">Status: {health.status}</span>
                <span className="meta-badge">Gemini: {health.gemini}</span>
                <span className="meta-badge">TTS: {health.tts}</span>
                <span className="meta-badge">Database: {health.database}</span>
                {projectInfo?.technologies?.map((tech) => (
                  <span className="meta-badge" key={tech}>
                    {tech}
                  </span>
                ))}
              </div>
            </div>
          </section>
        )}

        <footer className="app-footer">
          <span>
            <strong style={{ color: "#fff" }}>VoiceBridge AI</strong> · Intelligent Multilingual Voice Communication Platform
          </span>
          <span>10 Languages · Gemini AI · Edge TTS · SQLite</span>
        </footer>
      </main>
    </div>
  );
}

export default App;

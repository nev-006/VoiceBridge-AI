import axios from "axios";

function resolveApiBaseUrl() {
  const envUrl = import.meta.env.VITE_API_URL;
  if (envUrl && typeof envUrl === "string") {
    return envUrl.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host && host !== "localhost" && host !== "127.0.0.1") {
      return `${window.location.protocol}//${host}:8000`;
    }
  }
  return "http://127.0.0.1:8000";
}

export const API_BASE_URL = resolveApiBaseUrl();

export const WS_BASE_URL = API_BASE_URL.replace(/^https:/i, "wss:").replace(
  /^http:/i,
  "ws:"
);

const API = axios.create({
  baseURL: API_BASE_URL,
  timeout: 45000,
});

export async function fetchHealth() {
  const res = await API.get("/health");
  return res.data;
}

export async function fetchStatus() {
  const res = await API.get("/status");
  return res.data;
}

export async function fetchLanguages() {
  const res = await API.get("/languages");
  return res.data;
}

export async function fetchProjectInfo() {
  const res = await API.get("/project-info");
  return res.data;
}

export async function fetchVoices() {
  const res = await API.get("/voices");
  return res.data;
}

export async function postAssistantMessage({
  text,
  target_language,
  source_language,
  conversation_id,
}) {
  const res = await API.post("/message", {
    text,
    target_language,
    source_language,
    conversation_id,
  });
  return res.data;
}

export async function postTranslation({
  text,
  target_language,
  source_language,
  conversation_id,
}) {
  const res = await API.post("/translate", {
    text,
    target_language,
    source_language,
    conversation_id,
  });
  return res.data;
}

export async function postVoiceToAction({
  text,
  target_language,
  tone,
  channel,
  conversation_id,
}) {
  const res = await API.post("/voice-to-action", {
    text,
    target_language,
    tone,
    channel,
    conversation_id,
  });
  return res.data;
}

export async function postPodcast({
  topic,
  target_language,
  style,
  turns,
  sentences_per_turn,
  conversation_id,
}) {
  const res = await API.post("/podcast", {
    topic,
    target_language,
    style,
    turns,
    sentences_per_turn,
    conversation_id,
  });
  return res.data;
}

export async function postDetectLanguage(text) {
  const res = await API.post("/detect-language", { text });
  return res.data;
}

export async function postSpeechToText({ audio_base64, mime_type, language }) {
  const res = await API.post("/speech-to-text", {
    audio_base64,
    mime_type,
    language,
  });
  return res.data;
}

export async function postInterpreterTurn(payload) {
  const res = await API.post("/interpreter/turn", payload);
  return res.data;
}

export async function fetchConversations(search = "") {
  const res = await API.get("/conversations", {
    params: search ? { search } : {},
  });
  return res.data;
}

export async function fetchConversationDetail(conversationId) {
  const res = await API.get(`/conversations/${conversationId}`);
  return res.data;
}

export async function removeConversation(conversationId) {
  const res = await API.delete(`/conversations/${conversationId}`);
  return res.data;
}

export async function clearConversations() {
  const res = await API.delete("/conversations");
  return res.data;
}

export async function fetchAnalytics() {
  const res = await API.get("/analytics");
  return res.data;
}

export default API;

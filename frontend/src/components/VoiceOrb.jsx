import React from "react";
import { IconMic, IconMicOff, IconSparkles, IconStop, IconVolume } from "./Icons";

const STATE_LABELS = {
  idle: "Ready for Voice Input",
  listening: "Listening Live",
  processing: "Processing Speech & Intent",
  responding: "Generating Multilingual Reply",
  speaking: "Speaking Neural Voice",
  error: "Audio / Recognition Error",
};

export function VoiceOrb({
  state = "idle",
  durationSeconds = 0,
  audioBins = [],
  muted = false,
  errorMessage = "",
  onStart,
  onStop,
  onToggleMute,
  onStopAudio,
  onClearError,
  onUseAiMic,
  disabled = false,
}) {
  const formattedTime = `${String(Math.floor(durationSeconds / 60)).padStart(2, "0")}:${String(
    durationSeconds % 60
  ).padStart(2, "0")}`;

  const bars =
    audioBins && audioBins.length === 24
      ? audioBins
      : Array.from({ length: 24 }, (_, idx) => {
          if (state === "listening" || state === "speaking") {
            return 0.35 + ((idx * 17) % 65) / 100;
          }
          if (state === "processing" || state === "responding") {
            return 0.28 + ((idx * 11) % 35) / 100;
          }
          return 0.18 + ((idx % 5) * 0.05);
        });

  const isListening = state === "listening";
  const isSpeaking = state === "speaking";
  const isProcessing = state === "processing" || state === "responding";

  return (
    <div className={`voice-stage state-${state}`}>
      <div className="voice-particles" aria-hidden="true">
        <span className="vp vp-1" />
        <span className="vp vp-2" />
        <span className="vp vp-3" />
        <span className="vp vp-4" />
        <span className="vp vp-5" />
        <span className="vp vp-6" />
      </div>

      <div className="voice-status-strip">
        <span className={`status-pill pill-${state}`}>
          <span className="pill-dot" />
          {STATE_LABELS[state] || STATE_LABELS.idle}
        </span>
        <span className="duration-badge" aria-label="Recording duration">
          {formattedTime}
        </span>
      </div>

      <div className="orb-container">
        <div className="orb-ring orb-ring-outer" />
        <div className="orb-ring orb-ring-mid" />
        <div className="orb-ring orb-ring-spin" />

        <button
          type="button"
          className={`orb-core orb-${state}`}
          onClick={isListening ? onStop : onStart}
          disabled={disabled && !isListening}
          aria-label={isListening ? "Stop microphone" : "Start microphone"}
        >
          <span className="orb-inner-sheen" />
          <span className="orb-icon-wrap">
            {isListening ? (
              <IconStop size={30} />
            ) : isProcessing ? (
              <IconSparkles size={30} />
            ) : isSpeaking ? (
              <IconVolume size={30} />
            ) : (
              <IconMic size={32} />
            )}
          </span>
        </button>
      </div>

      <div className={`waveform-bars ${isListening || isSpeaking ? "active" : ""}`} aria-hidden="true">
        {bars.map((val, i) => (
          <span
            key={i}
            className="wave-bar"
            style={{
              height: `${Math.max(14, Math.round(val * 54))}px`,
              animationDelay: `${(i % 8) * 90}ms`,
            }}
          />
        ))}
      </div>

      <div className="voice-stage-controls">
        {!isListening ? (
          <button
            type="button"
            className="vb-btn vb-btn-primary"
            onClick={onStart}
            disabled={disabled}
          >
            <IconMic size={16} />
            Start Listening
          </button>
        ) : (
          <button
            type="button"
            className="vb-btn vb-btn-danger"
            onClick={onStop}
          >
            <IconStop size={15} />
            Stop Listening
          </button>
        )}

        <button
          type="button"
          className={`vb-btn vb-btn-ghost ${muted ? "is-muted" : ""}`}
          onClick={onToggleMute}
          title={muted ? "Unmute playback" : "Mute playback"}
        >
          {muted ? <IconMicOff size={16} /> : <IconVolume size={16} />}
          {muted ? "Muted" : "Audio On"}
        </button>

        {isSpeaking && (
          <button
            type="button"
            className="vb-btn vb-btn-danger"
            onClick={onStopAudio}
          >
            <IconStop size={15} />
            Stop Audio
          </button>
        )}
      </div>

      {state === "error" && errorMessage && (
        <div
          className="error-banner"
          role="alert"
          style={{ width: "100%", maxWidth: "620px", position: "relative", zIndex: 2 }}
        >
          <span>{errorMessage}</span>
          <div style={{ display: "flex", gap: "8px", flexShrink: 0 }}>
            {onUseAiMic && (
              <button
                type="button"
                className="small-action-button"
                onClick={onUseAiMic}
              >
                Use AI Mic
              </button>
            )}
            {onClearError && (
              <button
                type="button"
                className="small-action-button"
                onClick={onClearError}
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

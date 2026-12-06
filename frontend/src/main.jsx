import { Component, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";

class RootErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error.",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: "100vh",
            display: "grid",
            placeItems: "center",
            padding: "24px",
            background: "#050814",
            color: "#f4f6ff",
            fontFamily: "DM Sans, sans-serif",
          }}
        >
          <div
            style={{
              maxWidth: "480px",
              padding: "24px",
              borderRadius: "16px",
              border: "1px solid rgba(251,113,133,0.4)",
              background: "rgba(15,21,43,0.92)",
            }}
          >
            <h2 style={{ marginTop: 0 }}>VoiceBridge UI Recovered</h2>
            <p style={{ color: "#c4cbe6", fontSize: "14px" }}>{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: "" });
                window.location.reload();
              }}
              style={{
                padding: "10px 18px",
                borderRadius: "10px",
                border: "none",
                background: "#7c3aed",
                color: "#fff",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Reload VoiceBridge AI
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>
);

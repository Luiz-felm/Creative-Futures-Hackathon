import React from "react";
import ReactDOM from "react-dom/client";
import { Root } from "@stratakit/mui";
import { App } from "@/app/App";
import "cesium/Build/Cesium/Widgets/widgets.css";

const query = new URLSearchParams(window.location.search);
// The registered Bentley redirect URI may be the app root, so the sign-in popup or renewal iframe lands here.
const isBentleyCallback = (Boolean(window.opener) || window.parent !== window) && query.has("state") && (query.has("code") || query.has("error"));

if (isBentleyCallback) {
  void import("@/providers/bentley/callback");
} else {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <Root colorScheme="dark" className="app-root"><App /></Root>
    </React.StrictMode>,
  );
}

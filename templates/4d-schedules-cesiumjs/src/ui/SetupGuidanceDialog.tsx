import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Link,
} from "@mui/material";
import { Root } from "@stratakit/mui";

import { COLOR_SCHEME } from "./ganttUiTypes";

export type RequiredEnvKey =
  | "VITE_ION_TOKEN"
  | "VITE_CLIENT_ID"
  | "VITE_IMODEL_ID"
  | "VITE_ITWIN_ID";

interface SetupGuidanceDialogProps {
  missingKeys: RequiredEnvKey[];
}

function errorMessage(reason: unknown, fallback: string): string {
  if (reason instanceof Error) return reason.message;
  if (reason && typeof reason === "object" && "message" in reason && typeof reason.message === "string") {
    return reason.message;
  }
  return fallback;
}

function SetupGuidanceDialog({ missingKeys }: SetupGuidanceDialogProps) {
  const [openingEnv, setOpeningEnv] = useState(false);
  const [envStatus, setEnvStatus] = useState<{ severity: "success" | "error"; message: string }>();

  const redirectUri = typeof window !== "undefined" ? window.location.origin : "http://localhost:5173";
  const missingList = missingKeys.join(", ");

  async function handleOpenEnv() {
    setOpeningEnv(true);
    setEnvStatus(undefined);
    try {
      const response = await fetch("/__open-env", { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        created?: boolean;
        error?: string;
      };
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || "Could not open .env automatically.");
      }
      setEnvStatus({
        severity: "success",
        message: payload.created
          ? `Created .env from .env.example and opened it. Paste ${missingList} and save.`
          : `Opened .env. Paste ${missingList} and save.`,
      });
    } catch (reason) {
      setEnvStatus({
        severity: "error",
        message: `${errorMessage(reason, "Could not open .env automatically.")} Copy .env.example to .env in the project folder and add ${missingList}.`,
      });
    } finally {
      setOpeningEnv(false);
    }
  }

  return (
    <Root colorScheme={COLOR_SCHEME}>
      <Dialog open fullWidth maxWidth="md" aria-labelledby="setup-guidance-dialog-title">
        <DialogTitle id="setup-guidance-dialog-title">Configure 4D Schedules Viewer</DialogTitle>
        <DialogContent>
          <div className="setup-guidance">
            <Alert severity="info">
              Environment variables are not configured yet. Missing in <code>.env</code>:{" "}
              {missingKeys.map((key, index) => (
                <span key={key}>
                  {index > 0 ? ", " : ""}
                  <code>{key}</code>
                </span>
              ))}
              .
            </Alert>
            <ol className="setup-guidance-steps">
              <li>
                <strong>Bentley IMS Client ID</strong> (<code>VITE_CLIENT_ID</code>): Open{" "}
                <Link href="https://developer.bentley.com/my-apps" target="_blank" rel="noopener noreferrer">
                  Bentley Developer Portal (My Apps)
                </Link>{" "}
                and click <strong>Register New</strong> (
                <Link
                  href="https://developer.bentley.com/tutorials/register-and-modify-application/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  registration guide
                </Link>
                ). Choose <strong>SPA</strong>, select the <code>itwin-platform</code> scope, and add the redirect URI{" "}
                <code>{redirectUri}</code>.
              </li>
              <li>
                <strong>Cesium ion Access Token</strong> (<code>VITE_ION_TOKEN</code>): Open{" "}
                <Link href="https://ion.cesium.com/tokens" target="_blank" rel="noopener noreferrer">
                  Cesium ion Access Tokens
                </Link>{" "}
                and copy a token with <code>assets:read</code> scope.
              </li>
              <li>
                <strong>iTwin &amp; iModel IDs</strong> (<code>VITE_ITWIN_ID</code>, <code>VITE_IMODEL_ID</code>): Copy
                the iTwin ID and iModel ID for an iModel with a Synchro 4D construction schedule from{" "}
                <Link href="https://developer.bentley.com/my-imodels" target="_blank" rel="noopener noreferrer">
                  My iModels
                </Link>
                .
              </li>
              <li>
                Click <strong>Open .env</strong> below, paste the values, and save (Vite reloads automatically; restart
                the dev server if needed).
              </li>
            </ol>
            <div className="setup-guidance-actions">
              <Button variant="contained" onClick={() => void handleOpenEnv()} disabled={openingEnv}>
                {openingEnv ? "Opening .env…" : "Open .env"}
              </Button>
              <Button
                variant="outlined"
                component="a"
                href="https://developer.bentley.com/my-apps"
                target="_blank"
                rel="noopener noreferrer"
              >
                Create App on Bentley Developer Portal
              </Button>
              <Button
                variant="outlined"
                component="a"
                href="https://ion.cesium.com/tokens"
                target="_blank"
                rel="noopener noreferrer"
              >
                Open Cesium ion Tokens
              </Button>
            </div>
            {envStatus && (
              <Alert severity={envStatus.severity} className="setup-guidance-status">
                {envStatus.message}
              </Alert>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </Root>
  );
}

export function mountSetupGuidance(container: HTMLElement, missingKeys: RequiredEnvKey[]): void {
  const root = createRoot(container);
  root.render(<SetupGuidanceDialog missingKeys={missingKeys} />);
}

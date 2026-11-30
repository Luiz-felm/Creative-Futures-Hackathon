export type SafeError = {
  code: string;
  stage: string;
  provider?: "bentley";
  retryable: boolean;
  recoveryAction?: "connect" | "retry-read";
  httpStatus?: number;
  message: string;
};

const SECRET_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\b(access_token|refresh_token|client_secret|authorization|sas|sig)=([^&\s]+)/gi,
  /https?:\/\/[^\s"'<>]+/gi,
];

function removeControls(value: string): string {
  return Array.from(value)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("");
}

export function redactDiagnostic(value: string): string {
  let safe = removeControls(value).slice(0, 500);
  for (const pattern of SECRET_PATTERNS) safe = safe.replace(pattern, "[redacted]");
  return safe;
}

export function safeError(
  code: string,
  stage: string,
  message: string,
  options: { provider?: "bentley"; retryable?: boolean; recoveryAction?: SafeError["recoveryAction"]; httpStatus?: number } = {},
): SafeError {
  return {
    code: code.replace(/[^A-Z0-9_-]/gi, "").slice(0, 48) || "UNKNOWN",
    stage: stage.replace(/[^A-Z0-9_-]/gi, "").slice(0, 48) || "unknown",
    ...(options.provider ? { provider: options.provider } : {}),
    retryable: options.retryable ?? false,
    ...(options.recoveryAction ? { recoveryAction: options.recoveryAction } : {}),
    ...(options.httpStatus && options.httpStatus >= 100 && options.httpStatus <= 599 ? { httpStatus: options.httpStatus } : {}),
    message: redactDiagnostic(message),
  };
}

import { processBentleyCallback } from "./auth";

void processBentleyCallback().then(
  () => { document.body.textContent = "Bentley sign-in complete. You may close this window."; },
  () => { document.body.textContent = "Bentley sign-in could not be verified. Close this window and retry."; },
);

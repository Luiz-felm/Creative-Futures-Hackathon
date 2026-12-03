import { BrowserAuthorizationClient } from "@itwin/browser-authorization";

/**
 * Sign in to iTwin Platform via OIDC redirect flow.
 * Returns the access token (with "Bearer " prefix).
 */
export async function signIn(clientId: string): Promise<{
  accessToken: string;
  authClient: BrowserAuthorizationClient;
}> {
  const redirectUri = window.location.origin;

  const authClient = new BrowserAuthorizationClient({
    authority: "https://ims.bentley.com",
    clientId,
    scope: "itwin-platform",
    redirectUri,
    responseType: "code",
    silentRedirectUri: redirectUri,
  });

  // Detect returning from OIDC redirect (code + state in query string)
  const params = new URLSearchParams(window.location.search);
  const isCallback = params.has("code") && params.has("state");

  if (isCallback) {
    await authClient.handleSigninCallback();
    window.history.replaceState({}, "", window.location.pathname + window.location.hash);
  } else {
    await authClient.signInRedirect();
  }

  const accessToken = await authClient.getAccessToken();
  return { accessToken, authClient };
}

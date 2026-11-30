import { UserManager, WebStorageStateStore } from "oidc-client-ts";
import { config } from "@/app/config";
import { safeError } from "@/errors/safeError";

let manager: UserManager | undefined;
let epoch = 0;

export type BentleySession = {
  accessToken: string;
  accountKey: string;
  epoch: number;
};

function getManager(): UserManager {
  if (!config.VITE_BENTLEY_CLIENT_ID) {
    throw safeError("BENTLEY_NOT_CONFIGURED", "authorization", "Bentley access is not configured.", { provider: "bentley", recoveryAction: "connect" });
  }
  manager ??= new UserManager({
    authority: config.VITE_BENTLEY_AUTHORITY,
    client_id: config.VITE_BENTLEY_CLIENT_ID,
    redirect_uri: config.VITE_BENTLEY_REDIRECT_URI,
    // The sign-in redirect also serves silent renewal; it is the one URI known to be registered.
    silent_redirect_uri: config.VITE_BENTLEY_REDIRECT_URI,
    response_type: "code",
    scope: "openid itwin-platform",
    automaticSilentRenew: false,
    userStore: new WebStorageStateStore({ store: window.localStorage }),
    stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
  });
  return manager;
}

export async function connectBentley(): Promise<BentleySession> {
  const user = await getManager().signinPopup({ popupWindowFeatures: { width: 560, height: 720 } });
  if (!user.access_token || !user.profile.sub || !user.profile.iss) {
    throw safeError("BENTLEY_INVALID_IDENTITY", "authorization", "Bentley returned an invalid sign-in response.", { provider: "bentley", recoveryAction: "connect" });
  }
  return { accessToken: user.access_token, accountKey: `${user.profile.iss}|${user.profile.sub}`, epoch: ++epoch };
}

// Contacts Bentley only to renew an expired stored sign-in; never when nothing is stored.
export async function restoreBentleySession(): Promise<BentleySession | undefined> {
  if (!config.VITE_BENTLEY_CLIENT_ID) return undefined;
  let user = await getManager().getUser();
  if (user?.expired) {
    try {
      user = await getManager().signinSilent();
    } catch {
      await getManager().removeUser();
      return undefined;
    }
  }
  if (!user || !user.access_token || !user.profile.sub || !user.profile.iss) return undefined;
  return { accessToken: user.access_token, accountKey: `${user.profile.iss}|${user.profile.sub}`, epoch: ++epoch };
}

export async function processBentleyCallback(): Promise<void> {
  const callback = new URL(config.VITE_BENTLEY_REDIRECT_URI);
  if (window.location.origin !== callback.origin || window.location.pathname !== callback.pathname) {
    throw safeError("BENTLEY_CALLBACK_MISMATCH", "callback", "Bentley callback origin or path did not match.", { provider: "bentley" });
  }
  if (window.opener) await getManager().signinPopupCallback();
  else await getManager().signinSilentCallback();
}

export async function disconnectBentley(): Promise<void> {
  epoch += 1;
  if (manager) await manager.removeUser();
}

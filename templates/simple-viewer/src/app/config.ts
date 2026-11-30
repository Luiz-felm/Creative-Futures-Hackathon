import { z } from "zod";

const publicConfigSchema = z.object({
  VITE_ION_TOKEN: z.string().trim().optional(),
  VITE_BENTLEY_CLIENT_ID: z.string().trim().optional(),
  VITE_BENTLEY_AUTHORITY: z.string().url().default("https://ims.bentley.com"),
  VITE_BENTLEY_REDIRECT_URI: z.string().url().default("http://127.0.0.1:5173/auth-callback.html"),
  VITE_BENTLEY_SILENT_REDIRECT_URI: z.string().url().default("http://127.0.0.1:5173/silent-callback.html"),
});

export const config = publicConfigSchema.parse(import.meta.env);

export const bentleyConfigured = Boolean(config.VITE_BENTLEY_CLIENT_ID);

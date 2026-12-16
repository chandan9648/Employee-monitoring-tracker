import { initializeApp, getApps } from "firebase/app";
import { getAuth } from "firebase/auth";
import { type AppCheck, ReCaptchaV3Provider, initializeAppCheck } from "firebase/app-check";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID
};

export const firebaseConfigured = Boolean(config.apiKey && config.projectId && config.appId);
export const app = getApps().length ? getApps()[0] : initializeApp(config);
export const auth = getAuth(app);

/** Firebase App Check (optional): enabled when a reCAPTCHA v3 site key is configured. */
export const appCheck: AppCheck | null = typeof window !== "undefined" && process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY
  ? initializeAppCheck(app, { provider: new ReCaptchaV3Provider(process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true })
  : null;

/** Every environment variable the app reads, in one place. See .env.example. */
const int = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isFinite(n) ? n : fallback;
};
const bool = (name: string, fallback: boolean) =>
  process.env[name] === undefined ? fallback : /^(1|true|yes|on)$/i.test(process.env[name]!);

export const config = {
  get databaseUrl() {
    return process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  },
  /** Used to sign console sessions, encrypt stored TMS keys and hash phone numbers. */
  get appSecret() {
    const secret = process.env.APP_SECRET || this.databaseUrl;
    if (!secret && process.env.NODE_ENV === "production" && !process.env.ALLOW_LOCAL_DB)
      throw new Error("Set APP_SECRET or DATABASE_URL");
    return secret || "local-development-only";
  },
  get appUrl() {
    const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    return (process.env.APP_URL || (host ? `https://${host}` : "")).replace(/\/$/, "");
  },
  get tmsBaseUrl() {
    return (process.env.TMS_BASE_URL || "https://d2fx6o52qv8n2b.cloudfront.net").replace(/\/$/, "");
  },
  /** Optional: without it the app creates its own sandbox tenant on first use. */
  get tmsApiKey() {
    return process.env.TMS_API_KEY || "";
  },
  get evalHooks() {
    return bool("EVAL_HOOKS_ENABLED", false);
  },
  get autoContact() {
    return bool("AUTO_CONTACT", true);
  },
  get reminderAfterMinutes() {
    return int("REMINDER_AFTER_MINUTES", 60);
  },
  get cronSecret() {
    return process.env.CRON_SECRET || "";
  },
  get opsPassword() {
    return process.env.OPS_PASSWORD || "rescue-demo-2026";
  },
  llm: {
    get enabled() {
      return Boolean(process.env.ANTHROPIC_API_KEY) && bool("LLM_ENABLED", true);
    },
    get model() {
      return process.env.LLM_MODEL || "claude-opus-5-6";
    },
    /** USD per million tokens; defaults are the list price of the default model. */
    get inputUsd() {
      return Number(process.env.LLM_INPUT_USD_PER_MTOK || 4);
    },
    get outputUsd() {
      return Number(process.env.LLM_OUTPUT_USD_PER_MTOK || 20);
    },
  },
  /** Business assumptions, shown as assumptions wherever they are used. */
  get usdInr() {
    return Number(process.env.USD_INR || 90);
  },
  get rtoCostInr() {
    return int("RTO_COST_INR", 175); // midpoint of the brief's INR 150-200
  },
  get proactiveMessageInr() {
    return Number(process.env.PROACTIVE_MESSAGE_INR || 0.15); // assumed WhatsApp utility template price
  },
};

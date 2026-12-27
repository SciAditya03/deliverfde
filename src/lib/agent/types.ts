export type Language = "en" | "hinglish" | "hi" | "ta";
export type Slot = "morning" | "afternoon" | "evening";
export const SLOTS: Slot[] = ["morning", "afternoon", "evening"];

/** What a customer message can mean. One message can carry several signals. */
export type Signal =
  | "stop" | "sensitive" | "abuse" | "human" | "received" | "paid"
  | "yes" | "no" | "want" | "rto" | "not_ordered" | "prepaid" | "discount"
  | "wrong_address" | "wrong_pincode" | "address_ok" | "no_landmark" | "no_attempt" | "asap" | "any_slot"
  | "ask_order" | "ask_identity" | "ask_when" | "thanks" | "greeting" | "off_topic";

export interface AddressParts {
  line1?: string;
  landmark?: string;
  /** The rest of the street, sent when we had asked for the landmark. */
  street?: string;
  pincode?: string;
  /** A pincode-like number that cannot be a pincode, such as 40002. */
  badPincode?: string;
}

/** The output of reading one customer message, whoever read it (rules or LLM). */
export interface Understanding {
  signals: Signal[];
  /** Days from today (IST). Not yet validated against the TMS rules. */
  dayOffset?: number;
  slot?: Slot;
  address?: AddressParts;
  altPhone?: string;
  language?: Language;
  engine: "rules" | "llm";
  /** Share of the message the rules could explain, 0..1. Low means: ask the LLM. */
  coverage: number;
}

export interface Draft {
  reattempt?: { date?: string; slot?: Slot };
  address?: { line1?: string; landmark?: string; pincode?: string; city?: string; noLandmark?: boolean };
  prepaid?: boolean;
  rto?: boolean;
  notOrdered?: boolean;
  note?: string;
}
export type Awaiting = "open" | "confirm" | "date" | "slot" | "line1" | "landmark" | "pincode";

/** Conversation memory: everything the policy needs to remember between messages. */
export interface Memory {
  draft: Draft;
  awaiting: Awaiting;
  unclear: number;
  /** What has already been written to the TMS in this conversation. */
  done: { reattempt?: { date: string; slot: Slot }; address?: boolean; prepaid?: boolean; rto?: boolean };
  /** A confirmed plan the TMS has not accepted yet (outage). It is retried, never asked again. */
  queued?: Plan;
}
/** Confirmed work, ready to be written. */
export interface Plan {
  address?: { line1: string; landmark: string; city: string; pincode: string };
  prepaid?: true;
  reattempt?: { date: string; slot: Slot; note?: string };
  rto?: { reason: string };
}
export const newMemory = (): Memory => ({ draft: {}, awaiting: "open", unclear: 0, done: {} });

export type AgentState =
  | "CREATED" | "ANALYSING" | "CONTACT_PENDING" | "CUSTOMER_REPLIED" | "RESOLVING"
  | "AWAITING_CONFIRMATION" | "RESOLVED" | "ESCALATED" | "FAILED";

/** The only state changes allowed. Anything else is a bug and throws. */
export const TRANSITIONS: Record<AgentState, AgentState[]> = {
  CREATED: ["ANALYSING", "FAILED", "ESCALATED"],
  ANALYSING: ["CONTACT_PENDING", "ESCALATED", "FAILED"],
  CONTACT_PENDING: ["CUSTOMER_REPLIED", "ESCALATED", "FAILED"],
  CUSTOMER_REPLIED: ["AWAITING_CONFIRMATION", "RESOLVING", "RESOLVED", "ESCALATED", "FAILED"],
  AWAITING_CONFIRMATION: ["CUSTOMER_REPLIED", "RESOLVING", "ESCALATED", "FAILED"],
  RESOLVING: ["RESOLVED", "CUSTOMER_REPLIED", "AWAITING_CONFIRMATION", "ESCALATED", "FAILED"],
  RESOLVED: ["CUSTOMER_REPLIED", "ESCALATED", "FAILED"],
  ESCALATED: ["CUSTOMER_REPLIED", "RESOLVED", "FAILED"],
  FAILED: ["CUSTOMER_REPLIED", "ESCALATED"],
};
export const canMove = (from: AgentState, to: AgentState) => from === to || TRANSITIONS[from].includes(to);

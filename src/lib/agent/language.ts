import type { Language } from "./types";

const HINGLISH =
  /\b(hai|hain|hoon|hu|tha|thi|nahi|nahin|nhi|nai|haan|han|haa|ji|kal|parso|parson|aaj|subah|dopahar|dopeher|shaam|sham|raat|mein|mujhe|mera|meri|mere|maine|aap|tum|kya|kab|kaun|kyun|kyu|kaise|kaha|kahan|chahiye|chaiye|karo|kar|kardo|karna|bhej|bhejo|bhejna|dena|dedo|lena|lunga|lungi|galat|sahi|theek|thik|ghar|paas|wapas|abhi|baad|bhai|bhaiya|phir|toh|hi|ko|ka|ki|ke|se|par|pe|wala|wali|accha|acha|aana|aao|aa|jao|baje|paisa|paise|nakad|bilkul|yaar|matlab|raha|rahe|rahi|hua|hoga|gaya|milega|koi|sab|bas|mat|na|main|hum|pata|makaan|gali)\b/gi;
const TANGLISH = /\b(naalai|naalaikku|nalaiku|naalaiku|innaiku|innikku|kaalai|kaalaila|maalai|saayangalam|vendam|vendaam|venum|vendum|aama|illai|illa|anuppunga|vaanga|veetla|enaku|sari|panna|pannunga)\b/gi;

/**
 * Script first, then vocabulary. Returns undefined when the message carries no language
 * ("ok", "STOP", "560038"), so the conversation keeps the language it already had.
 */
export function detectLanguage(text: string): Language | undefined {
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const devanagari = count(/[\u0900-\u097F]/g);
  const tamil = count(/[\u0B80-\u0BFF]/g);
  if (tamil >= 2 && tamil >= devanagari) return "ta";
  if (devanagari >= 2) return "hi";
  const asked = text.match(/\b(english|hindi|tamil)\b.{0,20}\b(please|speak|talk|reply|write|only|mein|me|baat|bolo|la)\b|\b(?:speak|reply|talk|write)\b.{0,12}\b(english|hindi|tamil)\b/i);
  if (asked) return ({ english: "en", hindi: "hi", tamil: "ta" } as const)[(asked[1] ?? asked[3]).toLowerCase() as "english"];
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  if (count(TANGLISH) >= 2 || (count(TANGLISH) === 1 && words.length <= 4)) return "ta";
  const hinglish = count(HINGLISH);
  if (hinglish >= 2 || (hinglish === 1 && words.length <= 4)) return "hinglish";
  // Short, universal words say nothing about the language.
  const meaningful = words.filter((w) => !/^(ok|okay|yes|no|stop|hi|hello|hey|thanks|thank|you|upi|cod|online|pin|pincode|cancel|sorry|evening|morning|afternoon|done|k|fine|correct)$/.test(w));
  return meaningful.length >= 2 || /\b(yes, correct|thank you|it is)\b/i.test(text) ? "en" : undefined;
}

const TAMIL_NADU = /chennai|coimbatore|madurai|trichy|tiruchirappalli|salem|tirunelveli/i;
const HINDI_BELT = /delhi|lucknow|patna|jaipur|kanpur|varanasi|noida|gurugram|gurgaon|ghaziabad|agra|bhopal|indore/i;

/**
 * Opening language: the TMS preference if there is one, otherwise a guess from the desk lead's
 * description (Tamil Nadu -> Tamil, north -> Hinglish). The first reply corrects a wrong guess.
 */
export function openingLanguage(preferred: string | null, city: string, allowed: string[]): Language {
  const known = ({ en: "en", hi: "hi", ta: "ta", hinglish: "hinglish" } as Record<string, Language>)[(preferred ?? "").toLowerCase()];
  const guess: Language = known ?? (TAMIL_NADU.test(city) ? "ta" : HINDI_BELT.test(city) ? "hinglish" : "en");
  return allowed.includes(guess) ? guess : ((allowed[0] as Language) ?? "en");
}

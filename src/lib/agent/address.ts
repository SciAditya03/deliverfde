import type { AddressParts } from "./types";

/** Hindi and Tamil digits to ASCII. */
export const asciiDigits = (s: string) =>
  s.replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966)).replace(/[\u0BE6-\u0BEF]/g, (d) => String(d.charCodeAt(0) - 0x0be6));

const PIN_WORD = String.raw`(?:pin\s*code|pincode|pin|postal code|zip(?:\s*code)?|पिनकोड|पिन\s*कोड|पिन|பின்\s*கோடு|பின்கோடு|பின்)`;
const AFTER_LANDMARK = String.raw`(?:nearby|near to|near|landmark(?:\s+is)?|opposite(?: to)?|opp\.?|behind|beside|next to|adjacent to|in front of|लैंडमार्क|லேண்ட்மார்க்|அடையாளம்)`;
const BEFORE_LANDMARK = String.raw`(?:ke\s+paas|ke\s+pass|k\s+paas|ke\s+saa?mne|ke\s+peeche|ke\s+piche|ke\s+bagal|के\s*पास|के\s*सामने|के\s*पीछे|के\s*बगल|அருகில்|அருகே|பக்கத்தில்|எதிரில்|எதிரே|பின்னால்)`;
/** A token that starts a street address: "Flat 302", "B-17", "14/2", "मकान 5". */
const UNIT = String.raw`(?:(?:flat|house|plot|door|shop|room|villa|h\.?\s?no|d\.?\s?no|block|tower|wing|floor|makaan|makan|ghar|no|फ्लैट|मकान|घर|प्लॉट|பிளாட்|வீடு|வீட்டு|கதவு|எண்)\s*(?:no\.?|number|num|नंबर|எண்)?\s*[:#.-]?\s*)?[A-Za-z]{0,2}[-/]?\d{1,4}(?:[-/]?[A-Za-z0-9]{1,4})?(?![\d])`;
const PLACE = /\b(apartments?|apts?|society|residency|enclave|sector|phase|lane|street|road|rd|marg|gali|galli|mohalla|nagar|colony|vihar|layout|cross|main|salai|theru|building|heights|towers?|puram|pet|bagh|chowk|extension|block)\b|नगर|रोड|गली|कॉलोनी|सेक्टर|मोहल्ला|தெரு|நகர்|சாலை/i;

/** First three digits of the pincode for the cities in the pilot and a few metros. The TMS does not return a city. */
const CITY_OF: Record<string, string> = {
  "110": "Delhi", "122": "Gurugram", "201": "Noida", "226": "Lucknow", "302": "Jaipur", "380": "Ahmedabad", "400": "Mumbai", "411": "Pune", "500": "Hyderabad",
  "560": "Bengaluru", "600": "Chennai", "641": "Coimbatore", "700": "Kolkata", "800": "Patna",
};
export const cityOf = (pincode: string): string | undefined => CITY_OF[pincode.slice(0, 3)];

const trim = (s: string) => s.replace(/^[\s,.;:।\-–]+|[\s,.;:।\-–]+$/g, "").replace(/\s+/g, " ");

export interface ParsedAddress extends AddressParts {
  /** The message without the address, for reading the rest of it. */
  rest: string;
}

/**
 * Extracts address parts on our own servers, so that an address never has to be sent to an LLM.
 * `expecting` is what the agent last asked for: a bare "SBI ATM" is a landmark only if we asked for one.
 */
export function parseAddress(input: string, expecting?: "line1" | "landmark" | "pincode"): ParsedAddress {
  const out: AddressParts = {};
  let text = asciiDigits(input).replace(/(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/g, " "); // phone numbers are not addresses

  // 1. Pincode: labelled number of any length, or a free-standing 5-7 digit number.
  const labelled = text.match(new RegExp(`${PIN_WORD}(?:\\s*(?:is|hai|no|number|:|-|=|है|sahi|correct|\\.))*\\s*(\\d{3}\\s\\d{3}|\\d{3,8})(?!\\d)`, "i"));
  const numbers = [...text.matchAll(/(?<![\d/-])(\d{3}\s\d{3}|\d{5,7})(?![\d/-])/g)];
  const pin = labelled ?? numbers.findLast((m) => /^[1-9]\d{2}\s?\d{3}$/.test(m[1])) ?? numbers.at(-1) ?? (expecting === "pincode" ? text.match(/(?<!\d)(\d{3,8})(?!\d)/) : null);
  if (pin) {
    const digits = pin[1].replace(/\s/g, "");
    if (/^[1-9]\d{5}$/.test(digits)) out.pincode = digits;
    else out.badPincode = digits;
    text = text.replace(pin[0], " , ");
  }
  const hasPin = Boolean(pin);

  // 2. Landmark, inside one comma-separated segment.
  const before = text.match(new RegExp(`(?:^|[,.।;:\\n])\\s*([^,.।;:\\n]{2,60}?)\\s*${BEFORE_LANDMARK}`, "i"));
  const after = text.match(new RegExp(`(?<![A-Za-z])${AFTER_LANDMARK}\\s*[:\\-]?\\s*(?:the\\s+)?([^,.।;\\n]{2,60})`, "i"));
  const landmark = before ?? after;
  if (landmark) {
    const value = trim(landmark[1].replace(/\s+(?:hai|है|and|aur|please)$/i, ""));
    if (value && !/^(?:my|the|is|missing|needed)\b/i.test(value)) {
      out.landmark = value;
      text = text.replace(landmark[0], " , ");
    }
  }

  // 3. Street line: from the first house/plot/flat number to the end of its sentence.
  const cleaned = text
    .replace(/\b(?:house|flat|h)\s*(?:no|number)\.?\s*(?:is|was)?\s*missing\b[^.:]*[.:]?/gi, " ")
    .replace(/\bghar ka number (?:missing|galat)\b[^.:]*[.:]?/gi, " ")
    .replace(/\b\d{1,2}\s*(?::\d{2})?\s*(?:am|pm|baje|days?|din|%|percent|rs|rupees|minutes?|mins?|hours?|hrs?|(?:st|nd|rd|th)\s+(?:dec|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov)\w*)\b|₹\s*\d+|\d+\s*(?:बजे|दिन|மணி|நாள்)/gi, " ")
    .replace(/[.!?।]\s+(?=\S)/g, " \n "); // sentence ends, but keep "No.5"
  for (const sentence of cleaned.split("\n")) {
    const unit = sentence.match(new RegExp(`(?<![A-Za-z0-9])${UNIT}`, "i"));
    if (!unit) continue;
    const startsWithBuilding = sentence.slice(0, unit.index).match(/(?:is|hai|:|it's|address)\s+([A-Z][\w' ]+(?:,\s*[\w' ]+)*,\s*)$/);
    let line = trim((startsWithBuilding?.[1] ?? "") + sentence.slice(unit.index));
    line = trim(line.split(/\s*,(?:\s*,)+\s*/)[0]); // stop where the landmark or pincode was cut out
    line = trim(line.replace(/\s+(?:hai|है|please|pls|thanks)$/i, ""));
    const plausible = PLACE.test(line) || line.includes(",") || hasPin || expecting === "line1" || /^(?:flat|house|plot|door|h\.?\s?no)/i.test(line);
    if (plausible && /[A-Za-z\u0900-\u097F\u0B80-\u0BFF]/.test(line)) {
      out.line1 = line;
      text = text.replace(line, " ");
      break;
    }
  }
  if (!out.line1 && expecting === "line1" && PLACE.test(text)) out.line1 = trim(text);

  // 4. A bare answer to "which landmark?"
  if (expecting === "landmark" && !out.landmark && !out.line1 && !hasPin) {
    const bare = trim(input);
    if (PLACE.test(bare) && bare.includes(",")) return { ...out, street: bare, rest: "" };
    const words = bare.split(/\s+/).length;
    if (words <= 6 && !/^(?:yes|no|nahi|haan|ok|okay|none|not|nothing|stop|i|koi|हाँ|नहीं|कोई|ஆம்|இல்லை|kal|tomorrow|what|why|kya)\b/i.test(bare) && !/[?？]/.test(bare) && !/^(?:हाँ|नहीं|कोई|ஆம்|இல்லை)/.test(bare))
      out.landmark = bare;
  }
  return { ...out, rest: text };
}

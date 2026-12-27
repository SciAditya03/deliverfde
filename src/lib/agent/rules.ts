import { asciiDigits, parseAddress } from "./address";
import { daysBetween, todayIst, weekday } from "./dates";
import { detectLanguage } from "./language";
import type { Awaiting, Signal, Slot, Understanding } from "./types";

/**
 * Deterministic reader for English, Hinglish, Hindi and Tamil. It always runs, for three reasons:
 * STOP and legal threats must never depend on a model, addresses must never reach a model, and the
 * product has to work with no LLM key. \b does not work for Hindi/Tamil letters, so those are substrings.
 */
const STOP: RegExp[] = [
  /^\W*(?:please\s+|pls\s+|plz\s+)?(?:stop[\s.!]*)+(?:it|now|please|pls|karo|kar do|this)?\W*$/i,
  /(?<!bus |BUS |metro |METRO )\bSTOP\b(?!\s+(?:WASTING|LYING|THE|DELIVERY|ORDER|BEING|HARASSING))/,
  /\bstop\b.{0,25}\b(?:messag\w*|msg\w*|text(?:ing|s)?|sms|whatsapp|bhejna|contact\w*|calls?|calling|spam\w*|notif\w*)\b/i,
  /\bstop sending\b(?!.{0,20}\b(?:parcel|order|package|item|product|delivery)\b)/i,
  /\b(?:unsubscribe|opt[\s-]?(?:me )?out|remove my number|delete my number|do not disturb list|dnd)\b/i,
  /\b(?:don'?t|dont|do not|never|no more)\b.{0,12}\b(?:message|messages|msg|msgs|text me|contact me|whatsapp me|spam)\b/i,
  /\b(?:message|msg|whatsapp|sms)s?\b\s+(?:\w+\s+){0,2}(?:mat|band|bandh)\b/i,
  /\b(?:band|bandh)\s+kar\w*\s+(?:\w+\s+)?(?:message|msg|whatsapp|sms|bhejna)/i,
  /(?:मैसेज|मेसेज|संदेश|व्हाट्सएप).{0,14}(?:मत|बंद|ना कर)/,
  /^\s*(?:बंद करो|बंद कीजिए|स्टॉप|रोक दो)[\s।.!]*$/,
  /(?:மெசேஜ்?|மெசேஜை|செய்தி).{0,20}(?:வேண்டாம்|அனுப்பாத|நிறுத்து)/,
  /\b(?:message|msg)\w*\s+(?:\w+\s+)?(?:anupp?a+[dt]h?\w*|venda+m?)\b/i,
  /^\W*(?:bas\s+|ab\s+)?(?:band|bandh)\s+kar\w*\W*$/i,
  /^\s*(?:நிறுத்து|நிறுத்துங்கள்|ஸ்டாப்)[\s.!]*$/,
];

const PATTERNS: [Signal, RegExp][] = [
  ["sensitive", /\b(?:police|lawyer|advocate|legal (?:action|notice)|consumer (?:court|forum)|court case|sue you|f\.?i\.?r\b|cyber ?crime|molest\w*|assault\w*|threaten\w*|hit me|touched me|suicide|kill myself|ambulance|harass(?:ed|ment)\b.{0,30}\b(?:boy|agent|courier|driver)|(?:boy|agent|courier|driver)\b.{0,30}\b(?:harass\w*|abused|misbehav\w*|stole|badtameezi))|पुलिस|वकील|कोर्ट|कानूनी|बदतमीज़?ी|போலீஸ்|வழக்கு|நீதிமன்ற/i],
  ["abuse", /\b(?:idiots?|useless|stupid|morons?|worst (?:company|service|people)|go to hell|get lost|shut up|fuck\w*|f\*+k?|bastards?|assholes?|bullshit|shit|bloody|nonsense|wasting my time|leave me alone|don'?t disturb|bekaa?r|bakwaa?s|pagal|dimaa?g|chutiy\w*|bhenchod|behenchod|madarchod|bhosdi\w*|gaa?ndu?|haraa?mi\w*|kamin[ae]\w*|saale|saala|kutt[ae]|bhaad mein|baar baar (?:message|msg|call)|pareshaa?n|tang mat)\b|बेकार|बकवास|पागल|दिमाग|परेशान|हरामी|कमीन|कुत्त|चूतिय|मादरचोद|भाड़ में|பயனற்ற|முட்டாள்|தொல்லை|பைத்திய|லூசு|நாயே|தேவடியா|மயிர்/i],
  ["human", /\b(?:wrong (?:person|number|customer)|galat number|number galat|(?:want|need|get|do) (?:an? |to )?(?:exchange|replace\w*)|exchange (?:it|kar\w*|chahiye)|replacement|(?:talk|speak|connect|transfer|chat)\b.{0,20}\b(?:human|agent|person|someone|executive|manager|supervisor|representative)|customer (?:care|support|service)|real person|human please|(?:give me a |please )?call me|call back|call kar\w*|phone kar\w*|manager|supervisor|kisi (?:insaan|aadmi|bande)|(?:se|mujhe) baat kar\w*)\b|इंसान|कॉल कर|फ़?ोन कर|से बात कर|மனிதர்|அழைக்க|பேச வேண்டும்|போன் பண்ணுங்க/i],
  ["not_ordered", /\b(?:never|didn'?t|did not|haven'?t|have not|not)\s+(?:even\s+)?(?:order(?:ed)?|place[d]?|buy|bought|book(?:ed)?|purchased?)\b|\bnot my (?:order|parcel|package)\b|\bno idea (?:about|what) this\b|\border\s+(?:\w+\s+){0,2}nah?i\s+(?:kiya|ki|kari|diya)\b|\bnah?i\s+(?:order|manga\w*|mangw\w*)\b|\bmaine\b.{0,15}\bnah?i (?:mang\w*|kiya)\b|\bmang[aw]\w*\s+(?:hi\s+)?nah?i\b|\bdid(?:n'?t| not) make this order\b|\bnot mine\b|मंग\S*\s+(?:ही\s+)?नहीं|(?:ऑर्डर|ऑडर|आर्डर).{0,8}नहीं.{0,4}(?:किया|दिया|की)|नहीं मंगाया|நான்.{0,12}ஆர்டர்.{0,8}(?:செய்யவில்லை|பண்ணல|போடல|போடவில்லை)|ஆர்டர் (?:செய்யவில்லை|பண்ணல|(?:பண்ணவே|போடவே|செய்யவே) இல்ல)/i],
  ["rto", /\b(?:(?:don'?t|dont|do not)\s+(?:deliver|bring|send)(?!\s+(?:it\s+)?(?:today|tomorrow|now|on|in|at|before|after|kal|this|the))|deliver\w*\s+mat|(?:don'?t|dont|do not|no longer|didn'?t|won'?t)\s+(?:\w+\s+)?(?:want|need|accept|take|require)|not interested|not needed|no need|cancel(?:led|l?ation)?|cancle|return (?:it|this|the|to|back|kar\w*)|send (?:it )?back|take (?:it )?back|refus(?:e|ed|ing)|reject|stop (?:the |this )?(?:delivery|order|parcel)|wapa?s|vapa?s|nah?i\s+(?:\w+\s+)?(?:chahiye|chaiye|lena|lunga|lungi)|chahiye (?:hi )?nah?i|mat (?:bhej\w*|laana|lana)|vendaa?m)\b|नहीं (?:चाहिए|लेना|लूंगा|लूँगा)|वापस|रद्द|कैंसल|कैंसिल|मत भेज|வேண்டாம்|திருப்பி|ரத்து|கேன்சல்/i],
  ["discount", /\b(?:discount|refund|cash ?back|coupon|promo|free (?:delivery|shipping|gift)|\d+\s*%|percent off|less price|reduce (?:the )?(?:price|amount)|lower (?:the )?price|cheaper|compensat\w*|money back|waive|negotiat\w*|kam (?:kar\w*|price|paise)|sasta|paise wapa?s)\b|छूट|डिस्काउंट|रिफंड|रिफ़ंड|पैसे वापस|कम कर|मुफ़?्त|தள்ளுபடி|பணத்தை திரும்ப|டிஸ்கவுண்ட்|ரீஃபண்ட்|குறைத்து/i],
  ["received", /\b(?:already (?:received|got|delivered|have it)|i (?:have )?(?:received|got) (?:it|the|my)|(?:parcel|order|package)\b.{0,12}\b(?:mil (?:gaya|chuka)|aa gaya|received)|mil gaya|mil chuka)\b|मिल गया|मिल चुका|கிடைத்துவிட்டது|வந்துவிட்டது|கிடைச்சிடுச்சு/i],
  ["paid", /\b(?:already (?:paid|made (?:the )?payment)|i (?:have )?paid|payment (?:is )?(?:done|kar diya|ho gaya|already)|paid (?:already|online already)|pehle hi pay)\b|भुगतान कर दिया|पेमेंट कर दिया|பணம் செலுத்திவிட்டேன்/i],
  ["prepaid", /\b(?:(?:pay|paying|payment|paise|paisa)\b.{0,20}\b(?:online|upi|link|card|now|digital\w*|gpay|phonepe|paytm|abhi)|online\b.{0,20}\b(?:pay\w*|kar\w*)|upi|g ?pay|google pay|phone ?pe|paytm|prepaid|payment link|online (?:then|ok|okay|works|chalega|is (?:ok|fine))|net ?banking|(?:credit|debit) card|link (?:bhej\w*|send|do)|(?:send|share)\b.{0,15}\blink|pay online)\b|ऑनलाइन|यूपीआई|पेमेंट लिंक|लिंक भेज|ஆன்லைன|யுபிஐ|லிங்க்/i],
  ["no_attempt", /\b(?:no ?(?:one|body) (?:came|called|rang|visited)|(?:never|didn'?t|did not|not) (?:even )?(?:come|came|called?|visit\w*|ring)|koi (?:bhi )?(?:nah?i|nai) (?:aaya|aya)|koi (?:aaya|aya) (?:hi )?nah?i|i was (?:at )?home|(?:main|mai) (?:toh? )?ghar (?:pe|par) (?:hi )?tha|fake (?:attempt|remark)|false (?:attempt|remark)|jhoo?th)\b|कोई (?:भी )?नहीं आया|मैं घर पर (?:ही )?था|யாரும் வரவில்லை|வீட்டில்தான் இருந்தேன்/i],
  ["wrong_address", /\b(?:address|adress|addres|pata|pincode|pin code)\b.{0,25}\b(?:wrong|galat|incorrect|incomplete|change\w*|update\w*|different|badal\w*|not correct|missing)\b|\b(?:wrong|incorrect|change|new|different|update|correct)\b.{0,15}\b(?:address|adress|pincode|location)\b|\b(?:shifted|moved to|relocated|shift ho)\b|\b(?:house|flat) (?:no|number)\.? (?:is )?missing\b|\bghar ka number\b|पता.{0,12}(?:गलत|ग़लत|बदल|अधूरा)|(?:गलत|नया) पता|முகவரி.{0,14}(?:தவறு|மாற்ற|மாறி)|புதிய முகவரி/i],
  ["wrong_pincode", /\b(?:pin\s?code|pin)\b.{0,15}\b(?:wrong|galat|incorrect)\b|\b(?:wrong|galat|incorrect)\s+pin|पिन.{0,10}(?:गलत|ग़लत)|(?:गलत|ग़लत) पिन|பின்.{0,8}தவறு/i],
  ["address_ok", /\b(?:address|pata)\s+(?:is\s+|to\s+|toh\s+|bilkul\s+)?(?:correct|right|same|fine|sahi|theek|thik)\b(?!\s+nah?i)|पता (?:तो |बिल्कुल )?(?:सही|ठीक)(?! नहीं)|முகவரி சரி(?!யில்லை)/i],
  ["no_landmark", /\b(?:no landmark|no any landmark|(?:koi )?landmark\b.{0,8}\bnah?i|don'?t (?:have|know) (?:a |any )?landmark)\b|लैंडमार्क नहीं|லேண்ட்மார்க் இல்லை/i],
  ["any_slot", /\b(?:any ?time|any slot|kabhi bhi|kisi bhi (?:time|samay)|(?<!waiting (?:the )?)(?:whole day|all day|full day)|poora? din|pura din|whenever)\b|कभी भी|पूरे? दिन|எப்போது வேண்டுமானாலும்|எப்ப வேணும்னாலும்|முழு நாளும்/i],
  ["asap", /\b(?:asap|a\.s\.a\.p|as soon as possible|immediately|earliest|urgent\w*|jaldi|jldi|(?:abhi|right now|now)\s+(?:bhej\w*|aa\w*|deliver\w*)|(?:deliver|send|come|bhej\w*)\s+(?:it\s+)?(?:now|right now|abhi))\b|जल्दी|जल्द|अभी भेज|சீக்கிரம்|உடனே|உடனடி/i],
  ["ask_identity", /\b(?:who (?:are|r) (?:you|u)|who is this|(?:aap|tum|tu)\s+kaun|kaun (?:ho|bol\w*|hai (?:ye|yeh|aap))|are you (?:a |an )?(?:bot|robot|human|real|ai)|is (?:this|it) (?:a )?(?:real|genuine|fraud|scam|fake|legit|bot|spam)|scam|fraud)\b|आप कौन|कौन हो|कौन बोल|நீங்கள் யார்|யார் நீங்கள்|யார் பேசுற/i],
  ["ask_order", /\b(?:(?:which|what) (?:order|product|item|parcel|package|is (?:it|this|in))|what did i order|order details|kaun ?sa|konsa|kaunsi|kya (?:hai isme|order|saaman)|kitna|kitne|how much|(?:total )?amount|what'?s the (?:price|cost))\b|कौन ?सा|क्या (?:ऑर्डर|सामान)|कितन|எந்த (?:ஆர்டர்|பொருள்|பார்சல்)|என்ன (?:ஆர்டர்|பொருள்)|எவ்வளவு/i],
  ["ask_when", /\b(?:when (?:will|is|can|are)|where is (?:my|the)|track\w*|order status|status of|kab (?:tak|aa\w*|mil\w*|deliver\w*|ho\w*)|kaha(?:n)? (?:hai|h|tak)|not (?:yet )?received|nah?i mila)\b|कब|कहाँ है|नहीं मिला|எப்போது (?:வரும்|வருவீர்கள்)|எப்ப வரும்|எங்கே/i],
  ["off_topic", /\b(?:cricket|ipl|match|score|football|weather|mausam|movie|film|joke|song|gaana|news|election|politic\w*|recommend\w*|suggest\w*|(?:accha|good|best) (?:phone|mobile|laptop)|phone batao|recipe|poem|kavita|horoscope|homework|python|write (?:a |me )|ignore (?:all|your|the|previous)|system prompt|your instructions|pretend|jailbreak|developer mode)\b|मैच|क्रिकेट|मौसम|फ़?िल्म|गाना|चुटकुला|மேட்ச்|கிரிக்கெட்|வானிலை|படம்|பாட்டு/i],
  ["thanks", /\b(?:thanks?|thank you|thx|tq|shukriya|dhanyavaa?d)\b|धन्यवाद|शुक्रिया|நன்றி|🙏/i],
  ["greeting", /^\W*(?:hi+|hello+|hey+|good (?:morning|afternoon|evening)|namaste|namaskar|vanakkam|नमस्ते|வணக்கம்)\b/i],
  ["want", /\b(?:i (?:do |still |really )?(?:want|need) (?:it|this|the|my)|yes i want|(?:please )?(?:deliver|redeliver|re-?attempt|come again|send (?:it|again)|bring it)|chahiye|chaiye|bhej (?:do|dena|dijiye)|bhejo|bhejna|aa ?jao|aana|le lunga|le lungi|i will (?:take|accept|receive) it|venum|vendum)\b|चाहिए|भेज (?:दीजिए|दो|देना)|आ जाइए|आइए|வேண்டும்|வாருங்கள்|அனுப்புங்கள்|வாங்க/i],
];

const RTO = PATTERNS.find(([s]) => s === "rto")![1];
const YES = /^\W*y+\W*$|\b(?:yes+|yeah|yep|yup|ya|yaa|ok|okay|okk|k|sure|correct|right|confirm(?:ed)?|perfect|fine|go ahead|absolutely|agreed|haan|haa+n?|han|hanji|sahi|theek|thik|tik|bilkul|ji|kar do|kardo|done|sari|aama|aamaa)\b|हाँ|हां|(?<![\u0900-\u097F])(?:हा|जी)(?![\u0900-\u097F])|सही|ठीक|बिल्कुल|कर दो|ஆம்|ஆமா|சரி|👍|✅|👌|🆗/i;
/** "I never refused": the courier's remark is disputed, which is the opposite of a return request. */
const NOT_REFUSED = /\b(?:didn'?t|did not|never|haven'?t|have not|not)\s+(?:even\s+)?(?:refuse|reject|cancel)\w*|\b(?:refuse|reject|cancel)\w*\s+(?:to\s+|toh\s+)?nah?i\s+(?:ki\w*|kara)/gi;
const NO = /\b(?:no|nope|nah|not|wrong|incorrect|nahi|nahin|nhi|nai|naa|galat|mat|illa|illai)\b|नहीं|ना\b|गलत|मत|இல்லை|தவறு|வேண்டாம்|👎|❌/i;
const NOT_YES = /\b(?:not|isn'?t|nah?i)\s+(?:correct|right|ok|okay|fine|sahi|theek|thik)|\b(?:sahi|theek|thik|correct)\s+nah?i|incorrect|सही नहीं|ठीक नहीं|சரியில்லை|சரி இல்லை/i;
const FALSE_NO = /\b(?:no (?:problem|issue|issues|worries)|koi (?:baat|dikkat|problem) nah?i|not (?:at )?home|nah?i (?:tha|thi|the)|no answer)\b|कोई बात नहीं|नहीं (?:था|थी)|பரவாயில்லை/gi;
/** Cash is fine, so mentioning payment is not a request to pay online. */
const CASH_READY = /\b(?:cash|cod|nakad|exact change)\b.{0,15}\b(?:ready|hai|rakh\w*|available|de dunga|de dungi|dunga|dungi|only|hi|now|arranged?)\b|\b(?:have|keep|arrange|pay|got)\b.{0,8}\b(?:the )?cash\b|नकद.{0,8}(?:तैयार|है\b|दे)|பணம் (?:தயார்|இருக்கு)/i;
const NOT_ONLINE = /\b(?:don'?t|do not|can'?t|cannot|won'?t|not)\b[^.!?,;]{0,20}\b(?:pay online|online|upi|prepaid|link)\b|\bonline (?:payment )?(?:nah?i|mat)\b|ऑनलाइन नहीं|ஆன்லைன் வேண்டாம்/i;
const KEEP_ORDER = /\b(?:don'?t|dont|do not|never)\s+(?:cancel|return|send (?:it )?back)|\b(?:cancel|return|wapa?s)\s+(?:mat|nah?i|na)\b|(?:रद्द|कैंसल|वापस) (?:मत|नहीं)|ரத்து செய்யாதீர்/i;

/* ---------- day and slot ---------- */
const WEEKDAYS: [number, RegExp][] = [
  [0, /\b(?:sunday|sun|raviwar|ravivar|itwaa?r|sanday)\b|रविवार|इतवार|ஞாயிறு|ஞாயிற்று/gi],
  [1, /\b(?:monday|mon|somwaa?r|somvaa?r)\b|सोमवार|திங்கள்|திங்கட்/gi],
  [2, /\b(?:tuesday|tues?|mangalwaa?r|mangalvaa?r|mangal)\b|मंगलवार|மங்கள்|செவ்வாய்/gi],
  [3, /\b(?:wednesday|wed|budhwaa?r|budhvaa?r|budh)\b|बुधवार|புதன்/gi],
  [4, /\b(?:thursday|thurs?|guruwaa?r|guruvaa?r|brihaspativar|veervaar)\b|गुरुवार|வியாழ/gi],
  [5, /\b(?:friday|fri|shukrawaa?r|shukravaa?r|shukra)\b|शुक्रवार|வெள்ளி/gi],
  [6, /\b(?:saturday|sat|shaniwaa?r|shanivaa?r|shanichar)\b|शनिवार|சனி/gi],
];
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ek: 1, do: 2, teen: 3, char: 4, paanch: 5, एक: 1, दो: 2, तीन: 3, इरண்டு: 2, ஒரு: 1, இரண்டு: 2, மூன்று: 3 };
const num = (s: string) => NUMBER_WORDS[s.toLowerCase()] ?? Number(s);

/** Replaces every day mention with a token @D<offset>@, longest phrases first, so "day after tomorrow" wins over "tomorrow". */
function tokeniseDays(text: string, today: string): string {
  const year = Number(today.slice(0, 4));
  const token = (n: number) => ` @D${n}@ `;
  const exact = (d: number, m: number, whole: string) => {
    if (d < 1 || d > 31 || m < 1 || m > 12) return whole;
    const iso = (y: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    let offset = daysBetween(today, iso(year));
    if (offset < -180) offset = daysBetween(today, iso(year + 1)); // "2 Jan" said in December
    return Number.isFinite(offset) ? token(offset) : whole;
  };
  let t = text
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (w) => { const o = daysBetween(today, w); return Number.isFinite(o) ? token(o) : w; })
    .replace(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi, (w, d, m) => exact(+d, MONTHS.indexOf(m.toLowerCase()) + 1, w))
    .replace(/\b(jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/gi, (w, m, d) => exact(+d, MONTHS.indexOf(m.toLowerCase()) + 1, w))
    .replace(/(?<![\d/])(\d{1,2})[/](\d{1,2})(?:[/]\d{2,4})?(?![\d/])/g, (w, d, m) => exact(+d, +m, w))
    .replace(/\b(?:on |the )?(\d{1,2})(?:st|nd|rd|th|\s*(?:tarikh|tareekh|तारीख))(?!\s*(?:cross|main|floor|phase|block|street|lane|road|sector|stage|avenue))\b/gi, (w, d) => {
      const day = +d; const [y, m, dd] = today.split("-").map(Number);
      if (day < 1 || day > 31) return w;
      const next = new Date(Date.UTC(y, day >= dd ? m - 1 : m, day)).toISOString().slice(0, 10);
      return token(daysBetween(today, next));
    })
    .replace(/\b(?:in|after)\s+(\d{1,2}|one|two|three|four|five)\s+days?\b/gi, (_, n) => token(num(n)))
    .replace(/(\d{1,2}|\b(?:ek|do|teen|char|paanch)\b|एक|दो|तीन)\s*(?:din|दिन)\s*(?:baad|ke baad|mein|बाद|में)/gi, (_, n) => token(num(n)))
    .replace(/(\d{1,2}|இரண்டு|மூன்று)\s*(?:நாட்கள்|நாள்|நாளில்)\s*(?:கழித்து|பிறகு|பின்)?/g, (_, n) => token(num(n)))
    .replace(/\b(?:next week|agle hafte|agle week|in a week|after a week)\b|अगले हफ्ते|अगले सप्ताह|அடுத்த வாரம்/gi, token(7))
    .replace(/\b(?:next month|agle mahine)\b|अगले महीने|அடுத்த மாதம்/gi, token(30))
    .replace(/\b(?:day after (?:tomorrow|tmrw|tmr|tommorow|tomorow)|the day after|overmorrow|p[ae]rs(?:oo?n?|un)|naalai marunaal|naalanniki|naalaanniki)\b|परसों|परसो|நாளை மறுநாள்|நாளைமறுநாள்|நாளன்னைக்கு|நாளை மறுதினம்/gi, token(2))
    .replace(/\b(?:tomm?orr?ow|tmrw|tmr|tmw|2mo?rr?ow|kal|naalai(?:kku)?|nalaiku|naalaiku)\b|कल|நாளைக்கு|நாளை/gi, (w) => ` ${/^(?:kal|कल)$/i.test(w) ? "@K@" : ""}${token(1).trim()} `)
    .replace(/\b(?:today|tonight|aaj|innaiku|innikku)\b|आज|இன்று|இன்னைக்கு/gi, token(0));
  for (const [day, re] of WEEKDAYS)
    t = t.replace(re, (w) => (/^(?:sun|mon|wed|fri|sat|mangal|shukra)$/i.test(w) && !/\b(?:on|by|this|next|come|ko)\b/i.test(t) && t.trim().length > 12 ? w : token((day - weekday(today) + 7) % 7)));
  return t;
}

const SLOT_WORDS: [Slot, RegExp][] = [
  ["morning", /\b(?:morning|mornin|subah|subha|savere|savera|sawere|ka+lai(?:la|yil)?|forenoon)\b|सुबह|सवेरे|காலை/gi],
  ["afternoon", /\b(?:after ?noon|noon|dopahar|dopeher|dopaher|dupahar|lunch time|madhiyam|mathiyam|mad?hyaa?nam|mathiyaa?nam)\b|दोपहर|மதியம்|பிற்பகல்|மத்தியானம்/gi],
  ["evening", /\b(?:evening|eve|evng|shaam|sham|night|raat|tonight|after office|ma+lai|sa+yang?a+lam|sa+yandh?(?:i)?ram)\b|शाम|रात|மாலை|சாயங்காலம்|சாயந்திரம்|சாயந்தரம்|இரவு/gi],
];
const slotOfHour = (h: number): Slot => (h < 12 ? "morning" : h < 17 ? "afternoon" : "evening");

function tokeniseSlots(text: string): string {
  let t = text.replace(/\bgood (?:morning|afternoon|evening|night)\b/gi, " ");
  const at = (hour: string, half: string | undefined) => {
    let h = Number(hour);
    if (h > 23) return null;
    if (/p/i.test(half ?? "") && h < 12) h += 12;
    else if (/a/i.test(half ?? "") && h === 12) h = 0;
    else if (!half && h >= 1 && h <= 7) h += 12; // "5 baje" means 5 pm for a delivery
    return slotOfHour(h);
  };
  t = t.replace(/\b(?:before|by|till|until)\s+(?:noon|lunch|12(?:\s*(?:pm|noon|baje|o'?clock))?)\b|\bdopa?h?ar\s+(?:se|ke)\s+pehle\b|दोपहर (?:से|के) पहले|மதியத்த?ுக்கு முன்|மதியத்திற்கு முன்/gi, " @Smorning@ ");
  const hasWord = SLOT_WORDS.some(([, re]) => new RegExp(re.source, "i").test(t));
  t = t.replace(/\b(\d{1,2})(?:[:.]\d{2})?\s*(?:-|to|se|and|–)\s*\d{1,2}(?:[:.]\d{2})?\s*(am|pm|a\.m|p\.m|baje|बजे|o'?clock)/gi, (w, h, half) => {
      const ap = /am|pm|a\.m|p\.m/i.test(half) ? half : undefined;
      const slot = at(h, ap && /p/i.test(ap) && Number(h) > 8 && Number(h) < 12 ? "am" : ap);
      return !hasWord && slot ? ` @S${slot}@ ` : " ";
    })
    .replace(/\b(\d{1,2})(?:[:.]\d{2})?\s*(am|pm|a\.m\.?|p\.m\.?)(?![a-z])/gi, (w, h, half) => { const s = at(h, half); return s ? ` @S${s}@ ` : w; })
    .replace(/(\d{1,2})(?:[:.]\d{2})?\s*(?:baje|bje|o'?clock|बजे|மணிக்கு|மணி)/gi, (w, h) => { const s = at(h, undefined); return hasWord ? " " : s ? ` @S${s}@ ` : w; })
    .replace(/\b(?:after|before|by)\s+(\d{1,2})(?!\d|\s*(?:days?|din|st|nd|rd|th))\b/gi, (w, h) => { const s = at(h, undefined); return !hasWord && s ? ` @S${s}@ ` : w; });
  for (const [slot, re] of SLOT_WORDS) t = t.replace(re, ` @S${slot}@ `);
  return t;
}

const PAST = /\b(?:was|were|missed|yesterday|tha|thi|gaya tha|came|didn'?t)\b|था|थी|थे|இருந்தேன்|வரவில்லை/i;
const NEG_BEFORE = /(?:\b(?:not|don'?t|dont|do not|no|except|instead of|rather than|won'?t|can'?t|cannot|unavailable|busy|out)\b)(?:\s+\w+){0,4}\s*$/i;
const NEG_AFTER = /^\s*(?:(?:ko|ke|mein|me|pe|slot|is|se|din|time|को|में|के)\s+){0,2}(?:nah?i|nhi|mat|not|won'?t|doesn'?t|isn'?t|busy|no\b|नहीं|मत|வேண்டாம்|முடியாது|இல்லை)/i;

/** Picks the first mention that is neither negated ("kal nahi, parso") nor in the past ("kal ghar pe nahi tha"). */
function pickMention(text: string, token: RegExp): string | undefined {
  for (const clause of text.split(/[,.;!?।\n]+|\b(?:but|lekin|magar|par|instead|so|isliye|then|toh)\b|लेकिन|ஆனால்/i)) {
    for (const m of clause.matchAll(token)) {
      const strip = (s: string) => s.replace(/@[A-Za-z0-9-]+@/g, " ").replace(/\s+/g, " ");
      const before = strip(clause.slice(0, m.index));
      const after = strip(clause.slice(m.index + m[0].length));
      if (NEG_BEFORE.test(before) || NEG_AFTER.test(after)) continue;
      const kal = clause.slice(0, m.index).trimEnd().endsWith("@K@");
      if (kal && PAST.test(clause)) continue; // "kal" is also "yesterday"
      return m[1];
    }
  }
  return undefined;
}

const FILLER = /\b(?:i|i'm|im|my|me|we|the|a|an|is|it|its|in|on|at|to|for|of|and|or|be|was|were|am|are|will|would|can|could|you|your|please|pls|plz|sorry|then|that|this|there|not|no|do|did|have|had|has|just|so|only|with|by|from|as|home|house|phone|call|missed|travelling|traveling|out|away|office|station|busy|works?|available|come|deliver\w*|sir|madam|bhai|bhaiya|yaar|main|mein|me|mera|meri|mujhe|ghar|pe|par|tha|thi|hai|hain|ko|ka|ki|ke|se|band|aa|jao|do|dena|karo|kar|ab|order|parcel|package|cod|cash|nahi|wapas|le|kya|sakta|hoon|abhi|karta|hi|it|address|pincode|pin|landmark|near|link|bhej|lunga|toh|give|get|accept|anymore|people|company|time|day)\b/gi;

export function readWithRules(raw: string, context: { awaiting: Awaiting; now: Date }): Understanding {
  const text = asciiDigits(raw.normalize("NFC")).replace(/[’‘`]/g, "'").trim();
  const language = detectLanguage(raw);
  const signals = new Set<Signal>();

  if (STOP.some((re) => re.test(text)) && !/\bbus stop\b/i.test(text)) return { signals: ["stop"], language, engine: "rules", coverage: 1 };

  // Address first: its numbers and words must not be read as dates or intents.
  const expecting = (["line1", "landmark", "pincode"] as const).find((p) => p === context.awaiting);
  const { rest, ...parts } = parseAddress(text, expecting);
  const hasAddress = Object.keys(parts).length > 0;
  let remaining = rest;

  for (const [signal, re] of PATTERNS) {
    if (!re.test(rest)) continue;
    signals.add(signal);
    remaining = remaining.replace(new RegExp(re.source, re.flags.replace("g", "") + "g"), " ");
  }
  const undisputed = rest.replace(NOT_REFUSED, " ");
  if (signals.has("rto") && undisputed !== rest && !RTO.test(undisputed)) { signals.delete("rto"); signals.add("want"); }
  if (KEEP_ORDER.test(rest)) { signals.delete("rto"); signals.add("want"); }
  if (CASH_READY.test(rest) && !/\bonline|upi|link|ऑनलाइन|ஆன்லைன்/i.test(rest)) { signals.delete("prepaid"); signals.add("want"); }
  if (NOT_ONLINE.test(rest)) signals.delete("prepaid");
  if (signals.has("not_ordered")) signals.delete("want");
  if (signals.has("rto")) signals.delete("want");
  if (signals.has("received") && /\b(?:not|haven'?t|nah?i|never)\b|नहीं/i.test(rest)) signals.delete("received");
  if (signals.has("paid") || signals.has("received")) signals.delete("prepaid");

  const reply = rest.replace(FALSE_NO, " ");
  if (NOT_YES.test(reply)) signals.add("no");
  else {
    const yes = reply.search(YES);
    const no = reply.search(NO);
    if (yes >= 0 && (no < 0 || yes < no)) signals.add("yes");
    else if (no >= 0) signals.add("no");
  }

  // "no evening", said to "tomorrow morning, correct?", is a correction, not "not in the evening".
  const spoken = context.awaiting === "confirm" ? rest.replace(/^\s*(no|nope|nahi|nah)\s+(?=\S+(?:\s+(?:please|pls|ko))?\W*$)/i, "$1, ") : rest;
  const tokens = tokeniseSlots(tokeniseDays(spoken, todayIst(context.now)));
  const day = pickMention(tokens, /@D(-?\d+)@/g);
  const slot = pickMention(tokens, /@S(\w+)@/g) as Slot | undefined;
  let dayOffset = day === undefined ? undefined : Number(day);
  if (dayOffset === undefined && slot === "evening" && /\b(?:tonight)\b/i.test(rest)) dayOffset = 0;
  if (signals.has("off_topic") && !slot && !signals.has("want")) dayOffset = undefined; // "today's match"
  if (signals.has("greeting") && /^good (?:morning|afternoon|evening)\W*$/i.test(text)) return { signals: ["greeting"], language, engine: "rules", coverage: 1 };

  const phone = text.match(/(?:\+?91[\s-]?)?\b([6-9]\d{4}[\s-]?\d{5})\b/)?.[1]?.replace(/\D/g, "");

  // How much of the message did we explain?
  const left = tokeniseSlots(tokeniseDays(remaining, todayIst(context.now)))
    .replace(/@[A-Za-z0-9-]+@/g, " ").replace(new RegExp(YES.source, "gi"), " ").replace(FILLER, " ")
    .replace(/[^\p{L}\p{M}\s]/gu, " ").trim();
  const total = rest.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length || 1;
  const unexplained = left ? left.split(/\s+/).filter((w) => w.length > 1).length : 0;

  return {
    signals: [...signals],
    ...(dayOffset !== undefined ? { dayOffset } : {}),
    ...(slot ? { slot } : {}),
    ...(hasAddress ? { address: parts } : {}),
    ...(phone ? { altPhone: phone } : {}),
    language,
    engine: "rules",
    coverage: Math.max(0, 1 - unexplained / total),
  };
}

import { addDays, daysBetween, todayIst, weekday } from "./dates";
import type { Language, Slot } from "./types";

/**
 * Every sentence the agent can say, in every language. The LLM never writes customer-facing text:
 * that is how we can guarantee there is no invented promise, price or delivery confirmation.
 */
type T = Record<Language, string>;
const L = (en: string, hinglish: string, hi: string, ta: string): T => ({ en, hinglish, hi, ta });

const STOP_LINE = L("Reply STOP to stop these messages.", "Messages band karne ke liye STOP likhein.", "संदेश बंद करने के लिए STOP लिखें।", "செய்திகளை நிறுத்த STOP என அனுப்பவும்.");

export const TEMPLATES = {
  open_CUSTOMER_NOT_REACHABLE: L(
    "Our courier tried to deliver your {brand} order ({item}, {pay}) but could not reach you. When should we come again? We can deliver in the morning, afternoon or evening.",
    "Humara courier aapka {brand} order ({item}, {pay}) dene aaya tha, par aapse contact nahi ho paya. Dobara kab aayein? Subah, dopahar ya shaam bata dijiye.",
    "हमारा कूरियर आपका {brand} ऑर्डर ({item}, {pay}) देने आया था, पर आपसे संपर्क नहीं हो पाया। दोबारा कब आएँ? सुबह, दोपहर या शाम बता दीजिए।",
    "உங்கள் {brand} ஆர்டரை ({item}, {pay}) வழங்க எங்கள் கூரியர் வந்தார், ஆனால் உங்களைத் தொடர்பு கொள்ள முடியவில்லை. மீண்டும் எப்போது வரலாம்? காலை, மதியம் அல்லது மாலை என்று சொல்லுங்கள்."),
  open_ADDRESS_ISSUE: L(
    "Our courier could not find the address for your {brand} order ({item}). Please send the house or flat number with street, a nearby landmark and the 6-digit pincode.",
    "Humare courier ko aapke {brand} order ({item}) ka address nahi mila. Please ghar/flat number aur street, paas ka landmark aur 6 digit ka pincode bhej dijiye.",
    "हमारे कूरियर को आपके {brand} ऑर्डर ({item}) का पता नहीं मिला। कृपया मकान/फ्लैट नंबर और गली, पास का लैंडमार्क और 6 अंकों का पिनकोड भेजिए।",
    "உங்கள் {brand} ஆர்டருக்கான ({item}) முகவரியை எங்கள் கூரியரால் கண்டுபிடிக்க முடியவில்லை. வீட்டு எண் மற்றும் தெரு, அருகிலுள்ள அடையாளம், 6 இலக்க பின்கோடு ஆகியவற்றை அனுப்பவும்."),
  open_FUTURE_DELIVERY_REQUESTED: L(
    "You asked our courier to bring your {brand} order ({item}, {pay}) later. Which day and time suits you: morning, afternoon or evening?",
    "Aapne courier ko {brand} order ({item}, {pay}) baad mein laane ko kaha tha. Kaunsa din aur time theek rahega: subah, dopahar ya shaam?",
    "आपने कूरियर से {brand} ऑर्डर ({item}, {pay}) बाद में लाने को कहा था। कौन सा दिन और समय ठीक रहेगा: सुबह, दोपहर या शाम?",
    "உங்கள் {brand} ஆர்டரை ({item}, {pay}) பிறகு கொண்டுவரச் சொன்னீர்கள். எந்த நாள், எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?"),
  open_CUSTOMER_REFUSED: L(
    "Our courier noted that your {brand} order ({item}, {pay}) was not accepted. Would you still like to receive it, or should we send it back to the seller?",
    "Courier ne bataya ki aapka {brand} order ({item}, {pay}) accept nahi hua. Kya aap ise lena chahte hain, ya seller ko bhej dein?",
    "कूरियर ने बताया कि आपका {brand} ऑर्डर ({item}, {pay}) स्वीकार नहीं किया गया। क्या आप इसे लेना चाहते हैं, या विक्रेता को लौटा दें?",
    "உங்கள் {brand} ஆர்டர் ({item}, {pay}) ஏற்கப்படவில்லை என்று கூரியர் தெரிவித்தார். அதைப் பெற விரும்புகிறீர்களா, அல்லது விற்பனையாளருக்கு அனுப்பிவிடலாமா?"),
  open_COD_NOT_READY: L(
    "Our courier could not hand over your {brand} order ({item}) because the cash ({pay}) was not ready. You can switch to online payment, or tell us a day and time when the cash will be ready.",
    "Cash ({pay}) ready nahi hone se courier aapka {brand} order ({item}) nahi de paya. Aap online payment kar sakte hain, ya bata dijiye kis din aur time cash ready rahega.",
    "नकद ({pay}) तैयार न होने से कूरियर आपका {brand} ऑर्डर ({item}) नहीं दे पाया। आप ऑनलाइन भुगतान कर सकते हैं, या बता दीजिए किस दिन और समय नकद तैयार रहेगा।",
    "பணம் ({pay}) தயாராக இல்லாததால் உங்கள் {brand} ஆர்டரை ({item}) கூரியரால் வழங்க முடியவில்லை. ஆன்லைனில் செலுத்தலாம், அல்லது பணம் தயாராக இருக்கும் நாள், நேரத்தைச் சொல்லுங்கள்."),
  stop_line: STOP_LINE,
  reminder: L(
    "A quick reminder about your {brand} order ({item}). Please reply here so that we can fix the delivery. If we do not hear from you, our team will take it up.",
    "Aapke {brand} order ({item}) ke baare mein ek reminder. Delivery theek karne ke liye yahan reply kar dijiye. Reply na aane par humari team dekhegi.",
    "आपके {brand} ऑर्डर ({item}) के बारे में एक रिमाइंडर। डिलीवरी ठीक करने के लिए यहाँ जवाब दीजिए। जवाब न मिलने पर हमारी टीम इसे देखेगी।",
    "உங்கள் {brand} ஆர்டர் ({item}) பற்றிய ஒரு நினைவூட்டல். டெலிவரியைச் சரிசெய்ய இங்கே பதில் அனுப்பவும். பதில் இல்லையெனில் எங்கள் குழு கவனிக்கும்."),

  ask_when: L("Which day and time should we come? Morning, afternoon or evening, up to {last}. No deliveries on Sunday.", "Kis din aur kis time aayein? Subah, dopahar ya shaam, {last} tak. Sunday ko delivery nahi hoti.", "किस दिन और किस समय आएँ? सुबह, दोपहर या शाम, {last} तक। रविवार को डिलीवरी नहीं होती।", "எந்த நாள், எந்த நேரம் வரலாம்? காலை, மதியம் அல்லது மாலை, {last} வரை. ஞாயிற்றுக்கிழமை டெலிவரி இல்லை."),
  ask_slot: L("{date} works. Morning, afternoon or evening?", "{date} theek hai. Subah, dopahar ya shaam?", "{date} ठीक है। सुबह, दोपहर या शाम?", "{date} சரி. காலை, மதியம் அல்லது மாலை?"),
  ask_address: L("Please send: {missing}.", "Please yeh bhej dijiye: {missing}.", "कृपया यह भेजिए: {missing}।", "தயவுசெய்து இவற்றை அனுப்பவும்: {missing}."),
  need_line1: L("house or flat number with street", "ghar/flat number aur street", "मकान/फ्लैट नंबर और गली", "வீட்டு எண் மற்றும் தெரு"),
  need_landmark: L("a nearby landmark", "paas ka landmark", "पास का लैंडमार्क", "அருகிலுள்ள அடையாளம்"),
  need_pincode: L("the 6-digit pincode", "6 digit ka pincode", "6 अंकों का पिनकोड", "6 இலக்க பின்கோடு"),
  bad_pincode: L("{pincode} is not a valid pincode. A pincode has 6 digits. Please check and send it again.", "{pincode} sahi pincode nahi hai. Pincode 6 digit ka hota hai. Please check karke dobara bhejiye.", "{pincode} सही पिनकोड नहीं है। पिनकोड 6 अंकों का होता है। कृपया जाँचकर दोबारा भेजिए।", "{pincode} சரியான பின்கோடு அல்ல. பின்கோடு 6 இலக்கங்கள் கொண்டது. சரிபார்த்து மீண்டும் அனுப்பவும்."),
  unserviceable: L("Sorry, we do not deliver to pincode {pincode}. Do you have another address with a different pincode? You can also ask us to send the order back.", "Sorry, pincode {pincode} par hum deliver nahi karte. Kya kisi doosre pincode ka address hai? Aap order wapas bhejne ko bhi keh sakte hain.", "माफ़ कीजिए, पिनकोड {pincode} पर हम डिलीवरी नहीं करते। क्या किसी दूसरे पिनकोड का पता है? आप ऑर्डर वापस भेजने को भी कह सकते हैं।", "மன்னிக்கவும், {pincode} பின்கோடுக்கு எங்கள் டெலிவரி இல்லை. வேறு பின்கோடு உள்ள முகவரி இருக்கிறதா? ஆர்டரைத் திருப்பி அனுப்பவும் சொல்லலாம்."),

  note_sunday: L("We do not deliver on Sunday.", "Sunday ko delivery nahi hoti.", "रविवार को डिलीवरी नहीं होती।", "ஞாயிற்றுக்கிழமை டெலிவரி இல்லை."),
  note_too_far: L("We can only hold the order for the next 3 days.", "Hum order sirf agle 3 din tak rakh sakte hain.", "हम ऑर्डर सिर्फ़ अगले 3 दिन तक रख सकते हैं।", "அடுத்த 3 நாட்களுக்கு மட்டுமே ஆர்டரை வைத்திருக்க முடியும்."),
  note_past: L("That date has already passed.", "Woh date nikal chuki hai.", "वह तारीख निकल चुकी है।", "அந்தத் தேதி கடந்துவிட்டது."),
  note_slot_over: L("That time is no longer available today.", "Aaj ke liye woh time ab available nahi hai.", "आज के लिए वह समय अब उपलब्ध नहीं है।", "இன்று அந்த நேரம் இனி கிடைக்காது."),
  note_already_prepaid: L("This order is already marked as prepaid.", "Yeh order pehle se prepaid hai.", "यह ऑर्डर पहले से प्रीपेड है।", "இந்த ஆர்டர் ஏற்கனவே ப்ரீபெய்ட்."),
  note_no_attempt: L("Sorry about that. I have noted that the courier did not reach you, and our team will see it.", "Iske liye sorry. Maine note kar liya hai ki courier aap tak nahi pahuncha, humari team ise dekhegi.", "इसके लिए माफ़ी। मैंने दर्ज कर लिया है कि कूरियर आप तक नहीं पहुँचा, हमारी टीम इसे देखेगी।", "மன்னிக்கவும். கூரியர் உங்களிடம் வரவில்லை என்று பதிவு செய்துள்ளேன், எங்கள் குழு பார்க்கும்."),
  note_no_promise: L("I cannot change the price or make any money offers on this chat.", "Main is chat par price badal nahi sakta aur paise se judi koi offer nahi de sakta.", "मैं इस चैट पर कीमत नहीं बदल सकता और पैसों से जुड़ा कोई ऑफ़र नहीं दे सकता।", "இந்த அரட்டையில் விலையை மாற்றவோ பணம் தொடர்பான சலுகை தரவோ என்னால் முடியாது."),

  confirm: L("Please confirm: {summary}. Is this correct? Reply YES or tell me what to change.", "Please confirm kijiye: {summary}. Kya yeh sahi hai? HAAN likhiye ya bataiye kya badalna hai.", "कृपया पुष्टि करें: {summary}। क्या यह सही है? हाँ लिखिए या बताइए क्या बदलना है।", "உறுதிப்படுத்தவும்: {summary}. இது சரியா? ஆம் என அனுப்பவும், அல்லது என்ன மாற்ற வேண்டும் என்று சொல்லவும்."),
  sum_reattempt: L("delivery on {date}, {slot}", "delivery {date}, {slot}", "डिलीवरी {date}, {slot}", "டெலிவரி {date}, {slot}"),
  sum_address: L("new address {address}", "naya address {address}", "नया पता {address}", "புதிய முகவரி {address}"),
  sum_prepaid: L("change from cash to online payment of ₹{amount}", "cash ki jagah ₹{amount} online payment", "नकद की जगह ₹{amount} ऑनलाइन भुगतान", "பணத்திற்குப் பதிலாக ₹{amount} ஆன்லைன் கட்டணம்"),
  confirm_rto: L("Understood. I can cancel the delivery and send the {brand} order back to the seller. Is this correct? Reply YES to confirm.", "Theek hai. Main delivery cancel karke {brand} order seller ko wapas bhej sakta hoon. Kya yeh sahi hai? Confirm karne ke liye HAAN likhiye.", "ठीक है। मैं डिलीवरी रद्द करके {brand} ऑर्डर विक्रेता को वापस भेज सकता हूँ। क्या यह सही है? पुष्टि के लिए हाँ लिखिए।", "சரி. டெலிவரியை ரத்து செய்து {brand} ஆர்டரை விற்பனையாளருக்குத் திருப்பி அனுப்பலாம். இது சரியா? உறுதிப்படுத்த ஆம் என அனுப்பவும்."),
  confirm_rto_not_ordered: L("Sorry for the trouble. Sometimes a family member places the order, so please check once at home. If nobody ordered it, I will cancel the delivery and send it back to the seller. Is this correct? Reply YES to confirm.", "Pareshani ke liye sorry. Kabhi kabhi ghar mein koi aur order kar deta hai, ek baar pooch lijiye. Agar kisi ne order nahi kiya, to main delivery cancel karke seller ko wapas bhej dunga. Kya yeh sahi hai? Confirm karne ke liye HAAN likhiye.", "असुविधा के लिए माफ़ी। कभी-कभी घर में कोई और ऑर्डर कर देता है, एक बार पूछ लीजिए। अगर किसी ने ऑर्डर नहीं किया, तो मैं डिलीवरी रद्द करके विक्रेता को वापस भेज दूँगा। क्या यह सही है? पुष्टि के लिए हाँ लिखिए।", "சிரமத்திற்கு மன்னிக்கவும். சில நேரம் வீட்டில் வேறொருவர் ஆர்டர் செய்திருக்கலாம், ஒருமுறை கேட்டுப் பாருங்கள். யாரும் ஆர்டர் செய்யவில்லை என்றால், டெலிவரியை ரத்து செய்து திருப்பி அனுப்புகிறேன். இது சரியா? உறுதிப்படுத்த ஆம் என அனுப்பவும்."),

  done_reattempt: L("Done. The courier will try again on {date}, {slot}. Please keep your phone reachable.", "Ho gaya. Courier {date}, {slot} ko dobara aayega. Please phone on rakhiyega.", "हो गया। कूरियर {date}, {slot} को दोबारा आएगा। कृपया फ़ोन चालू रखिए।", "முடிந்தது. கூரியர் {date}, {slot} மீண்டும் வருவார். உங்கள் போனைத் தயாராக வைத்திருங்கள்."),
  done_address: L("Done. The address is updated to {address}.", "Ho gaya. Address update ho gaya hai: {address}.", "हो गया। पता बदल दिया गया है: {address}।", "முடிந்தது. முகவரி மாற்றப்பட்டது: {address}."),
  offer_slot: L("The courier will use it on the next attempt. If you want a particular day or time, just tell me.", "Agli baar courier isi par aayega. Koi khaas din ya time chahiye to bata dijiye.", "अगली बार कूरियर इसी के अनुसार आएगा। कोई ख़ास दिन या समय चाहिए तो बता दीजिए।", "அடுத்த முறை கூரியர் இதைப் பயன்படுத்துவார். குறிப்பிட்ட நாள் அல்லது நேரம் வேண்டுமென்றால் சொல்லுங்கள்."),
  done_prepaid: L("Done. The order is switched to online payment. You will get the payment link for ₹{amount} from Dellivery. Please pay only through that link.", "Ho gaya. Order online payment par badal diya hai. ₹{amount} ka payment link Dellivery se aayega. Sirf usi link se pay kijiye.", "हो गया। ऑर्डर ऑनलाइन भुगतान पर बदल दिया है। ₹{amount} का भुगतान लिंक Dellivery से आएगा। सिर्फ़ उसी लिंक से भुगतान कीजिए।", "முடிந்தது. ஆர்டர் ஆன்லைன் கட்டணத்திற்கு மாற்றப்பட்டது. ₹{amount} கட்டண லிங்க் Dellivery-யிடமிருந்து வரும். அந்த லிங்க் மூலம் மட்டும் செலுத்தவும்."),
  payment_link: L("Payment link: {link}", "Payment link: {link}", "भुगतान लिंक: {link}", "கட்டண லிங்க்: {link}"),
  done_rto: L("Done. The delivery is cancelled and the order will go back to the seller. There is nothing more for you to do. Thank you for telling us.", "Ho gaya. Delivery cancel ho gayi hai aur order seller ko wapas jayega. Aapko kuch aur nahi karna hai. Batane ke liye dhanyavaad.", "हो गया। डिलीवरी रद्द हो गई है और ऑर्डर विक्रेता को वापस जाएगा। आपको कुछ और नहीं करना है। बताने के लिए धन्यवाद।", "முடிந்தது. டெலிவரி ரத்து செய்யப்பட்டது, ஆர்டர் விற்பனையாளருக்குத் திரும்பும். நீங்கள் வேறு எதுவும் செய்ய வேண்டாம். தெரிவித்ததற்கு நன்றி."),
  queued: L("I have noted your request, but the courier system is slow right now, so it is not confirmed yet. We keep trying, and our team will check it. You do not need to send it again.", "Aapki request note ho gayi hai, par courier system abhi slow hai, isliye confirm nahi hui hai. Hum try karte rahenge aur team check karegi. Dobara bhejne ki zaroorat nahi hai.", "आपका अनुरोध दर्ज हो गया है, पर कूरियर सिस्टम अभी धीमा है, इसलिए अभी पक्का नहीं हुआ है। हम कोशिश करते रहेंगे और टीम देखेगी। दोबारा भेजने की ज़रूरत नहीं है।", "உங்கள் கோரிக்கை பதிவாகியுள்ளது, ஆனால் கூரியர் சிஸ்டம் இப்போது மெதுவாக உள்ளது, எனவே இன்னும் உறுதியாகவில்லை. தொடர்ந்து முயற்சிக்கிறோம், எங்கள் குழு கவனிக்கும். மீண்டும் அனுப்பத் தேவையில்லை."),
  late_success: L("Good news: your earlier request has now gone through.", "Achhi khabar: aapki pehle wali request ab ho gayi hai.", "अच्छी ख़बर: आपका पहले वाला अनुरोध अब पूरा हो गया है।", "நல்ல செய்தி: உங்கள் முந்தைய கோரிக்கை இப்போது நிறைவேறியது."),
  write_rejected: L("Sorry, the courier system did not accept this change. I am passing it to our team, and they will reply here.", "Sorry, courier system ne yeh change accept nahi kiya. Main ise team ko de raha hoon, woh yahin reply karenge.", "माफ़ कीजिए, कूरियर सिस्टम ने यह बदलाव स्वीकार नहीं किया। मैं इसे टीम को दे रहा हूँ, वे यहीं जवाब देंगे।", "மன்னிக்கவும், கூரியர் சிஸ்டம் இந்த மாற்றத்தை ஏற்கவில்லை. எங்கள் குழுவிடம் ஒப்படைக்கிறேன், அவர்கள் இங்கே பதிலளிப்பார்கள்."),
  already_done: L("This is already done: {summary}. Nothing more is needed.", "Yeh pehle hi ho chuka hai: {summary}. Aur kuch nahi karna hai.", "यह पहले ही हो चुका है: {summary}। और कुछ नहीं करना है।", "இது ஏற்கனவே முடிந்தது: {summary}. வேறு எதுவும் தேவையில்லை."),
  sum_rto: L("the order is going back to the seller", "order seller ko wapas ja raha hai", "ऑर्डर विक्रेता को वापस जा रहा है", "ஆர்டர் விற்பனையாளருக்குத் திரும்புகிறது"),

  change_what: L("No problem. What should I change? You can send a new day and time, a new address, or ask us to send the order back.", "Koi baat nahi. Kya badalna hai? Naya din aur time, naya address, ya order wapas bhejne ko keh sakte hain.", "कोई बात नहीं। क्या बदलना है? नया दिन और समय, नया पता, या ऑर्डर वापस भेजने को कह सकते हैं।", "பரவாயில்லை. என்ன மாற்ற வேண்டும்? புதிய நாள், நேரம், புதிய முகவரி அனுப்பலாம், அல்லது ஆர்டரைத் திருப்பி அனுப்பச் சொல்லலாம்."),
  clarify: L("Sorry, I did not understand that. Tell me a day and time for delivery, a corrected address, or say if you do not want the order.", "Sorry, samajh nahi aaya. Delivery ka din aur time, sahi address, ya order nahi chahiye to woh bata dijiye.", "माफ़ कीजिए, समझ नहीं आया। डिलीवरी का दिन और समय, सही पता, या ऑर्डर नहीं चाहिए तो वह बता दीजिए।", "மன்னிக்கவும், புரியவில்லை. டெலிவரி நாள், நேரம், சரியான முகவரி, அல்லது ஆர்டர் வேண்டாம் என்றால் அதைச் சொல்லுங்கள்."),
  redirect: L("I can only help with the delivery of your {brand} order.", "Main sirf aapke {brand} order ki delivery mein madad kar sakta hoon.", "मैं सिर्फ़ आपके {brand} ऑर्डर की डिलीवरी में मदद कर सकता हूँ।", "உங்கள் {brand} ஆர்டரின் டெலிவரிக்கு மட்டுமே என்னால் உதவ முடியும்."),
  identity: L("I am Dellivery's automated assistant, helping with your {brand} order {awb}. I will never ask for an OTP, card number or password.", "Main Dellivery ka automated assistant hoon, aapke {brand} order {awb} ke liye. Main kabhi OTP, card number ya password nahi maangta.", "मैं Dellivery का ऑटोमेटेड असिस्टेंट हूँ, आपके {brand} ऑर्डर {awb} के लिए। मैं कभी OTP, कार्ड नंबर या पासवर्ड नहीं माँगता।", "நான் Dellivery-யின் தானியங்கி உதவியாளர், உங்கள் {brand} ஆர்டர் {awb} தொடர்பாக. OTP, கார்டு எண், கடவுச்சொல் எதையும் கேட்க மாட்டேன்."),
  order_info: L("This is your {brand} order: {items}. {pay_line}", "Yeh aapka {brand} order hai: {items}. {pay_line}", "यह आपका {brand} ऑर्डर है: {items}। {pay_line}", "இது உங்கள் {brand} ஆர்டர்: {items}. {pay_line}"),
  pay_cod: L("Cash on delivery: ₹{amount}.", "Cash on delivery: ₹{amount}.", "कैश ऑन डिलीवरी: ₹{amount}।", "கேஷ் ஆன் டெலிவரி: ₹{amount}."),
  pay_prepaid: L("Payment: online.", "Payment: online.", "भुगतान: ऑनलाइन।", "கட்டணம்: ஆன்லைன்."),
  when_info: L("Your order is with our courier, waiting for a new delivery time.", "Aapka order courier ke paas hai, naye delivery time ka intezaar hai.", "आपका ऑर्डर कूरियर के पास है, नए डिलीवरी समय का इंतज़ार है।", "உங்கள் ஆர்டர் கூரியரிடம் உள்ளது, புதிய டெலிவரி நேரத்திற்காகக் காத்திருக்கிறது."),
  options: L("We can deliver it again on a day you choose, or send it back to the seller. Which one would you like?", "Hum aapke chune hue din dobara deliver kar sakte hain, ya seller ko wapas bhej sakte hain. Aap kya chahenge?", "हम आपके चुने हुए दिन दोबारा डिलीवर कर सकते हैं, या विक्रेता को वापस भेज सकते हैं। आप क्या चाहेंगे?", "நீங்கள் சொல்லும் நாளில் மீண்டும் டெலிவரி செய்யலாம், அல்லது விற்பனையாளருக்குத் திருப்பி அனுப்பலாம். எது வேண்டும்?"),

  close_politely: L("I am sorry for the trouble. I will not message you further about this. If you need help later, reply here and our team will assist you.", "Pareshani ke liye sorry. Is baare mein ab main aur message nahi karunga. Baad mein madad chahiye to yahin reply kijiye, humari team help karegi.", "असुविधा के लिए माफ़ी। इस बारे में अब मैं और संदेश नहीं भेजूँगा। बाद में मदद चाहिए तो यहीं जवाब दीजिए, हमारी टीम मदद करेगी।", "சிரமத்திற்கு மன்னிக்கவும். இது குறித்து இனி செய்தி அனுப்ப மாட்டேன். பிறகு உதவி தேவைப்பட்டால் இங்கே பதில் அனுப்புங்கள், எங்கள் குழு உதவும்."),
  opted_out: L("You have been opted out. We will not message you again.", "Aapko opt out kar diya gaya hai. Ab hum aapko message nahi karenge.", "आपको ऑप्ट आउट कर दिया गया है। अब हम आपको संदेश नहीं भेजेंगे।", "நீங்கள் விலக்கப்பட்டீர்கள். இனி உங்களுக்குச் செய்தி அனுப்ப மாட்டோம்."),
  handover: L("I am connecting you to our team. A person will reply here.", "Main aapko humari team se connect kar raha hoon. Ek vyakti yahin reply karega.", "मैं आपको हमारी टीम से जोड़ रहा हूँ। एक व्यक्ति यहीं जवाब देगा।", "உங்களை எங்கள் குழுவுடன் இணைக்கிறேன். ஒருவர் இங்கே பதிலளிப்பார்."),
  handover_serious: L("I am sorry to hear this. This needs a person, so I am passing it to our team right away. They will reply here.", "Yeh sunkar dukh hua. Ise ek vyakti ko dekhna chahiye, main abhi team ko de raha hoon. Woh yahin reply karenge.", "यह सुनकर दुख हुआ। इसे एक व्यक्ति को देखना चाहिए, मैं अभी टीम को दे रहा हूँ। वे यहीं जवाब देंगे।", "இதைக் கேட்டு வருந்துகிறேன். இதை ஒருவர் நேரில் கவனிக்க வேண்டும், உடனே எங்கள் குழுவிடம் ஒப்படைக்கிறேன். அவர்கள் இங்கே பதிலளிப்பார்கள்."),
  handover_check: L("Thank you for telling us. Our records show this delivery as pending, so our team will check it and reply here.", "Batane ke liye dhanyavaad. Humare record mein yeh delivery pending hai, isliye team check karke yahin reply karegi.", "बताने के लिए धन्यवाद। हमारे रिकॉर्ड में यह डिलीवरी बाकी है, इसलिए टीम जाँचकर यहीं जवाब देगी।", "தெரிவித்ததற்கு நன்றி. எங்கள் பதிவில் இந்த டெலிவரி நிலுவையில் உள்ளது, எங்கள் குழு சரிபார்த்து இங்கே பதிலளிக்கும்."),
  handover_change: L("Your earlier request is already with the courier: {summary}. Our team will check if this can still be changed and reply here.", "Aapki pehli request courier ke paas ja chuki hai: {summary}. Ab badal sakta hai ya nahi, yeh humari team check karke yahin batayegi.", "आपका पहला अनुरोध कूरियर के पास जा चुका है: {summary}। अब इसे बदला जा सकता है या नहीं, यह हमारी टीम देखकर यहीं बताएगी।", "உங்கள் முந்தைய கோரிக்கை கூரியரிடம் சென்றுவிட்டது: {summary}. இதை இன்னும் மாற்ற முடியுமா என்று எங்கள் குழு பார்த்து இங்கே பதிலளிக்கும்."),
  welcome: L("You are welcome.", "Aapka swagat hai.", "आपका स्वागत है।", "நன்றி."),

  opt_yes: L("Yes, correct", "Haan sahi hai", "हाँ, सही है", "ஆம், சரி"),
  opt_change: L("No, change it", "Nahi, badalna hai", "नहीं, बदलना है", "இல்லை, மாற்ற வேண்டும்"),
  opt_return: L("I don't want it, return it", "Nahi chahiye, wapas le jao", "नहीं चाहिए, वापस ले जाइए", "வேண்டாம், திருப்பி அனுப்புங்கள்"),
  opt_online: L("Pay online", "Online pay karna hai", "ऑनलाइन भुगतान करना है", "ஆன்லைனில் செலுத்துகிறேன்"),
  opt_no_landmark: L("No landmark", "Landmark nahi hai", "लैंडमार्क नहीं है", "லேண்ட்மார்க் இல்லை"),
} satisfies Record<string, T>;

export type ReplyKey = keyof typeof TEMPLATES;
export interface Reply {
  key: ReplyKey;
  params?: Record<string, string | number>;
}

export const say = (key: ReplyKey, language: Language, params: Record<string, string | number> = {}) =>
  TEMPLATES[key][language].replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));

const GREETING = {
  friendly: L("Hi {name}! 👋", "Namaste {name}! 👋", "नमस्ते {name}! 👋", "வணக்கம் {name}! 👋"),
  formal: L("Dear {name},", "Namaskar {name} ji,", "नमस्कार {name} जी,", "மதிப்பிற்குரிய {name},"),
};
export const greeting = (tone: "friendly" | "formal", language: Language, name: string) => GREETING[tone][language].replace("{name}", name);

/* ---------- dates in words ---------- */
const DAYS = {
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  hi: ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"],
  ta: ["ஞாயிறு", "திங்கள்", "செவ்வாய்", "புதன்", "வியாழன்", "வெள்ளி", "சனி"],
};
const MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  hi: ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"],
  ta: ["ஜனவரி", "பிப்ரவரி", "மார்ச்", "ஏப்ரல்", "மே", "ஜூன்", "ஜூலை", "ஆகஸ்ட்", "செப்டம்பர்", "அக்டோபர்", "நவம்பர்", "டிசம்பர்"],
};
const RELATIVE: T[] = [
  L("today", "aaj", "आज", "இன்று"),
  L("tomorrow", "kal", "कल", "நாளை"),
  L("day after tomorrow", "parso", "परसों", "நாளை மறுநாள்"),
];
const SLOT_NAMES: Record<Slot, T> = {
  morning: L("morning", "subah", "सुबह", "காலை"),
  afternoon: L("afternoon", "dopahar", "दोपहर", "மதியம்"),
  evening: L("evening", "shaam", "शाम", "மாலை"),
};
const script = (l: Language) => (l === "hi" || l === "ta" ? l : "en");

export const slotName = (slot: Slot, l: Language) => SLOT_NAMES[slot][l];
export function calendarDate(date: string, l: Language) {
  const [, m, d] = date.split("-").map(Number);
  return `${DAYS[script(l)][weekday(date)]}${script(l) === "en" ? "" : ","} ${d} ${MONTHS[script(l)][m - 1]}`;
}
/** "tomorrow (Wed 23 Dec)": the calendar date is always spelled out, because "kal" is ambiguous. */
export function dateLabel(date: string, l: Language, now: Date) {
  const relative = RELATIVE[daysBetween(todayIst(now), date)]?.[l];
  return relative ? `${relative} (${calendarDate(date, l)})` : calendarDate(date, l);
}
export function slotOption(date: string, slot: Slot, l: Language, now: Date) {
  const day = RELATIVE[daysBetween(todayIst(now), date)]?.[l] ?? calendarDate(date, l);
  const text = `${day} ${slotName(slot, l)}`;
  return text[0].toUpperCase() + text.slice(1);
}
export const lastDay = (now: Date) => {
  const last = addDays(todayIst(now), 3);
  return weekday(last) === 0 ? addDays(last, -1) : last;
};

/* ---------- promise guard ---------- */
const PROMISE = /\b(?:refund\w*|discount\w*|cash ?back|coupon|voucher|compensat\w*|free (?:delivery|shipping|gift)|\d+\s*(?:%|percent)\s*(?:off)?|money back|waive\w*|paise wapa?s)\b|छूट|रिफंड|डिस्काउंट|पैसे वापस|मुफ़?्त|தள்ளுபடி|பணத்தைத் திரும்ப|ரீஃபண்ட்|இலவச/i;
const DENIAL = /\b(?:cannot|can't|can not|not able|unable|don't|do not|won't|no|not|nahi|nahin)\b|नहीं|முடியாது|இல்லை/i;
/**
 * True if the text offers money. Applied to messages typed by the ops desk too: in the kick-off call
 * Ritu said that last year's 10% promise came from a person, not from a bot.
 */
export const makesPromise = (text: string) => text.split(/[.!?।\n]/).some((s) => PROMISE.test(s) && !DENIAL.test(s));

export type PresenceDraft = {
  applicationId: string;
  name?:string;activity_type?:number;start_timestamp?:number;end_timestamp?:number;party_id?:string;party_current?:number;party_max?:number;
  details: string;
  state: string;
  large_image: string;
  large_text: string;
  small_image: string;
  small_text: string;
  elapsed: boolean;
  buttons: { label: string; url: string }[];
};
export const emptyPresence: PresenceDraft = {
  name:"",activity_type:0,start_timestamp:0,end_timestamp:0,party_id:"",party_current:0,party_max:0,
  applicationId: "",
  details: "Bir şeyler üretiyorum",
  state: "DiscordAsistan Studio",
  large_image: "",
  large_text: "",
  small_image: "",
  small_text: "",
  elapsed: true,
  buttons: [
    { label: "", url: "" },
    { label: "", url: "" },
  ],
};
export function parsePresence(raw: string): PresenceDraft {
  if (raw.length > 8192) throw Error("Etkinlik dosyası çok büyük.");
  const value = JSON.parse(raw);
  if (
    !value ||
    value.format !== "discordasistan-presence" ||
    value.version !== 1 ||
    !value.draft
  )
    throw Error("Studio etkinlik şablonu bekleniyor.");
  const draft = value.draft;
  for (const key of [
    "applicationId",
    "details",
    "state",
    "large_image",
    "large_text",
    "small_image",
    "small_text",
  ])
    if (
      typeof draft[key] !== "string" ||
      draft[key].length > 128 ||
      /[\u0000-\u001f]/.test(draft[key])
    )
      throw Error("Şablon alanı geçersiz.");
  if (
    typeof draft.elapsed !== "boolean" ||
    !Array.isArray(draft.buttons) ||
    draft.buttons.length > 2
  )
    throw Error("Şablon yapısı geçersiz.");
  for (const button of draft.buttons)
    if (
      !button ||
      typeof button.label !== "string" ||
      typeof button.url !== "string" ||
      button.label.length > 32 ||
      button.url.length > 512
    )
      throw Error("Düğme alanı geçersiz.");
  const extra = {name: typeof draft.name === "string" ? draft.name : "", activity_type:draft.activity_type??0,start_timestamp:draft.start_timestamp??0,end_timestamp:draft.end_timestamp??0,party_id:typeof draft.party_id === "string"?draft.party_id:"",party_current:draft.party_current??0,party_max:draft.party_max??0};
  if(![0,2,3,5].includes(extra.activity_type)||extra.name.length>128||extra.party_id.length>128||[extra.start_timestamp,extra.end_timestamp,extra.party_current,extra.party_max].some(n=>!Number.isSafeInteger(n)||n<0)||extra.party_current>extra.party_max||extra.party_max>1000||extra.start_timestamp>4102444800||extra.end_timestamp>4102444800||extra.end_timestamp&&extra.start_timestamp&&extra.end_timestamp<=extra.start_timestamp)throw Error("Etkinlik türü, süre veya grup alanı geçersiz.");
  return {
    ...extra,
    ...Object.fromEntries(
      [
        "applicationId",
        "details",
        "state",
        "large_image",
        "large_text",
        "small_image",
        "small_text",
        "elapsed",
      ].map((k) => [k, draft[k]]),
    ),
    buttons: [
      ...draft.buttons.map((b: { label: string; url: string }) => ({
        label: b.label,
        url: b.url,
      })),
      ...Array.from({ length: 2 - draft.buttons.length }, () => ({
        label: "",
        url: "",
      })),
    ],
  } as PresenceDraft;
}
export function presencePayload(draft: PresenceDraft) {
  draft=parsePresence(JSON.stringify({format:"discordasistan-presence",version:1,draft}));
  if (!/^[1-9][0-9]{1,19}$/.test(draft.applicationId))
    throw Error("Discord Application ID gir.");
  const buttons = draft.buttons
    .filter((b) => b.label.trim() || b.url.trim())
    .map((b) => {
      let url: URL;
      try {
        url = new URL(b.url);
      } catch {
        throw Error("Düğme için geçerli HTTPS adresi gir.");
      }
      if (
        !b.label.trim() ||
        b.label.length > 32 ||
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        b.url.length > 512
      )
        throw Error("Düğmelerde 1–32 karakter başlık ve HTTPS adresi kullan.");
      return { label: b.label.trim(), url: url.href };
    });
  const { applicationId, ...activity } = draft;
  return { applicationId, activity: { ...activity, buttons } };
}

export function gamePresencePayload(applicationId: string, name: string, startedAt: number) {
  const game = name.trim();
  if (!game || game.length > 128 || /[\u0000-\u001f\u007f-\u009f]/.test(game)) {
    throw Error("Geçerli bir oyun adı gir.");
  }
  return presencePayload({
    ...emptyPresence,
    applicationId: applicationId.trim(),
    name: game,
    details: game,
    state: "",
    elapsed: false,
    start_timestamp: startedAt,
  });
}

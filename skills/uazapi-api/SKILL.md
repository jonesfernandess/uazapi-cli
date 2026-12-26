---
name: uazapi-api
description: UAZAPI REST API reference for building WhatsApp integrations and agents (API 3.1.8 — v1 instance routes and v2 inbox routes with the `inboxid` header). Complete endpoint contracts — method, URL, headers, request body fields (types, required/optional, valid values), and response shapes. Enough to implement in any language or framework.
version: 1.0.0
author: Jones Fernandes
license: MIT
prerequisites:
  env_vars: [UAZAPI_TOKEN, UAZAPI_BASE_URL]
metadata:
  hermes:
    tags: [WhatsApp, UAZAPI, REST, API, Integration, Automation, Agents, Webhook]
---

# UAZAPI REST API — Integration Reference

Complete API contracts for building WhatsApp integrations. Covers authentication, endpoint contracts, request/response shapes, and critical rules.

> **Two API generations run on the same server (3.1.8, Dec/2026).** Everything
> below is **v1** (per-instance routes: `/send/text`, `/message/presence`…,
> header `token` only) and keeps working. **v2** (per-inbox routes: `/messages`,
> `/chats/presence`…, headers `token` **and** `inboxid`) is documented in the
> "API v2 (per inbox)" section near the end. A route that answers
> `400 "Falta o header inboxid"` is a v2 route. `uazapi search-docs` searches
> both and tags each hit `v1`/`v2`.

## Base URL and Authentication

```
Base URL:  https://{subdomain}.uazapi.com
           subdomain = "api" (paid) or "free" (free plan)

All requests require headers:
  token: <instance_token>          ← all instance operations
  Content-Type: application/json

Admin endpoints use instead:
  admintoken: <admin_token>
```

## Discovering Endpoints

Use `uazapi search-docs` for full parameter details on any endpoint:

```bash
uazapi search-docs "webhook"          # keyword search
uazapi search-docs --list             # all available tags and guide sections
uazapi search-docs --section "Sender" # full section with details
uazapi search-docs "group" --pretty   # JSON output with full descriptions
```

---

## ID Formats — CRITICAL

Wrong format causes silent failures. Always use:

| Field | Format | Example |
|-------|--------|---------|
| `number` (send/chat) | digits only, no `+` | `555193667706` |
| `chatid` (individual) | `{number}@s.whatsapp.net` | `555193667706@s.whatsapp.net` |
| `groupJid` / `chatid` (group) | `{id}@g.us` | `120363425061733477@g.us` |
| message `id` (reply, react, delete) | `{owner}:{messageid}` | `554796187355:3EB07EB7F6267D2CE0DD3D` |
| `messageid` | short ID only | `3EB07EB7F6267D2CE0DD3D` |
| `newsletterJid` | `{id}@newsletter` | `120363400000000001@newsletter` |

**Number format:** `{country_code}{area_code}{number}` — no `+`, spaces, or dashes.
Brazil example: `555193667706` = country 55 + area 51 + 9-digit number.

---

## Instance Setup Flow

New instances must follow this order before any send:

```
POST /instance/create  →  POST /instance/connect  →  user scans QR  →  GET /instance/status  →  ready
```

1. `POST /instance/create` **[admintoken]** — creates instance, returns `token` (use as `UAZAPI_TOKEN` for all subsequent calls)
2. `POST /instance/connect` — returns `instance.qrcode` (base64 PNG) for user to scan, or pass `phone` for pairing code
3. `GET /instance/status` — poll until `status.connected == true && status.loggedIn == true`

---

## Sending Messages

### POST /send/text

**Request body:**
| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `number` | string | yes | digits only |
| `text` | string | yes | message content |
| `linkPreview` | boolean | no | auto-generate link preview |
| `replyid` | string | no | full message ID to quote (`owner:messageid`) |
| `mentions` | string | no | comma-separated numbers to mention |
| `delay` | integer | no | ms before sending — shows "typing..." indicator |
| `readchat` | boolean | no | mark chat as read on send |
| `async` | boolean | no | queue asynchronously |

**Response:** `{ response: { status: "success", message: string }, ...message_fields }`

---

### POST /send/media

**Request body:**
| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `number` | string | yes | digits only |
| `type` | enum | yes | `image` · `video` · `document` · `audio` · `ptt` · `ptv` · `sticker` · `myaudio` |
| `file` | string | yes | URL or base64 encoded file |
| `text` | string | no | caption |
| `docName` | string | no | filename override for documents |
| `viewOnce` | boolean | no | disappears after viewed — only for `image`, `video`, `audio` |
| `delay` | integer | no | ms |

**Response:** `{ response: { status, message, fileUrl }, ...message_fields }`

---

### POST /send/location

**Request body:** `number` (str, required), `latitude` (float, required), `longitude` (float, required), `name` (str, optional), `address` (str, optional)

---

### POST /send/contact

**Request body:** `number` (str, required), `fullName` (str, required), `phoneNumber` (str, required), `organization` (str), `email` (str), `url` (str)

---

### POST /send/menu — Interactive messages

**Request body:**
| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `number` | string | yes | — |
| `type` | enum | yes | `button` · `list` · `poll` · `carousel` |
| `text` | string | yes | main message text |
| `choices` | array | yes | see formats below |
| `footerText` | string | no | footer (button/list) |
| `listButton` | string | no | button label for lists |
| `imageButton` | string | no | image URL or base64 for button type |
| `selectableCount` | integer | no | max selectable options (poll only) |

`choices` format by type:
- `button`: array of strings — `"texto|id"`, `"texto|copy:código"`, `"texto|call:+55..."`, `"texto|https://url"`  
  ID can be omitted: `"texto"` (ID equals text). Mixing reply buttons with call/url/copy shows a web-incompatible warning.
- `list`: array of strings — `"[Título da Seção]"` starts a section, `"texto|id|descrição"` is a list item (id and descrição are optional)
- `poll`: `["Option A", "Option B", "Option C"]`
- `carousel`: same as `POST /send/carousel`

**button example (no media):**
```json
{
  "number": "5511999999999",
  "type": "button",
  "text": "Como podemos ajudar?",
  "choices": ["Suporte Técnico|suporte", "Fazer Pedido|pedido", "Nosso Site|https://exemplo.com"],
  "footerText": "Escolha uma opção"
}
```

**list example:**
```json
{
  "number": "5511999999999",
  "type": "list",
  "text": "Catálogo de Produtos",
  "choices": ["[Eletrônicos]", "Smartphones|phones|Últimos lançamentos", "Notebooks|notes|Modelos 2024"],
  "listButton": "Ver Catálogo",
  "footerText": "Preços sujeitos a alteração"
}
```

Under the hood, `type: "button"` sends WhatsApp's modern "native flow"
quick-reply button (`InteractiveMessage.NativeFlowMessage`), not a legacy
button proto — this matters for whoever reads the reply back on the webhook
side. See the Webhook section's "Button/list quick-reply tap" note below for
the confirmed inbound payload shape once the recipient taps a choice.

---

### POST /send/carousel

**Request body:** `number` (str), `text` (str), `carousel` (array of `{ img, title, msg, buttons: [{id, text}] }`)

---

### POST /send/pix-button

**Request body:** `number` (str, required), `pixType` (enum: `CPF` · `CNPJ` · `PHONE` · `EMAIL` · `EVP`, case-insensitive, required), `pixKey` (str, required), `pixName` (str, optional)

---

### POST /send/request-payment

**Request body:** `number` (str, required), `amount` (float, required), `title` (str), `text` (str), `footer` (str), `pixKey` (str), `pixType` (str), `paymentLink` (str), `boletoCode` (str)

---

### POST /send/status — Stories

**Request body:** `type` (enum: `text` · `image` · `video` · `audio`, required), `text` (str, required if text), `file` (str, required if image/video/audio), `background_color` (int), `font` (int)

---

### POST /send/location-button

**Request body:** `number` (str, required), `text` (str, required) — sends a button that prompts user to share their location

---

### Common optional fields on all /send/* endpoints

`delay` (int, ms) · `replyid` (str, full message ID) · `mentions` (str, comma-separated) · `readchat` (bool) · `async` (bool) · `track_source` (str) · `track_id` (str)

---

## Instance

| Method | Endpoint | Body | Response |
|--------|----------|------|----------|
| GET | `/instance/status` | — | `{ instance: {...}, status: { connected: bool, loggedIn: bool, jid } }` |
| POST | `/instance/connect` | `{ phone?: str }` | `{ connected, loggedIn, instance: { qrcode: base64, paircode? } }` |
| POST | `/instance/disconnect` | — | — |
| POST | `/instance/create` | `{ name: str, systemName?, adminField01?, adminField02? }` | `{ token: str, instance: {...} }` **[admin]** |
| DELETE | `/instance` | — | Permanently deletes |
| POST | `/instance/reset` | — | — |
| POST | `/instance/presence` | `{ presence: "available" \| "unavailable" }` | — |
| GET | `/instance/privacy` | — | Privacy settings object |
| POST | `/instance/privacy` | `{ groupadd?, last?, status?, profile?, readreceipts?, online? }` | Values: `all` · `contacts` · `contact_blacklist` · `none` |
| POST | `/instance/updateInstanceName` | `{ name: str }` | — |
| POST | `/instance/updateDelaySettings` | `{ msg_delay_min: int, msg_delay_max: int }` | ms |
| GET | `/instance/proxy` | — | Proxy config |
| POST | `/instance/proxy` | `{ enable: bool, proxy_url?: str }` | — |
| DELETE | `/instance/proxy` | — | — |
| GET | `/instance/wa_messages_limits` | — | `{ can_send_new_messages: bool, new_chat_message_capping: { total_quota }, reachout_timelock: { active } }` |
| GET | `/instance/all` | — | All instances **[admin]** |

`wa_messages_limits` — use before bulk campaigns. `total_quota: -1` = unlimited. `reachout_timelock.active: false` = no block. `provider_code: 463` in errors = hit this limit.

---

## Messages

### POST /message/find

**Request body:** `chatid` (str, filter by chat), `id` (str, specific message), `limit` (int), `offset` (int)

**Response:**
```
{
  messages: [ { id: "owner:messageid", type, body, from, fromMe, timestamp, ... } ],
  returnedMessages: int,
  limit: int,
  offset: int,
  nextOffset: int,
  hasMore: bool
}
```

> The `id` in each message is the full `owner:messageid` — use this for all operations below.

| Method | Endpoint | Body |
|--------|----------|------|
| POST | `/message/delete` | `{ id: str }` — full ID |
| POST | `/message/download` | `{ id: str, return_base64?: bool, generate_mp3?: bool, return_link?: bool, transcribe?: bool, openai_apikey?: str }` — response: `{ fileURL, mimetype, base64Data?, transcription? }`. **The base64 field is named `base64Data`, not `base64`** — a common integration bug is checking `response.base64` (always `undefined`) and treating every download as failed |
| POST | `/message/edit` | `{ id: str, text: str }` — sending an edit; for the RECEIVING side (the `edited` field on inbound webhooks) see the Webhook section's "Message edit (inbound)" note |
| POST | `/message/react` | `{ number: str, id: str, text: str }` — empty string removes reaction |
| POST | `/message/markread` | `{ id: [str] }` — array of full IDs |
| POST | `/message/presence` | `{ number: str, presence: "composing" \| "recording" \| "paused", delay?: int }` — v2: `POST /chats/presence`, see "API v2 (per inbox)" |
| POST | `/message/pin` | `{ id: str, duration: int }` — days: 1, 7, 30; 0 to unpin |
| GET | `/message/async` | — list async queue |
| DELETE | `/message/async` | — clear async queue |

---

## Groups

### GET /group/list

**Response, confirmed against a real call:** `{ groups: [...] }`, where each
entry has the **exact same rich shape as `/group/info`** (`JID`, `OwnerJID`/
`OwnerPN`, `Name`, `Participants[]` with `JID`/`PhoneNumber`/`IsAdmin`/
`IsSuperAdmin`, `AddressingMode`, `GroupCreated`, etc.) — not the sparse `{id,
name, subject}` you might expect. `Participants[]` came back fully populated
on a plain `GET /group/list` with no `getParticipants` flag at all, across
every group on the instance (100+ groups checked). See `/group/info` below
for the full field reference and the `OwnerJID`-is-a-LID gotcha, which
applies here too since it's the same object shape.

### POST /group/list

**Body:** `{ getParticipants: true }` — per the docs, includes full participant
list in the response; in practice `Participants[]` was already present via
plain `GET /group/list` in testing, so this flag's effect wasn't clearly
observable — don't assume participants are absent without it.

**Field casing gotcha, confirmed against the OpenAPI schema:** every `/group/*`
and invite-code body below uses **lowercase `groupjid`/`invitecode`**, not the
`groupJid`/`inviteCode` camelCase you'd expect from the rest of the API's
convention. Sending camelCase may silently work (the backend appears to be a
Go service, and `encoding/json` unmarshals case-insensitively by default) or
may not — don't rely on that; use the documented lowercase field.

| Method | Endpoint | Body |
|--------|----------|------|
| POST | `/group/info` | `{ groupjid: str, getParticipants?: bool, getInviteLink?: bool, getRequestsParticipants?: bool, force?: bool }` — see real response shape below |
| POST | `/group/create` | `{ name: str, participants: [str] }` — participants: digits only, no `@`; **Response:** full group object (same shape as `/group/info`, i.e. `JID`, not `groupJid`) |
| POST | `/group/join` | `{ invitecode: str }` — code or full link |
| POST | `/group/leave` | `{ groupjid: str }` |
| POST | `/group/inviteInfo` | `{ invitecode: str }` — group info without joining |
| POST | `/group/resetInviteCode` | `{ groupjid: str }` |
| POST | `/group/updateName` | `{ groupjid: str, name: str }` |
| POST | `/group/updateDescription` | `{ groupjid: str, description: str }` |
| POST | `/group/updateImage` | `{ groupjid: str, image: str }` — URL or base64 |
| POST | `/group/updateParticipants` | `{ groupjid: str, action: "add" \| "remove" \| "promote" \| "demote", participants: [str] }` |
| POST | `/group/updateAnnounce` | `{ groupjid: str, announce: bool }` — `true` = admins-only send |
| POST | `/group/updateLocked` | `{ groupjid: str, locked: bool }` — `true` = admins-only edit info |

### `/group/info` response — confirmed against a real production call

The official OpenAPI example only shows `JID`, `Name`, `Participants[].JID`,
`IsAdmin`, `IsLocked`, `IsAnnounce` — the real response is far richer:

```jsonc
{
  "JID": "120363426711119080@g.us",
  "OwnerJID": "98999147212892@lid",     // LID — NOT a phone number, see gotcha below
  "OwnerPN": "555193667706@s.whatsapp.net", // the actual dialable phone of whoever created the group
  "Name": "Cadu Testes",
  "NameSetAt": "2026-07-06T16:01:10Z",
  "NameSetBy": "98999147212892@lid",
  "NameSetByPN": "555193667706@s.whatsapp.net",
  "GroupCreated": "2026-07-06T16:01:10Z",
  "CreatorCountryCode": "BR",
  "ParticipantVersionID": "1783353670953326",
  "Participants": [
    {
      "JID": "98999147212892@lid",           // LID, not dialable
      "PhoneNumber": "555193667706@s.whatsapp.net", // real phone
      "LID": "98999147212892@lid",
      "IsAdmin": true,
      "IsSuperAdmin": true,                  // the group creator has IsSuperAdmin: true
      "DisplayName": "",
      "Error": 0,
      "AddRequest": null
    }
  ],
  "ParticipantCount": 2,
  "IsLocked": false,
  "IsAnnounce": false,
  "MemberAddMode": "all_member_add",
  "Suspended": false,
  "OwnerCanSendMessage": true
}
```

**Gotcha — `OwnerJID` is a LID, not a phone number.** Same JID(LID)-vs-PN
duality as `message.sender`/`message.sender_pn` (see Webhook section below),
now confirmed on the group object too: `OwnerJID` / `Participants[].JID` are
LIDs (`@lid`, not dialable, not usable to look up a user by phone), while
`OwnerPN` / `Participants[].PhoneNumber` carry the real `@s.whatsapp.net`
phone. Using `OwnerJID` where you need a phone number (to search your own
user DB, or to send that person a DM) fails — confirmed against a real
integration where this caused a Supabase user lookup to miss, and a
follow-up DM to error with `"the number ...@s.whatsapp.net is not on
WhatsApp"` because the "number" was actually a LID. **Always prefer the
`*PN` field when you need a phone number; only use the LID for identity
comparisons within the same payload (e.g. matching `Participants[].JID`
against `OwnerJID`).**

The group creator is the participant with `"IsSuperAdmin": true`, which lines
up with `OwnerJID`/`OwnerPN` — you don't need to cross-reference
`Participants[]` separately unless you need other creator metadata not on
the top-level `Owner*` fields.

**Both `OwnerJID` and `OwnerPN` can come back empty strings — confirmed at
scale, not just theoretical.** A `GET /group/list` sweep across 100+ real
groups on one instance showed roughly a third with `"OwnerJID": ""` and
`"OwnerPN": ""` (seen on large/older groups and WhatsApp Communities in
particular). `AddressingMode` was `"lid"` on every group checked, populated
and empty alike, so it's not a usable signal for predicting which groups will
have empty owner fields. Always handle the empty-string case — don't assume
`OwnerPN` (or even `OwnerJID`) is populated just because the group has one.

---

## Contacts

| Method | Endpoint | Body | Notes |
|--------|----------|------|-------|
| GET | `/contacts` | — | All contacts |
| POST | `/contacts/list` | `{ limit?, offset?, name?, wa_chatid? }` | Paginated |
| POST | `/contact/add` | `{ numbers: [str] }` | Digits only |
| POST | `/contact/remove` | `{ numbers: [str] }` | Digits only |

---

## Chat

| Method | Endpoint | Body |
|--------|----------|------|
| POST | `/chat/find` | `{ limit?, offset?, sort?, wa_chatid?, name?, wa_isGroup?: bool, wa_archived?: bool, wa_isPinned?: bool, wa_isBlocked?: bool, wa_label?, lead_status? }` |
| POST | `/chat/details` | `{ number: str, preview?: bool }` — **Response:** includes `wa_chatid` in JID format |
| POST | `/chat/check` | `{ numbers: [str] }` — verify which have WhatsApp; **Response:** `[{ number, exists: bool }]` |
| POST | `/chat/archive` | `{ number: str, archive: bool }` |
| POST | `/chat/block` | `{ number: str, block: bool }` |
| GET | `/chat/blocklist` | — |
| POST | `/chat/delete` | `{ number: str, deleteChatDB?: bool, deleteMessagesDB?: bool, deleteChatWhatsApp?: bool, clearChatWhatsApp?: bool }` |
| POST | `/chat/mute` | `{ number: str, muteEndTime: int }` — `0` = unmute, `-1` = forever |
| POST | `/chat/pin` | `{ number: str, pin: bool }` |
| POST | `/chat/read` | `{ number: str, read: bool }` |
| POST | `/chat/labels` | `{ number: str, labelids?: [str], add_labelid?: str, remove_labelid?: str }` |
| POST | `/chat/editLead` | `{ id: str, lead_name?, lead_email?, lead_status?, lead_notes?, lead_tags? }` |

---

## Webhook

### POST /webhook — Configure

**Request body:**
| Field | Type | Required |
|-------|------|----------|
| `url` | string | yes |
| `events` | string[] | yes |
| `enabled` | boolean | no |
| `addUrlEvents` | boolean | no |
| `addUrlTypesMessages` | boolean | no |
| `excludeMessages` | boolean | no |

Available events: `messages` · `connection` · `presence` · `group` · `chat` · `poll` · `label`

| Method | Endpoint | Notes |
|--------|----------|-------|
| GET | `/webhook` | Current config |
| POST | `/webhook` | Set/update config |
| GET | `/webhook/errors` | Delivery errors |
| GET | `/globalwebhook` | **[admin]** |
| POST | `/globalwebhook` | `{ url, events[], enabled? }` **[admin]** |
| GET | `/globalwebhook/errors` | **[admin]** |

**Incoming webhook event payload — confirmed against a real production integration** (this differs from the generic `{event, instance, data}` shape you might expect from the docs page — the actual delivery is flat):
```
{
  BaseUrl: string,         // the instance's own API base URL (e.g. "https://nuvtex.uazapi.com") — note the capitalized key
  EventType: string,       // "messages" for an inbound/outbound message event — capitalized key, NOT `event`
  chatSource: string,
  owner: string,           // ⚠️ the INSTANCE's own number (e.g. "554796187355") — NOT a resource/group owner, see gotcha below
  instanceName: string,   // instance name
  token: string,           // this instance's own token, echoed back — use it to identify which instance/account the webhook belongs to when you run one shared endpoint for many instances
  chat: {
    phone?: string,
    name?: string,        // chat/contact display name
    owner: string,        // same instance-number field as above, repeated here
    wa_isGroup?: bool,
    wa_isGroup_admin?: bool,  // whether the INSTANCE (this bot) is an admin of the group — not about the human creator
    wa_isGroup_member?: bool,
    ...
  },
  message: {
    id: string,            // the COMPOSITE `{owner}:{messageid}` form — this is the id to store/reply/react with
    messageid: string,     // the BARE short id (e.g. "3A40A04655D8BD2F9164") — matches the id returned by the /send/* call for that message
    chatid: string,        // number@s.whatsapp.net (or id@g.us for groups), or an @lid value — see gotcha below
    chatlid?: string,      // the chat's @lid counterpart, when one exists
    sender: string,        // may be an @lid JID, not a phone number
    sender_pn: string,     // dedicated phone-number field — prefer this over `sender`/`chatid` for the OTHER party, EXCEPT on fromMe (see below)
    sender_lid?: string,
    senderName?: string,   // sender's display name
    owner: string,         // same instance-number field again
    fromMe: bool,
    isGroup: bool,
    groupName?: string,
    type: string,          // often generic "media" — real kind is in mediaType
    messageType?: string,  // the WhatsApp-level type, e.g. "Conversation", "ButtonsResponseMessage"
    mediaType?: string,    // ptt/audio/image/video/document/sticker
    text?: string,
    content?: string,
    edited: string,        // "" on a normal message; the ORIGINAL message's bare `messageid` on an edit — see "Message edit (inbound)" below
    quoted: string,        // bare `messageid` of the quoted/replied-to message — see gotcha below
    reaction: string,
    vote: string,          // also carries a tapped button/list choice's display text — see below
    buttonOrListid: string,
    convertOptions: string,
    pinned?: bool,
    status?: string,       // Queued / Sent / Delivered / Read / Failed ...
    source?: string,       // originating platform
    wasSentByApi?: bool,   // true when this instance's own /send/* call produced it — also available as the `wasSentByApi` webhook excludeMessages filter
    track_id?: string,
    track_source?: string,
    messageTimestamp: int, // ms since epoch (e.g. 1789861845000) — this is the field production payloads carry
    ...
  }
}
```

> An earlier revision of this block listed `timestamp`, `body` and `caption` on
> `message`. A later raw-payload capture (plus the repo's own
> `uazapi-openapi.json` `Message` schema) shows `messageTimestamp` and no
> `body`/`caption` key. Read defensively — prefer `messageTimestamp ?? timestamp`
> and check magnitude (`> 1e12` = ms) until this is re-confirmed on your own
> instance/plan.

**Gotcha — the top-level, `chat.owner`, and `message.owner` fields are all the
same thing: the WhatsApp instance/account's own number**, confirmed identical
across every payload in a real production log (individual messages, group
messages, and the webhook root) — never the creator/admin of a group or chat.
This is the same "owner" as in the `{owner}:{messageid}` message ID format
(see ID Formats above) — it consistently means "which instance this belongs
to", useful for routing when one webhook endpoint serves multiple instances,
but a trap if you mistake it for "who owns this group" (see `/group/info`'s
real `OwnerJID`/`OwnerPN` fields in the Groups section for that). Confirmed
against a real integration where a group-ownership feature initially read
this `owner` field and always resolved to the bot's own account instead of
the group creator.

**Button/list quick-reply tap — confirmed against real payloads for BOTH
kinds** (sent real `/send/menu` `type: "button"` AND `type: "list"` messages
cross-account via two live instances and tapped a button / picked a list row
on the receiving phone, then read each resulting message back via
`POST /message/find` — the same normalized shape the webhook delivers). A
button tap is WhatsApp's modern "native flow" quick-reply button (what
`/send/menu` actually sends — see its section above), not the legacy Baileys
`buttonsResponseMessage`/`templateButtonReplyMessage` proto shapes you'd
expect from the underlying library. Both message kinds normalize onto the
exact same pair of fields:

```
message: {
  messageType: "ButtonsResponseMessage",  // or "ListResponseMessage" for a list-row tap — both lower-case to "buttonsresponsemessage"/"listresponsemessage"; `message.type` in the webhook is expected to carry the same value
  buttonOrListid: string,   // the tapped choice's id (e.g. "btn_confirm" or "opt_a") — flat top-level field, identical for both button and list taps, NOT nested under a `buttonsResponseMessage`/`templateButtonReplyMessage` object
  vote: string,             // the tapped choice's DISPLAY TEXT (e.g. "I will be there" or "Option A") — yes, the field is named `vote`; Uazapi reuses it for poll votes too
  text: "",                 // empty string, not null/absent, on this message kind — don't treat "" as "no text" without checking `buttonOrListid`/`vote` first
  quoted: string,           // the ORIGINAL (button/list) message's bare `messageid` — e.g. "3EB0630995FA3F08C04B4B" — NOT the composite `{owner}:{messageid}` form used for message IDs everywhere else (see ID Formats above)
  content: {
    selectedButtonID: string,       // duplicates buttonOrListid (button taps)
    Response: { SelectedDisplayText: string },  // duplicates vote (button taps)
    singleSelectReply: { selectedRowID: string },  // duplicates buttonOrListid (list taps)
    title: string,                  // duplicates vote (list taps)
    contextInfo: { stanzaID: string, ... },     // duplicates `quoted`, same bare-id caveat
  },
  ...
}
```

**Gotcha — `quoted` (and `content.contextInfo.stanzaID`) is a bare
`messageid`, not the composite `{owner}:{messageid}` id.** Every other place
Uazapi hands you a message id (`/send/*` responses, `/message/find` output,
reply/react/delete endpoints) uses the composite form — but the id of the
message being replied to/quoted, as delivered on the reply's own payload,
is NOT prefixed with an owner. To look up the quoted parent by whatever key
you stored the original message under (typically the composite form),
reconstruct it yourself: `` `${message.owner}:${message.quoted}` ``.
Confirmed missing this reconstruction step causes "find quoted message"
lookups to silently return nothing on every reply, even though the parent
message is in fact on file.

**Message edit (inbound) — confirmed against two consecutive production
payloads.** When a user edits a message they already sent, the edit does NOT
arrive as an update to the original. It arrives as a **brand-new `messages`
event with its own `messageid`**, carrying the full new text. `messageType`
stays `"Conversation"` and `type` stays `"text"` — there is no edit-specific
message/protocol type on this event. The only signal is the `message.edited`
field:

- normal message → `"edited": ""` (empty string, always present)
- edit → `"edited"` holds the **original message's bare `messageid`** (same
  bare, non-composite form as `quoted` — reconstruct with
  `` `${message.owner}:${message.edited}` `` to look the original up)

Observed pair, 7 seconds apart:

```jsonc
// original
{ "messageid": "3A40A04655D8BD2F9164", "text": "22,00 torta pic",
  "edited": "", "messageTimestamp": 1789861845000 }

// the edit — new messageid, new event
{ "messageid": "3AA7FE709C07B8266BA8", "text": "22,00 torta pix",
  "edited": "3A40A04655D8BD2F9164", "messageTimestamp": 1789861852000 }
```

**Gotcha — dedupe-by-`messageid` is structurally blind to edits.** The standard
inbound dedupe (see Important Notes below, on deduping the `fromMe` echo) keys
off `message.messageid`/`message.id`; an edit has a *different* id, so it sails
straight through and looks like a completely new message. Any handler with a
side effect — create a record, book an expense, open a ticket, reply to the
user — fires **twice** when someone fixes a typo. WhatsApp allows editing for
roughly 15 minutes, so the edit can land long after the original was processed
*and* answered. To handle it: branch on `edited !== ""` before your normal
new-message path, resolve the original by its bare id, and update-in-place
instead of inserting.

The OpenAPI `Message` schema does carry `edited`, but describes it as
"Histórico de edições da mensagem" — production shows it is not a history, just
the single original `messageid`.

Scope of this evidence: the observed pair was one edit on one chat; it does not
establish whether `fromMe: true` (edits made from the linked phone or via
`POST /message/edit`) behaves identically. `POST /message/edit` is documented to
generate a new id for the edited message too, which is consistent — but verify
the direction you actually depend on.

**The events list above is the short set.** `uazapi-openapi.json` documents
more, notably `messages_update` (fired for deletes and status changes) plus
`history`, `newsletter_messages`, `call`, `contacts`, `groups`, `labels`,
`chats`, `chat_labels`, `blocks`, `sender`. An inbound edit arrives on
`messages`, not `messages_update` — but if you subscribe only to `messages`
you will miss delete/status updates entirely.

---

## Bulk Sending (Sender)

### POST /sender/simple

**Request body:**
| Field | Type | Required |
|-------|------|----------|
| `numbers` | string[] | yes |
| `message` | object | yes — same structure as `/send/*` body |
| `name` | string | no — job name |

**Response:** `{ id: str }` — job ID for tracking

The `message` object uses `type` as the discriminator: `"text"`, `"image"`, `"video"`, etc., with the same fields as the corresponding `/send/*` endpoint.

| Method | Endpoint | Body |
|--------|----------|------|
| POST | `/sender/advanced` | Full campaign config — use `uazapi search-docs "sender advanced"` for spec |
| POST | `/sender/listmessages` | `{ id: str, limit?: int, offset?: int }` |
| GET | `/sender/listfolders` | — list jobs |
| DELETE | `/sender/clearall` | — remove all jobs |
| POST | `/sender/cleardone` | — remove completed jobs |

---

## Newsletter (Channels)

| Method | Endpoint | Body |
|--------|----------|------|
| GET | `/newsletter/list` | — |
| POST | `/newsletter/info` | `{ newsletterJid: str }` |
| POST | `/newsletter/create` | `{ name: str, description?: str }` — **Response:** `{ newsletterJid: str }` |
| POST | `/newsletter/delete` | `{ newsletterJid: str }` |
| POST | `/newsletter/follow` | `{ newsletterJid: str }` |
| POST | `/newsletter/unfollow` | `{ newsletterJid: str }` |
| POST | `/newsletter/mute` | `{ newsletterJid: str }` |
| POST | `/newsletter/unmute` | `{ newsletterJid: str }` |
| POST | `/newsletter/messages` | `{ newsletterJid: str, count?: int }` |
| POST | `/newsletter/search` | `{ query: str }` |
| POST | `/newsletter/name` | `{ newsletterJid: str, name: str }` |
| POST | `/newsletter/description` | `{ newsletterJid: str, description: str }` |
| POST | `/newsletter/picture` | `{ newsletterJid: str, image: str }` |

---

## Business / Catalog

| Method | Endpoint | Body |
|--------|----------|------|
| POST | `/business/get/profile` | `{ number?: str }` — omit for own profile |
| POST | `/business/update/profile` | `{ description?, address?, email?, website?, category? }` |
| GET | `/business/get/categories` | — list available categories |
| POST | `/business/catalog/list` | `{ number?: str, limit?: int, offset?: int }` |
| POST | `/business/catalog/info` | `{ productId: str, number?: str }` |
| POST | `/business/catalog/hide` | `{ productIds: [str] }` |
| POST | `/business/catalog/show` | `{ productIds: [str] }` |
| POST | `/business/catalog/delete` | `{ productIds: [str] }` |

---

## Profile

| Method | Endpoint | Body |
|--------|----------|------|
| POST | `/profile/image` | `{ image: str }` — URL or base64 |
| POST | `/profile/name` | `{ name: str }` |

---

## Labels

| Method | Endpoint | Body |
|--------|----------|------|
| GET | `/labels` | — |
| POST | `/label/edit` | `{ name: str, color?: int, id?: str }` — omit `id` to create; include to update |

---

## API v2 (per inbox)

Same server and same token as v1 (`https://{subdomain}.uazapi.com`). The
official v2 docs are published as **"Orkesio API"**: guide
`https://docs.orkesio.com/llms.txt`, contract
`https://docs.orkesio.com/openapi-bundled.json` (v1 contract:
`https://docs.uazapi.com/openapi-bundled.json`). Both are 3.1.8 and are the
specs bundled with the CLI (`npm run update-specs` refreshes them).

### Authentication

```
token: <instance_token>     ← the same token as v1
inboxid: <inbox_id>         ← required on every inbox route (send, search, webhooks, connect)
Content-Type: application/json
```

- **Missing `inboxid`** → `400 {"error":"invalid_request","field":"inboxid","inboxes":[{inbox_id, account, name, channel}], ...}`. The error itself lists the inboxes the token opens, so it is a quick way to find the id.
- `GET /access/me` (only `token`) → `{ id, name, principal, level, inbox_id, inboxes }`. This is the documented way to discover the inbox id.
- The inbox id is the same value v1 shows as the instance id (e.g. `/status` → `checked_instance.id`).
- Admin routes (`/inbox/create`, `/inbox/all`, `/admin/*`) use `admintoken`.
- Never `Authorization: Bearer` → `401`.

### Conventions that changed from v1

- Fields are `snake_case`. The destination is `to` / `chat_id`, not `number`. Either takes a bare number with country code, a JID, a LID, a group or a channel.
- Errors are always `{error, message}` with stable codes: `invalid_request`, `unauthorized`, `unsupported_for_channel`, `disconnected` (503), `rate_limited` (429), `send_failed`.
- Bodies reject unknown fields: `400 corpo inválido: json: unknown field "x"`. Sending a v1 field name (`number`, `presence`, `delay`) to a v2 route fails loudly instead of being ignored.
- `POST /messages` is one route for every message type (`type` + that type's fields loose in the body). On WhatsApp Web it is **queued by default**: the reply comes back at once with `status: "queued"`. Delivery and failure arrive later in the `message.status` event. Send `"options": {"async": false}` to wait for the send.

### POST /chats/presence — "digitando…" / "gravando áudio…"

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `chat_id` | string | yes | `chat.id` or just the number with country code; groups by their id |
| `state` | enum | yes | `typing` · `recording` · `paused` |
| `duration_ms` | integer | no | 1–300000. Omitted or above the max = 5 minutes |

**Response:** `202` with no body.

Behavior:
- The server **renews the indicator itself** every 12–18 s until `duration_ms` runs out, so the caller needs no keepalive loop.
- It stops early when the inbox sends a message in that chat, or on `state: paused`.
- A new request in the same chat replaces the previous one.
- One call when work starts is enough. Send `paused` only if the work ends **without** a reply.
- v1 equivalent: `POST /message/presence` `{number, presence: composing|recording|paused, delay}`. There, `composing` → `typing` and `delay` → `duration_ms`.

### v1 → v2 route map

Generated from the `x-uazapi.routes` field of the v2 contract. Run `uazapi search-docs "<v1 route>"` to see both sides and the list of changes.

| v1 | v2 | operationId |
|----|----|-------------|
| `POST /chat/avatar` | `GET /chats/{chat_id}/picture` | getChatPicture |
| `POST /chat/block` | `PUT /blocks` | blockContact |
| `POST /chat/block` | `DELETE /blocks/{contact_id}` | unblockContact |
| `GET /chat/blocklist` | `GET /blocks` | listBlocks |
| `POST /chat/check` | `POST /numbers/check` | checkNumbers |
| `POST /chat/delete` | `DELETE /chats/{chat_id}` | deleteChat |
| `POST /chat/details`, `POST /chat/notes` | `GET /chats/{chat_id}` | getChat |
| `POST /chat/details` | `GET /leads/{lead_id}` | getLead |
| `POST /chat/editLead`, `POST /chat/archive`, `POST /chat/pin`, `POST /chat/mute` … | `PATCH /chats` | updateChat |
| `POST /chat/editLead` | `PATCH /leads` | updateLead |
| `POST /chat/find` | `GET /chats` | listChats |
| `POST /chat/find` | `GET /leads` | listLeads |
| `POST /chat/notes/refresh` | `POST /chats/notes/refresh` | refreshChatNotes |
| `GET /chat/totalcount` | `GET /chats/count` | countChats |
| `POST /group/info`, `GET /group/invitelink/{groupJID}` | `GET /groups/{group_id}` | getGroup |
| `GET /group/list`, `POST /group/list` | `GET /groups` | listGroups |
| `POST /instance/connect` | `POST /inbox/connect` | connectMyInbox |
| `GET /instance/status` | `GET /inbox/status` | getMyInbox |
| `GET /instance/status` | `GET /leads/fields` | getLeadFields |
| `GET /message/activity` | `GET /messages/activity` | getMessageActivity |
| `GET /message/async` | `GET /messages/queue` | getSendQueue |
| `DELETE /message/async` | `DELETE /messages/queue` | clearSendQueue |
| `POST /message/delete` | `DELETE /messages/{message_id}` | deleteMessage |
| `POST /message/download` | `POST /messages/media` | downloadMessageMedia |
| `POST /message/edit` | `PATCH /messages` | editMessage |
| `POST /message/find` | `GET /messages` | listMessages |
| `POST /message/find` | `GET /status-posts` | listStatusPosts |
| `POST /message/history-sync` | `POST /chats/history-sync` | requestChatHistory |
| `POST /message/markread` | `POST /messages/read` | markMessagesRead |
| `POST /message/payment/status` | `PATCH /messages/payment` | updatePaymentStatus |
| `POST /message/pin` | `POST /messages/pin` | pinMessage |
| `POST /message/presence` | `POST /chats/presence` | sendChatPresence |
| `POST /message/react` | `POST /messages/reactions` | reactToMessage |
| `POST /message/reload` | `POST /messages/reload` | reloadMessage |
| `POST /message/status` | `GET /messages/{message_id}/receipts` | getMessageReceipts |
| `POST /send/status` | `POST /status-posts` | postStatus |
| `POST /send/text`, `POST /send/media`, `POST /send/location`, `POST /send/contact` … | `POST /messages` | sendMessage |
| `GET /webhook` | `GET /webhooks` | listWebhooks |
| `POST /webhook (action: add)` | `POST /webhooks` | createWebhook |
| `POST /webhook (action: delete)` | `DELETE /webhooks/{webhook_id}` | deleteWebhook |
| `POST /webhook (action: update)` | `PATCH /webhooks` | updateWebhook |
| `GET /webhook/errors` | `GET /webhooks/{webhook_id}/failures` | listWebhookFailures |
| `POST /webhook/resend` | `POST /webhooks/resends` | resendWebhookFailures |

---

## HTTP Status Codes

| Code | Meaning |
|------|---------|
| `200` | Success |
| `400` | Invalid request body |
| `401` | Invalid or missing token |
| `404` | Resource not found |
| `429` | Instance limit reached |
| `500` | Internal server error |

---

## Important Notes

- `number` fields: **digits only** — never `+`, spaces, or dashes
- The `id` field in message responses is the **full** `owner:messageid` format — required for reply (`replyid`), react, delete, edit, pin
- `delay` (ms) on send endpoints simulates typing — improves deliverability and naturalness
- `async: true` queues the send — check queue with `GET /message/async`
- Before bulk campaigns: check `/instance/wa_messages_limits` — `provider_code: 463` = WhatsApp-level cap hit
- `/sender/advanced` supports full campaign config (per-message delays, variables, scheduling) — run `uazapi search-docs "sender advanced" --pretty` for the complete spec
- Audio transcription: `POST /message/download` with `transcribe: true` requires `openai_apikey`
- `POST /message/download` returns the file content in a field named **`base64Data`**, not `base64`. Reading `response.base64` silently returns `undefined` on every call, which reads as "download always fails" — confirmed against a real production integration where this was the entire bug behind "can't play received audio"
- Voice notes (`ptt`/`audio` messages): `generate_mp3` defaults to `true` server-side (mp3 out), but pass it explicitly if a caller elsewhere in your stack might flip it — raw `ogg/opus` has no decoder in Safari/iOS/WebKit `<audio>`, so a web player would show `0:00 / 0:00` and refuse to play
- **`fromMe` webhook events (message sent from the linked phone/app itself, not via the API): `sender`/`sender_pn` identify the WhatsApp account owner (whoever sent it), NOT the other party in the chat.** The conversation partner is only available via `message.chatid` / `chat.phone`. Resolving "who is this message with" using `sender_pn` (the normally-correct field for inbound messages) silently attaches every app-sent message to the account owner's own contact/conversation instead of the real recipient — confirmed against a real integration where messages sent from the phone app all landed in a "chat with myself" thread instead of the actual contact. When building any inbound-message handler: branch the phone/JID resolution on `fromMe` — use `chatid`/`chat.phone` when true, `sender_pn`/`sender` when false.
- Webhooks fire for **both** directions: a message sent through your own API call to `/send/*` also arrives back through the webhook as a `fromMe: true` event (an echo), in addition to messages actually typed into the linked phone's WhatsApp app. If you already record the message when your code calls `/send/*`, dedupe the `fromMe` webhook echo against it — `message.messageid`/`message.id` matches the `id` your `/send/*` call got back in its response. There's no dedicated event field to tell "echo of my own API send" apart from "sent from the phone app"; both look identical (`fromMe: true`) and only the dedupe-by-id (or absence thereof) distinguishes them. **Note the limit of this dedupe: it cannot detect an edited message**, which arrives as a new event with a new id — check `message.edited` as well, see the Webhook section's "Message edit (inbound)" note.
- **The JID(LID)-vs-PN field duality is systemic across the whole API, not just messages.** Confirmed on both the messages webhook (`sender`/`sender_pn`) and `/group/info` (`OwnerJID`/`OwnerPN`, `Participants[].JID`/`PhoneNumber`) — WhatsApp's LID privacy rollout means any field literally named `JID` (or ending in `JID` without a `PN` counterpart) may be a non-dialable LID (`...@lid`), not a phone number. Whenever you need an actual phone number — to look up a user in your own DB, to call `/chat/check`, or to send a DM — use the sibling field ending in `PN`/`PhoneNumber`, never the raw `JID`. Assume any new endpoint returning identity info follows the same pattern until proven otherwise.
- **`/group/*` and invite-code request bodies use lowercase `groupjid`/`invitecode`**, not the `groupJid`/`inviteCode` casing you'd guess from the rest of the API (confirmed against the OpenAPI schema for every group/invite endpoint). The backend looks like a Go service and case-insensitive JSON unmarshaling may paper over the mismatch, but don't rely on that — use the documented lowercase key.

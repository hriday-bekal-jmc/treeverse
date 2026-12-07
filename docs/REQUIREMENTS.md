# TreeVerse — Interactive Christmas Tree
## Product requirements, architecture and coding-agent implementation specification

Version: 1.0 | Date: 2026-12-07 | Status: proposed implementation baseline

**Purpose:** Build a delightful, fast, mobile-first web experience around a digital 3D scan of a physical Christmas tree. Visitors scan a QR code, explore the tree, hang virtual ornaments and wishes, open Advent gifts, play challenges, earn collectibles, and see the community's contributions in real time. The deployed application must preserve all meaningful data across page reloads, devices (for permanent accounts), server restarts, and Vercel deployments.

**Instructions to coding agents:** Treat MUST as required, SHOULD as recommended and MAY as optional. Implement in the phase order in section 17. Do not fabricate a production tree scan or claim an integration works before testing it. Start with a procedural placeholder tree and clearly mark demo data. Build real persistence and authorization before interactive feature expansion. Use this specification as the source of truth; document any deviations in `docs/decisions/`.

## 1. Product scope and assumptions

- Working name: TreeVerse. All naming, copy, dates, and event settings should be configurable.
- Primary audience: an office Christmas event; assume 30–100 participants, design for 200 enrolled users and test 50 simultaneous visitors as an initial engineering target, not a capacity guarantee.
- Physical tree is already available or will be scanned by the team. The app has no dependency on physical sensors, smart lights or IoT.
- One shared event and tree for launch, with a data model that supports additional yearly events and trees. Use one organization-approved deployment.
- English and Japanese UI; user-generated text remains in its original language. Use Asia/Tokyo as default event time zone. Store UTC timestamps in the database.
- Initial launch season: December 2026. Default Advent experience: December 1–25, including Christmas Day, previous days accessible on launch. An optional 12-day mode (December 14–25) is supported by seed configuration. Do not hard-code today's date or year in gameplay.
- Must support mobile Safari/Chrome, current desktop browsers and keyboard input. No installation or app-store submission.
- Private office event by default: invitation code or approved email membership. A QR code is a discovery mechanism, not authorization. Public read-only sharing, photo uploads and AR are optional and subject to approval.
- No paid AI API is required. No cryptocurrency, real-money prizes, or real-time multiplayer physics in MVP. Do not implement employee monitoring or collect unnecessary identifying information.

### Success criteria

A first-time visitor can open the QR link, see a poster immediately, sign in or join, interact with the tree and publish their first wish in under one minute under ordinary network conditions. A second device sees approved new ornaments without reloading. Refresh and redeploy preserve gifts, points, wishes and account data. Users on unsupported or slow devices can complete the same core interactions through an accessible 2D list.

## 2. Feature priorities

| ID | Feature | Priority | Completion condition |
|---|---|---|---|
| F01 | QR landing and event membership | P0 | Valid members can join; unauthorized viewers cannot read event data |
| F02 | 3D scan viewer and placeholder | P0 | Orbit, pinch zoom, reset; loading/error/2D fallback |
| F03 | Virtual ornaments and Christmas wishes | P0 | Place, inspect, edit own wish, remove own ornament; durable database |
| F04 | Real-time shared tree | P0 | Authorized members receive committed changes; reconnect recovers missed changes |
| F05 | Advent calendar | P0 | Server-clock unlocks, prior days available, idempotent claiming |
| F06 | Daily riddles/trivia/hidden objects | P0 | Server validates completion and awards points once |
| F07 | Profiles and progress | P0 | Personal history, points and earned inventory persist |
| F08 | Admin moderation and event controls | P0 | Manage event, calendar, model, reported content, export and archive |
| F09 | Responsive festive UI and accessibility | P0 | Reduced motion, Japanese/English, touch and keyboard, no forced audio |
| F10 | Leaderboard and badges | P1 | Opt-in ranking and reliable scores |
| F11 | Connected Christmas mystery storyline | P1 | Clues unlock through calendar and final deduction has one official reward |
| F12 | Snow, light shows, day/night and music | P1 | Local effects settings, opt-in sound, adaptive graphics |
| F13 | Personal decoration sandbox | P1 | Save separate tree layout, no modification of communal tree |
| F14 | Memory game, snowball game, snowman | P1 | Small reusable game modules; casual client-only games cannot award trusted competitive points |
| F15 | Photo ornaments, digital card export | P2 | Safe upload, consent, moderation, authorized sharing |
| F16 | AR, animated Santa, Secret Santa, push reminders | P2 | Separate optional modules; no blocking MVP dependencies |

P0 = launch must-have. P1 = enhancement after stable core. P2 = optional; do not implement at expense of reliability. Secret Santa is separate from Advent and must not publicly expose assignments.

## 3. Architecture and stack

```mermaid
flowchart TD
  B[Browser / QR entry] --> V[Vercel CDN + Next.js]
  B --> W[React Three Fiber WebGL scene]
  W --> A[Authorized 3D asset download]
  V --> R[Next.js route handlers / server rendering]
  R --> U[Supabase Auth]
  R --> D[(Supabase PostgreSQL + RLS + transactional RPC)]
  B --> U
  B --> S[Supabase private Realtime channel]
  D --> S
  B --> A
  A --> O[Supabase Storage]
  R --> O
```

Use Next.js App Router + TypeScript as one deployable application. Use React, Tailwind CSS, shadcn/ui/Radix primitives, Motion, and next-intl. Use Three.js + @react-three/fiber + @react-three/drei, optional @react-three/postprocessing. Zustand owns only local viewer and interaction state; TanStack Query owns remote snapshots and mutations. Use Zod for request/config validation. Use Supabase Auth, PostgreSQL, Storage and Realtime. Use @supabase/supabase-js and @supabase/ssr for browser/server session handling. Audio uses Web Audio or Howler, loaded on demand. Tests: Vitest, Testing Library, Playwright and SQL/RLS integration tests. Package manager pnpm, lockfile checked in. Pin mutually compatible stable Next/React/R3F/Three versions after checking peer dependencies; do not assume all latest major versions are compatible. Use currently supported Node LTS compatible with Vercel and dependencies. No separate Flask service, Redis or custom WebSocket server needed at launch.

**Deployment ownership:** Vercel hosts the app, static code and stateless functions. Supabase owns durable state independently. Never persist writes in a function's filesystem, module globals, React state, or localStorage alone. Never run a permanently connected WebSocket server inside a Vercel function. Browser connects directly to Supabase Realtime with its session JWT. API routes verify identity and membership, use caller-scoped DB access and transactional functions. Next's authenticated responses must be dynamic/private, not shared CDN cached. Public immutable JS and approved versioned assets may be cached. No sensitive config in a `NEXT_PUBLIC_` variable.

Choose Supabase Tokyo (`ap-northeast-1`) when approved, and a nearby supported Vercel Functions region (Tokyo `hnd1` if available for chosen plan/runtime). Confirm provider region, account plan, residency requirements and company approval before real data ingestion. A company event may not qualify for Vercel Hobby, which is restricted to personal non-commercial use; use company-approved Pro or equivalent where needed. Hosting quotas and pricing must be checked at provisioning.

## 4. User experience and information architecture

### 4.1 Routes

| URL | Purpose |
|---|---|
| `/` | branded landing, event lookup, poster, join CTA |
| `/e/[slug]` | main event experience; tree viewer and activity summary |
| `/e/[slug]/calendar` | Advent grid and day detail modal |
| `/e/[slug]/wishes` | accessible searchable/paginated wall of approved wishes |
| `/e/[slug]/play/[challengeId]` | dynamically loaded challenge |
| `/e/[slug]/leaderboard` | opted-in rankings, own score and badges |
| `/e/[slug]/me` | profile, earned ornaments, opened days, settings, privacy actions |
| `/e/[slug]/sandbox` | optional personal tree layout |
| `/e/[slug]/admin` | role-protected dashboard |
| `/auth/callback` | approved login callback |

### 4.2 Visual system

Warm, elegant Christmas scene: dark evergreen/night background, amber warm lights, cream typography, cranberry red accent. Tree is the hero; use glass-like overlays sparingly to maintain contrast. Mobile layout has full-width viewer, compact top bar, bottom navigation (Tree, Gifts, Wishes, Me), and contextual bottom sheets. Desktop has tree center, Advent side panel, and activity/wish drawer. Never place critical controls only inside the canvas. Show count of ornaments, days opened, countdown and latest approved wishes; no excessive panels or unnecessary parallax. Add gentle gift-opening transitions, ornament arrival animation, optional snow and finale. Every effect has reduced-motion equivalent and can be disabled.

### 4.3 First-time flow

1. Scan stable QR URL; show HTML poster and event intro without downloading huge assets first.
2. Ask for event membership only if needed. Use approved OAuth/email OTP for permanent identity, or invite-gated guest mode if enabled. Explicitly distinguish guest limitations.
3. Set nickname (2–24 grapheme clusters), locale and consent; leaderboard opt-in defaults off.
4. Load low-quality model asynchronously; show real progress where known, reset button and 2D fallback. Explain drag/pinch and selection once.
5. Suggest two actions: hang a wish, open today's present. Display optimistic interaction only when reversible; distinguish saving, pending moderation and confirmed states.
6. Returning users resume session, restore local display settings, and fetch shared tree plus personal state. Do not replay onboarding on every visit.

## 5. Authentication, membership and privacy

Supabase Auth issues identity; never trust a name, role, user ID or score passed from client. Permanent sign-in uses organization-approved OAuth (e.g. Google if authorized) or email OTP/magic link. An approved SMTP provider and redirect allowlist are needed for reliable real-world email login; test actual delivery. Do not require an employee directory integration. A display name is not a credential. Supabase anonymous sign-in MAY be enabled for frictionless guests, with CAPTCHA, rate limits and a shared event invite; browser session survives normal reloads, not clearing browser data or using another device. Offer upgrade/linking to permanent identity before sign-out; test linking conflicts, never merge data based solely on same display name.

Join endpoint: validate user, event status, invite token hash or approved email membership server-side, rate-limit attempts, create membership atomically, and return authorized event. Prefer random high-entropy invite links with expiry and optional use limit; never include raw invite secrets in logs or store them plaintext. Revoke/regenerate leaked invitations. QR code does not need contain secret if event link leads to sign-in. Prevent prefetch/log leakage of invite URL; exchange token then redirect to clean URL. Roles: `member`, `moderator`, `admin`, with authority from membership table (not editable profile or browser). Admin bootstrap is manual SQL for an explicitly approved existing auth UUID. Additional admin grants restricted and audited. Public read-only access optional; no public event content by default. A pending user's content is visible only to owner and authorized moderators.

Privacy: collect only necessary display name, auth ID, progress and content; do not expose auth email to others. Do not upload an office scan until workspace backgrounds, documents, faces, screens and audio are removed and company policy permits storage. User photo upload is opt-in; do not accept faces of others without permission. Define retention with event owner; proposed default archive Jan 15 then delete personal data 90 days after archive unless approved otherwise. Explain how to delete own data; authenticated deletion must remove or anonymize related records and media according to policy. User can hide their leaderboard identity. Do not publish employee emails, real names unless voluntarily entered, or exact individual activity histories. Use anonymized aggregate counts for admin analytics. No tracking scripts by default. Log redacted IDs and errors, not wish content, invite codes, tokens, answer keys or emails.

## 6. Physical scan and 3D asset pipeline

### 6.1 Capture

Photogrammetry is difficult for foliage, glitter, white cotton, glossy baubles and tiny branches. Lock camera exposure/focus when possible. Place tree in diffuse, consistent light; turn off blinking LEDs, avoid movement and changing shadows. Capture 80–200 overlapping photos as a starting target, around 3 height rings with approximately 70–80% overlap; add close-ups of confusing details. Capture full base/top and a scale reference; do not include office background. Use an approved phone scanning application that can export a mesh with textures, or desktop photogrammetry. Scanning tool choice depends on device, export licensing and privacy terms; no assumption that export is free. Test small trial first.

### 6.2 Process offline, not on Vercel

1. Reconstruct mesh and textures. Crop background, remove stray polygons, fill obvious holes, correct geometry/orientation in Blender. Preserve tree silhouette and texture quality.
2. Set Y-up, meter-based scale, ground center at (0,0,0), +Z as front. Record tree height and bounds. Freeze transforms. Export named node `tree_root` and use stable model version IDs.
3. Create simplified `placement_proxy` mesh for picking; separate render mesh from proxy. Use a conical proxy or handmade branch sockets when scanned geometry is poor. Do not attempt automatic editable ornament segmentation from a baked scan; physical decorations are immutable texture/geometry, digital ornaments are independent objects.
4. Create low and high LOD GLBs. Starting mobile budget: 30k–80k triangles, 1–4 draw-call-friendly materials, 1024/2048 textures, 3–6 MB transfer goal. High-quality desktop goal: 100k–200k triangles, 8–15 MB. These are targets to tune after profiling, not guarantees. Use meshopt or Draco compression, KTX2/Basis texture compression where supported; test matching decoder paths and MIME/CORS. Prefer meshopt for fast decoding if it works in the pipeline; do not double-compress unnecessarily.
5. Create poster.webp, 2D fallback image and optional turntable preview. Precompute attachment anchor manifest with stable IDs, positions, normals, allowed ornament sizes, front/back region, version and reserved points for gifts/clues. 100–200 sockets is a sensible initial target. Validate anchors visually.
6. Upload to immutable versioned storage paths: `events/{eventId}/trees/{modelVersion}/low.glb`, `high.glb`, `poster.webp`, `anchors.json`, `proxy.glb`. Store SHA-256 checksum, byte count, bounds and metadata. Use admin-only uploads; use direct/resumable uploads for large assets, not a Vercel API file-body proxy. Validate before publish; rollback by changing active version pointer.
7. Existing ornaments refer to stable anchors in their model version. When replacing model, require an explicit mapping old->new anchors and a dry-run report; unmapped ornaments become unplaced inventory, never silently disappear. Keep prior assets until migration and backup verified.

If photogrammetry fails, use the procedural tree with scanned photographs as reference, or a simplified manually built mesh. A Gaussian splat MAY be a later alternate visual mode, not the default: it needs specialized rendering and a separate picking proxy, and editing/collision are less straightforward. Do not make it a launch dependency.

### 6.3 Viewer implementation

Lazy-load `Canvas` client-only (no WebGL during SSR). Use Suspense and error boundary, show poster and HTML controls before canvas is ready. Use OrbitControls with damping, no ground penetration, bounded zoom, sensible target at mid-height, pan limited or disabled. Single touch rotate, two-touch pinch zoom, tap selects (threshold distinguish drag from tap). Reset camera and optional focus-to-ornament. Use pointer raycast against proxy, world-to-tree-local conversion, nearest compatible available anchor. Hover/selection uses outline or subtle emissive highlight. Keyboard alternative offers anchor list by region and an accessible placement button.

Rendering: baked tree + virtual geometry, 1 ambient/hemisphere light and one directional light; avoid real shadow maps on low tier. Use instanced ornaments grouped by geometry/material where helpful; shared resources, not one unique mesh/texture per person. Use emissive LED dots and optional bloom rather than dozens of point lights. Show a capped number of decorative particles using GPU-friendly points/instancing. Use `frameloop='demand'` for static scenes with invalidation on interaction; switch to continuous only during necessary animation. No React setState every frame; use refs/useFrame for visual animation. Pause when tab hidden, dispose GPU resources on teardown, avoid recreating materials per render. Low-power tier disables bloom, complex shadows and high LOD; cap DPR around 1–1.5 mobile and 2 desktop, use adaptive DPR and honor reduced motion. Recovery from WebGL context loss offers reload or 2D fallback. Respect browser audio autoplay restrictions; music starts only after explicit user gesture. Use original or licensed tracks and assets.

## 7. Interactive features and rules

### 7.1 Collaborative ornament editor

Choose unlocked catalog ornament (free starter set available), select color from allowlist, optionally enter wish (max 240 grapheme clusters) and preview. Drag/click on tree or use accessible anchor picker. Show snap ghost and available anchor indicator. On confirmation send `eventId`, `catalogId`, `anchorId`, optional allowed `color`, wish text and a UUID idempotency key. Server validates session, member, event writable status, inventory entitlement, catalog constraints, active model version and anchor. A single transaction inserts ornament, optionally wish, consumes entitlement if finite and adds unique award if applicable. No arbitrary client-supplied transform or point value in communal mode. Each anchor holds at most one active ornament. Collision handled by DB unique index; losing request gets 409 and refreshed alternatives. Default maximum five active communal ornaments/member (configurable). Keep initial one starter ornament available without points. Place automatically in an available anchor if user requests. If wish is pending moderation, ornament is a neutral decoration or hidden according to event policy; content never sent to other members before approval. Owner edits/deletes own contribution; edits are versioned with optimistic concurrency. Moderators can hide/remove any violating contribution with reason. Never let other users drag someone else's ornament. Remove releases anchor; earned points are not farmable by repeatedly removing/replacing. Cosmetic sandbox is independent and can allow free transforms bounded to tree geometry.

### 7.2 Wish wall and interactions

Tap an ornament to focus and open a panel: allowed display name, message, emoji reaction count and report action. HTML wish list equivalent supports pagination and filtering by approved catalog type, date and display name. Use plain text (no user HTML). Allowed reactions: heart, star, snowflake; unique `(wish_id,user_id,reaction_type)` or one reaction/user by config. Add/remove idempotently; count with aggregate query, not editable counter. Rate limit wish/ornament writes. Reports store reporter, target, reason enum, optional note; moderators only see report queue. Personal deletion takes effect immediately; pending/removed content not included in broadcast payload. Use multilingual human moderation; automated word filter is optional and must not be sole decision-maker.

### 7.3 Advent calendar and present animation

Show 25 numbered gifts or a configured subset. Tree contains gift hotspots or decorative presents; HTML grid always available. Each day states `locked`, `available`, `opened`, or `completed`. Server returns `serverNow`, `unlockAt`, `closesAt`, status and teaser; locked content and answers never shipped to browser bundle or API before unlock. Determine date from event timezone (Asia/Tokyo default), store each `unlock_at` as timestamptz. December 7 launch: days 1–7 already available, no penalties for catch-up. A later day cannot open early by device clock change, URL guessing or changing locale. At midnight update client countdown using server-time offset, re-fetch; no cron needed. Day contents may include reveal animation, clue, quiz, mini-game, badge or cosmetic. On open, transaction checks server time and membership, inserts unique `(event_id,user_id,day_id)` claim and +10 point award if configured; returns exact opened content plus personal state. Retry or multi-tab open returns existing receipt, never duplicates reward. Completed challenge tracked separately; opening doesn't imply solved. Existing days remain available until event archive or explicit close; finale reveal server-gated. Admin can preview future content via distinct authorized route without granting points. Admin edits published days only with audit; avoid breaking past claims by versioning content.

### 7.4 Calendar content plan

| Day | Content | Implementation / reward |
|---|---|---|
| 1 | Welcome light-up | camera reveal + starter ornament |
| 2 | Christmas riddle | multiple choice, server answer |
| 3 | Snowstorm | unlock local snowfall theme |
| 4 | Find Santa | select hidden hotspot, challenge completion |
| 5 | Music trivia | licensed/original sound or text quiz |
| 6 | Compliment | optional moderated wish prompt |
| 7 | Mystery gift | deterministic server-assigned cosmetic |
| 8 | Memory match | local game, cosmetic completion |
| 9 | Reindeer arrival | lightweight animated scene |
| 10 | Festive postcard | local export, no photo upload needed |
| 11 | Snowman builder | local customisation + save optional |
| 12 | Global Christmas quiz | bilingual questions, verified answers |
| 13 | Ornament workshop | custom approved color palette |
| 14 | Snowball challenge | lightweight target game, casual score |
| 15 | Festive jokes | curated text content |
| 16 | Treasure hunt | 3–5 hidden hotspots |
| 17 | Cookie decoration | Canvas game, local customisation |
| 18 | Santa mailbox | curated replies; paid AI not required |
| 19 | Community highlights | opt-in ranks and approved wishes |
| 20 | Dancing Santa | optional compressed animation |
| 21 | Northern lights | unlock environment theme |
| 22 | Time capsule | private optional message or local export; explicit consent |
| 23 | Final mystery clue | puzzle unlocked at server time |
| 24 | Submit deduction | one official final answer, result later |
| 25 | Finale | star restored, community tree, confetti and recap |

Use `day_type` discriminated union + Zod schemas: `reveal`, `quiz`, `riddle`, `hunt`, `cosmetic`, `game`, `story`, `finale`. Separate public teaser from unlocked content and private answer key. Reuse components instead of writing 25 bespoke apps. All content text has en/ja variants; if missing, fallback to English. Curated jokes, trivia, audio, assets need licensing and office-appropriate review.

### 7.5 Connected mystery and challenge engine

Story: the Christmas star is missing. Days 4/7/12/16/23 reveal evidence; each evidence collectible is persistent and visible in personal clue book. Day 24 opens final deduction with a finite set of suspects; one official submission per user, no early answer leakage. Day 25 reveals culprit and restores a digital star. If physical star is baked into scan, use overlay story star and don't pretend to remove real geometry. Server stores challenge definitions (public options, private correct answer), attempts with max count/cooldown, completion record and reward. Challenge attempts are authenticated, time-gated, bounded; answer IDs use opaque values, not `correct=true`. Use server-generated nonce and server seed for games if practical. A browser-only game can be tampered with: local memory/snowball scores are fun, not trusted competitive points. For ranked games use server-verifiable deterministic event logs and enforce constraints; even that cannot eliminate automation, so avoid valuable prizes. Hunt validates allowed hotspot IDs and challenge state server-side but geometry cannot be made truly secret from determined clients. Keep competition casual and transparent. Include accessible list-based equivalent of visual hunts.

### 7.6 Rewards, progress and leaderboards

Points are append-only ledger entries, not editable client counters. Suggested: daily claim +10, quiz +20, hunt +30, final correct +100. First approved wish +10 once per event (avoid spam); no points for repeated opening/reactions. Each ledger source has deterministic unique award key. Reward grants and challenge completion run in same DB transaction. Unlock badges for first ornament, 5 opened days, all clues and finale. Cosmetic catalog has starter, earned, admin-only categories; entitlement records unique per user/catalog/source. Points display SUM ledger; materialize/aggregate only if profiling requires it. Leaderboard opt-in only, tie-break by same score same rank or documented deterministic rule, no email; show user's own rank separately. Record opened days, completed challenges, clues, inventory, and personal layout across reload/device for permanent sign-in. No mutable score in localStorage. If moderation removes content, keep award or add explicit compensating ledger entry with audit; don't delete historical score rows silently.

### 7.7 Optional features

- Day/night, snow, music, light color modes are per-device visual preferences, not global event writes. Admin-controlled show/finale is a separate durable event state. Use localStorage for non-sensitive settings only.
- Personal sandbox uses separate `layouts` table and schema-validated JSON of local transforms, capped 100 items, owner only, revision compare-and-swap. Never modify communal positions.
- AR: use compatible model-viewer/WebXR or native USDZ/GLB handoff when supported; capability detect and provide regular 3D fallback. No required AR dependencies.
- Shareable greeting card: render HTML/Canvas with approved tree image and user's own wish; export PNG locally, no public URL unless consent and policy permit. Do not include others' private wishes.
- Optional Secret Santa: separate opt-in participant table, admin closes roster, server generates valid permutation with no self matches, stores private assignments; each user reads only own assignment, no public reveal. Handle odd count (a cycle works) and participant withdrawal through explicit audited redraw. Do not promise secrecy from DB administrators. Do not implement if physical event already has a system.

## 8. Data model (PostgreSQL)

Use SQL migrations in `supabase/migrations`. All IDs UUID (generated server-side), timestamps `timestamptz default now()`. All event-owned records include event_id; composite FKs/unique keys enforce that children cannot reference another event. All user identifiers refer to `auth.users.id` with documented delete behavior. RLS mandatory on every exposed table. Below is the logical schema; generate actual migration and types, not an ORM-only model. Use check constraints, enum or checked text, and NOT NULL where appropriate. JSONB validated both at API and relevant DB functions; never allow arbitrary client JSON to bypass rules.

| Table | Main fields / constraints |
|---|---|
| `profiles` | user_id PK/FK, display_name, locale, created_at, updated_at; private account details excluded |
| `events` | id, unique slug, title_i18n, timezone, starts_at, ends_at, status (draft/live/archived), active_model_id nullable, settings JSONB, revision |
| `memberships` | event_id, user_id composite PK, role, status (active/suspended), public_alias, leaderboard_opt_in, joined_at |
| `invites` (private) | id, event_id, token_hash UNIQUE, expires_at, max_uses, uses, revoked_at |
| `tree_models` | id, event_id, version, low_path, high_path, poster_path, proxy_path, checksum, bounds JSONB, status, unique(event_id,version) |
| `anchors` | id, event_id, model_id, key, position float[3], normal float[3], capacity=1, size_class, enabled; unique(model_id,key) |
| `ornament_catalog` | id, event_id, key, asset_path or geometry_key, label_i18n, color_options JSONB, size, unlock_type, enabled |
| `ornament_entitlements` | event_id,user_id,catalog_id,source_key, granted_at; unique(event_id,user_id,catalog_id,source_key) |
| `ornaments` | id,event_id,model_id,anchor_id,catalog_id,user_id,color,status (active/removed/hidden),revision,created_at,updated_at; partial unique(event_id,model_id,anchor_id) WHERE status='active'; limit enforced transactionally |
| `wishes` | id,event_id,ornament_id nullable unique,user_id,body,status(pending/approved/rejected/removed),revision,created_at,updated_at,moderated_at |
| `reactions` | event_id,wish_id,user_id,type,created_at; unique(wish_id,user_id,type) |
| `reports` | id,event_id,wish_id,reporter_id,reason,note,status,reviewed_by,reviewed_at |
| `advent_days` | id,event_id,day_no,unlock_at,close_at nullable,type,teaser_i18n,content_version,enabled; unique(event_id,day_no) |
| `advent_content` (private) | day_id,version,content_i18n,payload JSONB,reward_config; PK(day_id,version) |
| `day_claims` | id,event_id,day_id,user_id,content_version,opened_at; unique(event_id,day_id,user_id) |
| `challenges` | id,event_id,day_id,type,public_config,unlock_at,close_at,max_attempts,reward_key,version |
| `challenge_secrets` (private) | challenge_id PK,answer_config,validation_config |
| `challenge_attempts` | id,event_id,challenge_id,user_id,idempotency_key,attempt_no,submitted_at,result; unique(challenge_id,user_id,idempotency_key), unique(challenge_id,user_id,attempt_no) |
| `challenge_completions` | event_id,challenge_id,user_id,completed_at,receipt_id; unique(event_id,challenge_id,user_id) |
| `point_ledger` | id,event_id,user_id,award_key,delta integer,source_type,source_id,created_at; unique(event_id,user_id,award_key) |
| `collectibles` | id,event_id,key,type,metadata_i18n,asset_path |
| `user_collectibles` | event_id,user_id,collectible_id,earned_at; unique(event_id,user_id,collectible_id) |
| `layouts` (optional) | id,event_id,user_id,model_id,name,layout JSONB,revision,updated_at |
| `media` (optional) | id,event_id,owner_id,storage_path,mime_type,byte_count,status,checksum,created_at |
| `mutation_receipts` | event_id,user_id,operation,key,payload_hash,result JSONB,created_at; unique(event_id,user_id,operation,key) |
| `audit_log` (private) | id,event_id,actor_id,action,target_type,target_id,redacted_metadata,created_at |

Add indexes: membership `(user_id,event_id,status)`; ornaments `(event_id,status,model_id)` and `(event_id,user_id)`; wishes `(event_id,status,created_at DESC,id)`; claims `(event_id,user_id)`; ledger `(event_id,user_id)`; challenge attempts `(challenge_id,user_id,submitted_at)`; audit `(event_id,created_at)`. Index FK columns used in joins/RLS. Use cursor pagination with timestamp+UUID. Prefer FK RESTRICT for event/model archival, explicit transactional purge for deletion; cascading user deletion only where intended. Never expose private answer tables through public API schema or realtime publication. Use a private schema for secrets, grants revoked from anon/authenticated. Views exposed to client must use security-invoker or tightly authorized RPC.

### 8.1 Authorization matrix and DB operations

| Resource | Anonymous visitor | Active member | Moderator | Admin |
|---|---|---|---|---|
| Event teaser | minimal safe metadata | read event | read | manage |
| Model + anchors | no private assets | read active | read | publish versions |
| Approved wishes/ornaments | none | read, mutate own via RPC | moderate | moderate/configure |
| Pending wish | none | own only | review | review |
| Claims/attempts/inventory | none | own | no other private history by default | aggregate only unless authorized |
| Leaderboard | none | opted-in display aliases | same | same/aggregate |
| Answer keys/invites | none | none | none | controlled server operations |
| Audit | none | none | scoped moderation if required | read |

Implement `is_active_member(event_id)`, `has_event_role(event_id,roles[])` helper functions using `auth.uid()` and fully qualified schema references. Avoid recursive RLS on memberships by carefully scoped private SECURITY DEFINER helper with fixed search_path, explicit grants and minimal result. No generic definer function accepts caller-supplied user ID for normal writes. Direct SELECT via RLS where appropriate; direct INSERT/UPDATE/DELETE denied on game, scores, claims, anchors and shared mutations. Only narrowly granted transactional RPC executes changes. Security definer functions set fixed empty/safe search_path, qualify names, check auth.uid, membership, event status, limits and object ownership themselves; revoke PUBLIC execute, grant needed roles only. If using service key for admin maintenance, keep it server-only and recheck role, never use it for ordinary client mutations. Test with actual anon and member JWTs, not just database owner.

### 8.2 Atomic transactions and idempotency

`place_ornament`, `edit_wish`, `remove_ornament`, `claim_advent_day`, `submit_challenge`, `set_reaction`, `join_event`, `moderate_wish`, `publish_model` are transactional database functions or equivalent controlled DB transactions. Each takes an idempotency key where retried writes matter, records canonical payload hash; same key+payload returns same result, same key+different payload returns conflict. Uniqueness constraints protect claim, reward, and occupancy even when two devices race. Serialize member limits/attempt count using row locks on relevant membership/challenge progress or advisory transaction lock, with consistent lock order. Never separate reward and claim into two HTTP writes. Validate revision for edits (409 if stale). Return canonical result, server timestamp and current revision. Include DB integration tests for concurrent calls.

## 9. API contract

Use JSON route handlers or server actions for typed mutations; route handlers recommended for explicit testable contracts. Standard response `{data, serverNow, requestId}` or `{error:{code,message,fieldErrors?},requestId}`. Do not return internal SQL details. 400 validation, 401 sign-in required, 403 forbidden, 404 invisible/missing, 409 conflict, 429 retry-after, 503 temporary dependency failure. Validate request with Zod; cap payload size. Check Origin/CSRF for cookie-auth mutations, same-origin API, secure cookies per supported SSR auth guidance. User identity derived from verified session.

| Method and path (`/api/v1`) | Contract |
|---|---|
| GET `/events/:slug/teaser` | safe title/poster, join rules; no private data |
| POST `/events/:slug/join` | invite/eligible identity -> membership |
| GET `/events/:id/bootstrap` | event settings, model manifest and authorized URLs, own profile, claims, inventory, serverNow; no answer keys |
| GET `/events/:id/ornaments?cursor=` | visible active snapshot with revisions, approved wish summaries |
| POST `/events/:id/ornaments` | catalogId, anchorId, color, wish?, idempotencyKey |
| PATCH `/events/:id/ornaments/:oid` | allowed fields, expectedRevision, key |
| DELETE `/events/:id/ornaments/:oid` | expectedRevision/key, owner or moderator |
| GET `/events/:id/wishes?cursor=` | paginated approved wishes, own pending separately |
| POST `/events/:id/wishes/:wid/reactions` | type, active boolean, key |
| POST `/events/:id/wishes/:wid/report` | reason, note, key |
| GET `/events/:id/calendar` | all day statuses and teasers, no locked content |
| POST `/events/:id/calendar/:day/open` | idempotencyKey -> unlocked content and claim receipt |
| GET `/events/:id/challenges/:cid` | unlocked public challenge config, attempts left |
| POST `/events/:id/challenges/:cid/submit` | answer/hotspot payload, key -> result and reward receipt |
| GET `/events/:id/me` | personal profile, inventory, ledger summary, progress |
| PATCH `/events/:id/me` | nickname, locale, leaderboard opt-in |
| GET `/events/:id/leaderboard?cursor=` | authorized opt-in aggregate rankings |
| POST `/events/:id/admin/model-upload` | validate admin, reserve immutable path and grant scoped upload |
| POST `/events/:id/admin/model-publish` | verify upload/manifest, mapping and publish |
| PATCH `/events/:id/admin/days/:day` | validate versioned schedule/content and audit |
| POST `/events/:id/admin/moderate` | target, action, reason, expectedRevision |
| GET `/events/:id/admin/export` | authorized redacted data export |

Optional endpoints for personal layouts, account deletion, Secret Santa and uploads; implement only when module is enabled. Asset URL signing endpoint rechecks membership and returns short-lived read URLs; refresh on 403 once then show error. Prefer one bootstrap request plus paginated ornaments, rather than 10 round trips. No locked content in static bundles, logs or caches. Use `Cache-Control: private, no-store` for auth/event data; public safe metadata cache only when appropriate.

## 10. Realtime and state recovery

Supabase Realtime private topic `event:{eventId}`. Authorize subscription through Realtime RLS membership check. Use database-triggered Broadcast after committed ornament/wish/aggregate changes (preferred); for small MVP Postgres Changes is acceptable with correct RLS/publication and no private tables. Broadcast only safe invalidations such as `{type:'ornament_changed',eventId,id,revision}`; never transmit pending or private wish bodies, answer keys, emails or scores of opted-out users. Clients invalidate/refetch authorized snapshot; optionally patch cache from validated public data. Batch bursts (~100–250 ms debounce), no event per pointer movement or particle update. Presence optional: aggregate online count only, no personal surveillance. Do not treat Realtime as durable storage. Subscribe, then fetch snapshot and reconcile buffered events; ignore duplicate/older revisions, refetch after reconnect, window focus and membership changes. For missed events/disconnect, full snapshot repair is acceptable at event scale. Refresh JWT and Realtime auth on session change; unsubscribe on logout, event change and unmount. Revoked membership stops DB access immediately; private channels may retain cached authorization until reauthorization, so broadcast opaque invalidations only and enforce authorization on every refetch. Poll fallback e.g. 30–60 seconds with visibility awareness and backoff. Optimistic mutations have temporary IDs and rollback on failure; no fake success. Disable duplicate submit while saving but rely on server idempotency for correctness.

## 11. Persistence and storage lifecycle

| Data | Source of truth | Local cache allowed? |
|---|---|---|
| Identity and sessions | Supabase Auth | SDK-managed session; SSR cookies as appropriate |
| Nickname, membership | Postgres | query cache, not authoritative |
| Shared tree placement, wishes, reactions | Postgres | TanStack Query snapshot |
| Advent claims, attempts, points, inventory | Postgres | display cache only |
| Tree meshes, textures, poster, audio | Supabase Storage or approved static asset paths | HTTP cache with versioned URLs |
| View preferences (snow/music/language) | localStorage or profile for synced locale | yes, non-sensitive |
| Unsaved personal drafts | memory or optional local draft | yes, clear on logout; avoid sensitive drafts |
| Active camera, animation state | Zustand/refs | ephemeral |

Private buckets `tree-assets`, `user-media`, optionally `event-exports`. Object keys use UUID/version, not original filenames or email. Authenticated direct reads through RLS or expiring signed URLs. Signed URLs are bearer links until expiry; keep short lifetime, no logs, no public cache of sensitive assets. Public bucket only for explicitly cleared non-sensitive poster/catalog models. Use direct storage upload, TUS resumable for >6MB assets; MIME allowlist, size caps, verify actual file signatures and trusted admin process. User media optional: JPEG/PNG/WebP, 2 MB limit after resizing, strip EXIF, reject SVG/HTML/executable formats, validate pixel count, process/verify before approved display. Use private pending objects then approved path. Delete orphan uploads on controlled cleanup, never delete referenced versions. Store files separately from relational metadata; never store base64 GLBs in SQL rows.

Vercel redeploy updates code; Supabase database and storage remain unchanged provided environment variables point to same production project. Deploy migrations deliberately before compatible app code. Never seed/reset production DB on each deployment. Preview builds connect only to development/staging database and bucket (or isolated approved branch). Permanent account signs in on another device and sees same user_id data. Guest cannot be recovered after clearing browser unless linked. Server restarts are irrelevant to durable state. Keep DB and storage backups separate: database dump does not necessarily back up actual object bytes; export object manifests and objects. Free Supabase lacks automatic backups and may pause for inactivity. Before launch and after event, take encrypted authorized export/backup, test restore to staging, and document recovery steps. Rollback app without destructive schema rollback; use additive migrations and versioned assets. If database unavailable, display read-only poster/cached non-sensitive content, clear unsaved status and retry; do not present stale claims as confirmed.

## 12. Performance, reliability and accessibility requirements

Targets (measure, do not claim achieved): initial HTML/poster usable in <=2.5s on representative mobile/4G; low LOD interactive <=5s target on 10 Mbps test connection, if asset budget allows; 30fps minimum target on midrange mobile and 60fps desktop when feasible; p95 ordinary API <=500 ms from Japan excluding cold starts; realtime updates visible <=2s typical; zero duplicate claims/awards under concurrency. Target Lighthouse mobile performance >=85 for landing (3D scene measured separately); accessibility >=90 plus manual testing. Keep initial compressed JS excluding lazy 3D <250KB target; tree assets loaded after intent where sensible. Measure with DevTools, Playwright, real iPhone/Android, throttled network and WebGL profiling. Optimize only based on measurements. Reduce resolution/LOD/particles automatically on sustained low FPS; avoid large uncompressed texture memory. Use Suspense, skeleton, proper error state, retry buttons, lazy load games and audio, prefetch next likely safe asset when idle, avoid autoplay, cancel obsolete fetches, keep UI responsive while parsing. Avoid background network loops when hidden. Limit concurrent downloads. No service worker for MVP; authenticated caching mistakes are worse than offline viewing. If added later, cache only explicitly approved public assets and clear per-user caches on logout.

Accessibility: WCAG 2.2 AA intent, 44px touch targets, visible focus, labeled buttons, meaningful alt/poster, semantic dialog/focus trap, keyboard navigation, textual fallback for all essential actions, contrast, no information conveyed only by color, respect `prefers-reduced-motion`, sound off by default, no flashing patterns, accessible live-region for saved/failed states (not every realtime event), captions/text alternatives for audio. Localize dates/numbers, use Japanese font fallback and avoid massive font downloads. Check text length and small viewport at 320px.

## 13. Security and operations

Threats: unauthorized event access, IDOR cross-event IDs, stored XSS in wishes, invite brute-force, replay/double awards, score forging, answer leakage, storage leakage, excessive uploads, stale admin privileges, denial of service, cache leaks. Mitigations: RLS + transactional checks, membership-scoped FKs, typed requests, plain text rendering, rate limit by authenticated user/event and IP where appropriate, CAPTCHA for anonymous sign-in, high-entropy hashed invites, immutable ledger, private schema, safe realtime, CSP with required storage/realtime connections only, HTTPS, secure cookies, no secrets in bundle, dependency audit, file validation, no public indexing (`noindex` is not authorization), explicit retention. Store rate limits in durable DB counters or approved managed rate limiter; function-memory limiter is insufficient. Starting limits: 5 joins/min per user/IP, 10 placements/min, 10 wishes/min, 30 reactions/min, challenge max attempts/config + cooldown; tune after use. Bound all queries, uploads and message lengths. Use role checks on server and database, not just hidden buttons. Do not use service role in browser. Use logs with request IDs and redacted error codes; alert on repeated 5xx/auth failures/DB errors, storage/egress quota. Admin dashboard includes model publish status, active participants aggregate, pending reports, content schedule, event pause/archive, exports, audit. Read-only archive after end; allow privacy deletion even while archived. Admin pause disables new writes but not data deletion/read as configured. Audit admin moderation, role changes, schedule/model changes and exports. Use company-approved owner accounts and least privilege.

## 14. Suggested repository structure

```text
TreeVerse/
  AGENTS.md                    # agent rules, reference this document
  README.md                    # local and deployment instructions
  docs/REQUIREMENTS.md         # this file
  docs/decisions/
  app/
    [locale]/e/[slug]/         # event pages
    api/v1/events/             # route handlers
    auth/callback/route.ts
  components/
    ui/ tree/ calendar/ wishes/ games/ admin/
  features/
    tree/                      # scene, placement, LOD, fallback
    advent/ challenges/ rewards/ memberships/
  lib/
    supabase/{browser,server,admin}.ts
    auth/ validation/ queries/ realtime/ i18n/
  stores/viewer.ts
  messages/{en,ja}.json
  public/demo/                 # procedural/placeholder assets only
  supabase/
    config.toml
    migrations/
    seed.sql                   # dev-only sample event, not production reset
  scripts/                     # validate assets, seed event, export backup
  tests/{unit,integration,e2e}/
  .env.example
  .github/workflows/ci.yml
  package.json
  pnpm-lock.yaml
```

Choose one route scheme consistent with locale; if `[locale]` is used, QR links redirect to `/en/e/slug` or chosen locale. Keep business rules out of UI components, share generated DB types (`supabase gen types`), Zod schemas, challenge registry and service modules. Separate private server modules with `server-only`. No hard-coded event IDs or dates. Use feature flags in event settings for optional features.

## 15. Local setup and Vercel deployment runbook

1. Create GitHub repository with this spec, initialize Next.js TypeScript App Router, Tailwind and ESLint. Check current stable library compatibility and pin versions. Example `pnpm create next-app@latest treeverse --ts --tailwind --eslint --app --use-pnpm` (check CLI flags at implementation). Add dependencies by feature, avoid all P2 packages initially.
2. Install Supabase CLI and local Docker if allowed; `supabase init`, `supabase start`, add migration files, `supabase db reset` **local only**, generate types. Alternatively use an isolated hosted dev project. Add dev seed with fake users/content only. Create two authorized test users and one unauthorized user. No actual secrets in Git.
3. `.env.example`:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
# optional server-only maintenance, never exposed or required for normal writes
SUPABASE_SECRET_KEY=
NEXT_PUBLIC_APP_URL=http://localhost:3000
# optional, only if cron implemented
CRON_SECRET=
```

Use provider's current publishable/secret key names; legacy anon/service_role only where existing project requires it. Keep service key optional. Configure CAPTCHA keys if anonymous auth enabled. Use Supabase SSR cookie flow and official callback guidance. Validate env at startup; never dump secrets.

4. Create approved Supabase staging and production projects (Tokyo preferred). Configure authentication providers, allowed site URL/callbacks and SMTP if needed; configure private buckets and Realtime authorization. Apply migrations to staging, run integration/RLS tests. Provision production separately and apply reviewed migrations with CLI (`supabase link --project-ref ...`, `supabase db push` to explicitly verified target). Do not run automatic `db reset` or seed user records in production. Bootstrap admin via approved auth UUID. Run event seed/config via idempotent admin script to create 2026 schedule; no real test users. Upload actual tree after approval; publish verified model manifest. Test backup.
5. Import Git repository into Vercel. Framework Next.js, install `pnpm install --frozen-lockfile`, build `pnpm build` (defaults fine). Choose supported Node/runtime and nearest DB region. Add env values separately for Development, Preview and Production. Preview uses staging only; protect preview if needed. Configure auth callback allowlist narrowly (stable staging domain preferred; no broad arbitrary redirect patterns). Add production domain if desired. Verify HTTPS.
6. Deploy, sign in on two devices, verify membership and real-time updates. Check midnight gating with test event clocks/controlled seed dates, never a production client time override. Redeploy same app and verify same persistent records. Confirm browser bundle contains no secret or locked answers. Check Vercel logs, Supabase quotas, and real mobile performance. Print QR code for stable production event URL; test printed scan on iOS and Android.
7. CI on pull requests: frozen install, lint, typecheck, unit tests, build, SQL/RLS tests against local/staging, Playwright smoke; migration review required. Production deploy from reviewed main, database changes additive/compatible. Revert deployment on errors; restore DB only through explicit recovery plan. Scheduled jobs optional for cleanup/reminders only; no cron for daily unlock. If implemented, authenticate Cron with secret, idempotency and UTC conversion, respect current plan limits.

### Cost and scaling

No paid AI or custom always-on server is needed. Supabase Free can be adequate for a small trial but currently lists 500 MB DB, 5 GB egress and inactivity pausing, with no automatic backups. Asset bandwidth dominates: 100 users x 3 visits x 6 MB model = 1.8 GB of model transfer before other assets/retries; 500 users x 5 visits x 8 MB = 20 GB, so cache and low LOD matter. Actual billed transfer depends on provider cache/egress rules. Vercel Hobby is personal/non-commercial; office deployment should use approved plan and account (Pro currently advertised from $20/month, usage/tax extra). Supabase plan choice depends on availability, backup requirements and traffic; check current pricing before launch. Set quota/spend alerts, avoid unnecessary realtime presence and uploads, monitor storage egress. Do not claim this deployment is guaranteed free or within the physical decoration budget.

## 16. Testing and acceptance checklist

### Automated tests

- Unit: timezone unlock (Tokyo Dec 1 midnight = Nov 30 15:00 UTC), year boundaries, previous/future days, score award uniqueness, challenge schemas, asset manifest, locale fallbacks, anchor snap and revision handling.
- Database: users A/B, unauthorized C, moderator/admin. A cannot edit B's ornament, read private claims/answers or assign role. Cross-event ID references rejected. Pending wish hidden. Anonymous caller blocked. Parallel claim (20 requests) produces exactly one claim and one award. Parallel placement same anchor yields one success and conflict; member cap race cannot exceed configured limit. Report/reaction uniqueness, retry idempotency, stale revision 409. Verify no direct ledger write with authenticated key. Test private bucket and Realtime policies.
- E2E: QR entry, sign-in, profile, 3D or 2D fallback, place wish, second browser receives update, reconnect after offline, open unlocked gift, locked future content unavailable including network inspection, score after refresh, logout privacy, permanent account another device, guest limitations, moderation, admin schedule, archive.
- UI: keyboard-only interaction, iOS Safari/Android Chrome real device checks, 320px width, reduced motion, low WebGL memory, missing model and context loss, slow network, audio permission. Test Japanese text wrapping and screen reader dialogs.
- Load: synthetic 50 concurrent sessions with realistic reads, claims and placements, monitor latency, failures, DB CPU, realtime connections, egress; respect provider terms and use staging. No claim capacity until measured.

### Release gates

- [ ] App builds from clean clone and `.env.example` instructions.
- [ ] Core features work without real scan using marked demo model, then actual model verified.
- [ ] Production private access, approved data owner, privacy retention and hosting plan confirmed.
- [ ] Auth and RLS tested with actual non-admin users; secrets/locked answers never in browser.
- [ ] Refresh, multi-device sign-in, concurrency and redeploy persistence verified.
- [ ] Calendar opens correctly in JST using DB time; duplicate points impossible under tests.
- [ ] 3D fallback can perform all P0 actions; mobile performance tested and documented.
- [ ] Storage access, file validation, backup and restore documented and tested.
- [ ] Admin moderation/archival/export available; audit and error logs redacted.
- [ ] QR works on stable production URL; English/Japanese content reviewed.

## 17. Coding agent execution plan

**Phase 0 — scaffold:** Create repository, install core libs, establish CI and typed schemas, env validation, README and design tokens. Build poster landing + procedural tree. Deliver build/test success. Do not block on final scan.

**Phase 1 — durable foundation:** Migrations, RLS, auth, membership/invite, event bootstrap, profiles, dev fixtures and access tests. Deploy staging. Gate: unauthorized user cannot access another event.

**Phase 2 — shared tree:** Model manifest + low/high GLB loading, anchor picker, 2D fallback, catalog, transactional place/edit/remove, wish wall, moderation. Gate: refresh and race tests. Add Realtime invalidation/reconnect. Gate: two-device synchronization.

**Phase 3 — Advent:** Schedule seed, locked teasers, DB-clock claims, challenge engine, quiz/hunt, ledger and collectibles, progress. Gate: duplicate/concurrency tests and no answer leakage. Include full 25-day content using reusable types rather than 25 games.

**Phase 4 — polish:** Local effects, responsive animations, optional leaderboard/mystery, performance profiling, accessibility and Japanese localization. Gate: mobile tests and realistic load results. Admin event configuration, exports and archival complete.

**Phase 5 — release:** Approved actual scan, backup/restore, production migration/deploy, QR print, smoke tests and rollback runbook. Later add P2 only if approved. For short deadline, skip P1/P2 until P0 is released; maintain no dead controls or fake backend.

For every task, agent must update tests and README, run lint/typecheck/build and relevant tests, state commands/results and unverified items. Commit small vertical slices. Never replace durable state with mock localStorage just to make UI appear finished. Never run destructive database commands outside local development. Ask owner only for blocked external credentials, actual scan or policy decisions; use dev fixtures otherwise. Record scan asset limitations and test devices in release notes.

### Initial prompt to give a coding agent

> Build TreeVerse using `docs/REQUIREMENTS.md` as the authoritative specification. Start Phase 0 and Phase 1, implement a clean Next.js/TypeScript repo, a procedural placeholder tree and the Supabase schema, auth and RLS. Use environment placeholders, no fabricated credentials. Create a working local development flow, migration and seed files, generated types, and automated tests. Continue with P0 vertical slices in phase order. All claims, placements, rewards and permission checks must be authoritative on the server/database and survive redeployments. Verify concurrent mutations and real-time recovery. Use a clearly labeled demo until I provide the actual scan. Report any assumptions and blockers; do not claim deployment or tests have succeeded unless actually executed.

## 18. Open decisions for owner

1. Actual tree dimensions, capture device, mesh quality and whether office scan is permitted.
2. Approved company hosting account, plan/budget, data region and retention policy.
3. Permanent auth provider and whether invite-only guests are allowed; exact participant count.
4. Whether wishes require premoderation; whether names, photos, ranking and Secret Santa are allowed.
5. Launch date, 25-day vs 12-day schedule, English/Japanese copy and available development capacity.
6. Final model asset and licenses. None has been supplied yet; this is a specification, not a built or deployed app. Performance targets and pricing must be verified during implementation.

## 19. Official references

Verified for architecture/provider claims on December 7, 2026; library API/version compatibility should be rechecked at build time.

- Vercel Functions: https://vercel.com/docs/functions
- Vercel storage: https://vercel.com/docs/storage
- Vercel limits: https://vercel.com/docs/limits
- Vercel production checklist: https://vercel.com/docs/production-checklist
- Vercel plans and pricing: https://vercel.com/docs/plans/hobby ; https://vercel.com/pricing
- Supabase architecture: https://supabase.com/docs/guides/getting-started/architecture
- Supabase Auth: https://supabase.com/docs/guides/auth/architecture
- Anonymous sign-in limitations: https://supabase.com/docs/guides/auth/auth-anonymous
- Realtime database changes/Broadcast: https://supabase.com/docs/guides/realtime/subscribing-to-database-changes ; https://supabase.com/docs/guides/realtime/broadcast
- Storage authorization and uploads: https://supabase.com/docs/guides/storage/security/access-control ; https://supabase.com/docs/guides/storage/uploads/resumable-uploads
- Supabase regions: https://supabase.com/docs/guides/platform/regions
- Supabase pricing and free-project pausing: https://supabase.com/pricing ; https://supabase.com/kb/faqs/platform/free-project-pausing
- Three.js GLTFLoader and compression: https://threejs.org/docs/pages/GLTFLoader.html
- Further implementation documentation to consult: https://nextjs.org/docs ; https://r3f.docs.pmnd.rs/ ; https://drei.docs.pmnd.rs/ ; https://supabase.com/docs/guides/database/postgres/row-level-security

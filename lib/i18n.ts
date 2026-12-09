"use client";

// Japanese (default) and English UI text. The choice is a per-device display preference, like the other
// display settings. `ja` is typed against `en`, so a missing translation is a type error.
import { useEffect } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { GameError, MESSAGE_MAX, ORNAMENT_LIMIT } from "./game";

export type Lang = "ja" | "en";

const en = {
  locale: "en-GB",
  switchTo: "日本語",
  switchLabel: "日本語に切り替え",
  home: "TreeVerse home",
  enter: "Enter",
  nights: (n: number) => (n === 0 ? "Merry Christmas" : `${n} night${n === 1 ? "" : "s"} to go`),
  letItSnow: "Let it *snow.*",
  stepInside: "Step inside the tree",
  santaHunt: "Santa hunt",
  leaderboard: "Leaderboard",
  lbIntro: (n: number) => `${n} Santas hide in the tree and around the town. Most found wins; on a tie, whoever got there first.`,
  lbOffline: "The leaderboard appears once the game server is connected.",
  lbFailed: "Couldn’t load the leaderboard. It’ll retry in a moment.",
  loading: "Loading…",
  lbEmpty: "No Santas found yet. Be the first!",

  loaderAria: (pct: number) => `Loading, ${pct}%`,
  unwrapping: "Unwrapping the tree",
  buildingTown: "Building the town",
  hangingLights: "Hanging the lights",
  wakingSnowmen: "Waking the snowmen",

  backHome: "Back to TreeVerse home",
  placeholder: "Placeholder tree",
  treeControls: "Tree controls",
  resetView: "Reset view",
  showSockets: "Show branch sockets",
  shakeGlobe: "Shake the snow globe",
  finale: "Play the finale",
  branchList: "Branch list",
  displaySettings: "Display settings",
  display: "Display",
  savedHere: "Saved on this device only.",
  snowfall: "Snowfall",
  snowGlobe: "Snow globe",
  lights: "Lights",
  frost: "Frost",
  gold: "Gold",
  aurora: "Aurora",
  quality: "Quality",
  auto: "Auto",
  high: "High",
  battery: "Battery",
  close: "Close",
  side: { front: "Front", right: "Right", back: "Back", left: "Left" },
  band: { low: "Lower", mid: "Middle", high: "Upper" },
  size: { sm: "Small", md: "Medium", lg: "Large" },
  sizedOrnament: (s: string) => `${s} ornament`,
  selected: (key: string, side: string, band: string) => `Selected branch ${key}, ${side} ${band}`,
  branch: "Branch",
  branchAria: (key: string) => `Branch ${key}`,
  flyTo: "Fly to branch",
  branches: "Branches",
  branchesIntro: ["Every branch, by side and height. ", "Green", " ones already have an ornament: tap to read it."] as [string, string, string],
  closeBranchList: "Close branch list",
  sideOfTree: "Side of tree",
  ornamentBy: (key: string, name: string) => `${key}, ornament by ${name}`,
  snowDay: (d: number) => (d === 0 ? "Snow starts on 1 December" : d >= 25 ? "Christmas · fully snowed in" : `Advent snow · day ${d} of 25`),
  santasFound: (f: number, n: number) => `🎅 ${f}/${n} Santas found`,
  foundAll: "🎉 You found all ten Santas!",
  foundOne: "🎅 You found a Santa!",
  ofN: (f: number, n: number) => `${f} of ${n}`,
  joinGame: "Enter your name to play",
  skipIntro: "Skip intro",
  hint: "Drag to orbit · Pinch or scroll toward anything to go there · Two fingers / right-drag to move · Tap a branch",
  hintSantas: "Ten Santas are hiding in the tree and around the town.",
  noWebGLTitle: "The 2D tree",
  noWebGLBody: "3D isn’t available on this device, so here’s the same tree as a list. Everything works the same way.",
  openBranchList: "Open branch list",

  whoThere: "Who’s there?",
  nameLabel: "Enter your full name. Use the same name next time and you’ll be back on your account.",
  namePlaceholder: "e.g. Aki Tanaka",
  adminPasscode: "Admin passcode",
  uniqueHint: "Someone else has your name? Add your surname or team so it’s unique.",
  entering: "Entering…",
  enterAdmin: "Enter as admin",
  gateOffline: "The game server isn’t connected yet, so names, Santas and ornaments can’t be saved. You can still look around.",
  lookAround: "Just look around",
  admin: "Admin",
  leaveAdmin: "Leave admin",
  playingAs: "Playing as",
  notYou: "Not you?",

  kind: { bauble: "Bauble", star: "Star", bell: "Bell" },
  taken: "taken",
  you: " (you)",
  freeNoServer: "This branch is free. Hanging ornaments needs the game server.",
  freeNoPlayer: "This branch is free. Enter your name to hang an ornament here.",
  freeLimit: (n: number) => `This branch is free, but you’ve hung all ${n} of your ornaments.`,
  hangIntro: (left: number) => `This branch is free. Hang an ornament with a message — once it’s up, the branch is yours. (${left} left)`,
  ornament: "Ornament",
  colour: "Colour",
  message: "Message",
  messagePlaceholder: "Merry Christmas, team!",
  hanging: "Hanging…",
  hangIt: "Hang it here",

  errors: {
    offline: "The game server isn't connected yet.",
    name_invalid: "Names need 2–40 characters.",
    player_unknown: "We couldn't find your account. Enter your name again.",
    anchor_taken: "Someone just hung an ornament on this branch. Pick another one.",
    limit_reached: `You've hung all ${ORNAMENT_LIMIT} of your ornaments.`,
    message_invalid: `Write a message (up to ${MESSAGE_MAX} characters).`,
    ornament_invalid: "That ornament can't go there.",
    santa_invalid: "That isn't one of the Santas.",
    name_reserved: "That name is reserved.",
    admin_denied: "Wrong passcode, or too many tries (wait 15 minutes).",
    unknown: "Something went wrong. Check your connection and try again.",
  } as Record<string, string>,
};

export type Dict = typeof en;

const ja: Dict = {
  locale: "ja-JP",
  switchTo: "EN",
  switchLabel: "Switch to English",
  home: "TreeVerse ホーム",
  enter: "入る",
  nights: (n) => (n === 0 ? "メリークリスマス" : `クリスマスまであと${n}夜`),
  letItSnow: "雪よ、*降れ。*",
  stepInside: "ツリーの中へ",
  santaHunt: "サンタ探し",
  leaderboard: "ランキング",
  lbIntro: (n) => `ツリーと町に${n}人のサンタが隠れています。見つけた数が多い人が上位、同じ数なら先に見つけた人が上です。`,
  lbOffline: "ゲームサーバーに接続されると、ランキングが表示されます。",
  lbFailed: "ランキングを読み込めませんでした。少しあとで再試行します。",
  loading: "読み込み中…",
  lbEmpty: "まだ誰もサンタを見つけていません。一番乗りを目指そう！",

  loaderAria: (pct) => `読み込み中 ${pct}%`,
  unwrapping: "ツリーを開けています",
  buildingTown: "町をつくっています",
  hangingLights: "ライトを飾っています",
  wakingSnowmen: "雪だるまを起こしています",

  backHome: "TreeVerse ホームに戻る",
  placeholder: "仮のツリー",
  treeControls: "ツリーの操作",
  resetView: "視点をリセット",
  showSockets: "枝の位置を表示",
  shakeGlobe: "スノードームを振る",
  finale: "フィナーレを再生",
  branchList: "枝の一覧",
  displaySettings: "表示設定",
  display: "表示",
  savedHere: "この端末にだけ保存されます。",
  snowfall: "雪",
  snowGlobe: "スノードーム",
  lights: "ライト",
  frost: "フロスト",
  gold: "ゴールド",
  aurora: "オーロラ",
  quality: "画質",
  auto: "自動",
  high: "高",
  battery: "省電力",
  close: "閉じる",
  side: { front: "前", right: "右", back: "後ろ", left: "左" },
  band: { low: "下段", mid: "中段", high: "上段" },
  size: { sm: "小", md: "中", lg: "大" },
  sizedOrnament: (s) => `オーナメント（${s}）`,
  selected: (key, side, band) => `枝 ${key}（${side}・${band}）を選択しました`,
  branch: "枝",
  branchAria: (key) => `枝 ${key}`,
  flyTo: "枝へ移動",
  branches: "枝の一覧",
  branchesIntro: ["面と高さごとの、すべての枝です。", "緑", "の枝にはオーナメントがあります。タップするとメッセージが読めます。"],
  closeBranchList: "枝の一覧を閉じる",
  sideOfTree: "ツリーの面",
  ornamentBy: (key, name) => `${key}、${name}さんのオーナメント`,
  snowDay: (d) => (d === 0 ? "雪は12月1日から降り始めます" : d >= 25 ? "クリスマス・すっかり雪景色" : `アドベントの雪・25日中${d}日目`),
  santasFound: (f, n) => `🎅 サンタ ${f}/${n} 人発見`,
  foundAll: "🎉 10人のサンタを全員見つけました！",
  foundOne: "🎅 サンタを見つけた！",
  ofN: (f, n) => `${n}人中${f}人`,
  joinGame: "名前を入力して参加する",
  skipIntro: "イントロをスキップ",
  hint: "ドラッグで回転・ピンチで見たい所へ近づく・2本指で移動・枝をタップ",
  hintSantas: "ツリーと町に10人のサンタが隠れています。",
  noWebGLTitle: "2Dのツリー",
  noWebGLBody: "この端末では3Dが使えないため、同じツリーを一覧で表示しています。機能はすべて同じです。",
  openBranchList: "枝の一覧を開く",

  whoThere: "お名前は？",
  nameLabel: "フルネームを入力してください。次回も同じ名前で入ると、同じアカウントに戻れます。",
  namePlaceholder: "例：田中 亜紀",
  adminPasscode: "管理者パスコード",
  uniqueHint: "同じ名前の人がいる場合は、名字やチーム名を足して区別してください。",
  entering: "入室中…",
  enterAdmin: "管理者として入る",
  gateOffline: "ゲームサーバーにまだ接続されていないため、名前・サンタ・オーナメントは保存できません。見て回ることはできます。",
  lookAround: "見るだけ",
  admin: "管理者",
  leaveAdmin: "管理者を終了",
  playingAs: "プレイ中",
  notYou: "別の人ですか？",

  kind: { bauble: "ボール", star: "星", bell: "ベル" },
  taken: "使用中",
  you: "（あなた）",
  freeNoServer: "この枝は空いています。オーナメントを飾るにはゲームサーバーが必要です。",
  freeNoPlayer: "この枝は空いています。名前を入力すると、ここにオーナメントを飾れます。",
  freeLimit: (n) => `この枝は空いていますが、オーナメントは${n}個すべて飾り終えています。`,
  hangIntro: (left) => `この枝は空いています。メッセージ付きのオーナメントを飾ると、この枝はあなたのものになります。（残り${left}個）`,
  ornament: "オーナメント",
  colour: "色",
  message: "メッセージ",
  messagePlaceholder: "メリークリスマス、みんな！",
  hanging: "飾っています…",
  hangIt: "ここに飾る",

  errors: {
    offline: "ゲームサーバーにまだ接続されていません。",
    name_invalid: "名前は2〜40文字で入力してください。",
    player_unknown: "アカウントが見つかりませんでした。もう一度名前を入力してください。",
    anchor_taken: "この枝には今ほかの人がオーナメントを飾りました。別の枝を選んでください。",
    limit_reached: `オーナメントは${ORNAMENT_LIMIT}個すべて飾り終えています。`,
    message_invalid: `メッセージを入力してください（${MESSAGE_MAX}文字まで）。`,
    ornament_invalid: "そのオーナメントはここに飾れません。",
    santa_invalid: "それはサンタではありません。",
    name_reserved: "その名前は使えません。",
    admin_denied: "パスコードが違うか、試行回数が多すぎます（15分待ってください）。",
    unknown: "問題が発生しました。接続を確認して、もう一度お試しください。",
  },
};

const DICT: Record<Lang, Dict> = { en, ja };

export const useLang = create<{ lang: Lang; setLang: (l: Lang) => void }>()(
  persist((set) => ({ lang: "ja", setLang: (lang) => set({ lang }) }), {
    name: "tv:lang",
    // server HTML is Japanese; the saved choice is applied after hydration (LangSync), so no mismatch
    skipHydration: true,
  }),
);

export const useT = () => DICT[useLang((s) => s.lang)];

/** Errors are kept as codes and translated when shown, so they follow the language toggle. */
export const errorCode = (e: unknown) => (e instanceof GameError ? e.code : "unknown");
export const errorText = (t: Dict, code: string) => t.errors[code] ?? t.errors.unknown;

/** Mounted once (root layout): applies the saved language and keeps <html lang> in step. */
export function LangSync() {
  const lang = useLang((s) => s.lang);
  useEffect(() => void useLang.persist.rehydrate(), []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return null;
}

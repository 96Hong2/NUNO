// 로그인 없이 여는 공유 링크 받는 화면과 웹 신고 양식의 HTML.
// 화면 구성은 와이어프레임 v31 받는 화면 순서다: 룩 그림(왼쪽 위 「AI 생성」), 제목, 만료일, 입은 옷, 버튼 둘.
// 차단 버튼과 주인 프로필로 가는 링크는 두지 않는다. 받는 화면은 주인을 알 수 있는 값을 싣지 않는다.

/**
 * 링크 미리보기 봇의 User-Agent 조각. 이 봇이 HTML 을 열어도 조회 수를 올리지 않는다.
 * 대소문자를 가리지 않고 포함 여부로 본다.
 */
export const PREVIEW_BOT_AGENTS = [
  "kakaotalk-scrap",
  "facebookexternalhit",
  "facebookcatalog",
  "Slackbot",
  "Twitterbot",
  "Discordbot",
  "TelegramBot",
  "WhatsApp",
  "LinkedInBot",
  "Pinterestbot",
  "Applebot",
  "Googlebot",
  "bingbot",
  "Yeti",
  "Daumoa",
  "SkypeUriPreview",
  "redditbot",
  "Embedly",
  "vkShare",
] as const;

const BOT_PATTERN = new RegExp(
  PREVIEW_BOT_AGENTS.map((agent) => agent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
  "i",
);

/** 미리보기 봇이면 true. User-Agent 가 없는 요청도 사람이 연 것으로 보지 않는다. */
export function isPreviewBot(userAgent: string | undefined): boolean {
  if (!userAgent) return true;
  return BOT_PATTERN.test(userAgent);
}

/** 옷 분류 코드의 화면 이름. 앱 「어떤 옷인가요?」 칩과 같다. 모르는 값은 비운다. */
const CATEGORY_LABELS: Record<string, string> = {
  outer: "아우터",
  top: "상의",
  bottom: "하의",
  shoes: "신발",
  bag: "가방",
  acc: "액세서리",
};

export interface WornItem {
  name: string;
  category: string | null;
}

export const categoryLabel = (category: string | null): string =>
  (category && CATEGORY_LABELS[category]) ?? "";

const hasFinal = (word: string) => {
  const code = (word.at(-1) ?? "").charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
};

/** 룩 제목. 앱 룩북의 완성 룩 제목과 같은 규칙이다(「A와 B」, 셋부터 「A와 B 외 N벌」). */
export function lookTitle(items: readonly WornItem[]): string {
  const [first, second] = items.map((item) => item.name);
  if (!first) return "완성 룩";
  if (!second) return first;
  const pair = `${first}${hasFinal(first) ? "과" : "와"} ${second}`;
  return items.length > 2 ? `${pair} 외 ${items.length - 2}벌` : pair;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 「M월 D일에 링크가 만료돼요」. 날짜는 한국 시각으로 센다(한국은 일광 절약 시간이 없다). */
export function expiryText(expiresAt: Date): string {
  const kst = new Date(expiresAt.getTime() + KST_OFFSET_MS);
  return `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일에 링크가 만료돼요`;
}

/**
 * 웹 신고 사유. 코드는 판 12 `reports.reason` CHECK 와, 순서와 사유 글자는 앱 「신고하기」 시트와 같다.
 * 앱의 보조 글 「가장 먼저 확인해요」 는 두지 않는다. 웹 신고는 사유와 관계없이 바로 숨기지 않고 접수 순으로 확인해서다.
 */
export const WEB_REPORT_REASONS: readonly { reason: string; label: string }[] = [
  { reason: "child_safety", label: "아동 안전이 걱정돼요" },
  { reason: "impersonation", label: "특정인을 흉내 내거나 놀려요" },
  { reason: "identity_theft", label: "내 명의가 도용됐어요" },
  { reason: "personal_info", label: "내 개인정보가 보여요" },
  { reason: "seen_outside", label: "앱 밖에서 봤어요" },
  { reason: "sexual", label: "성적이거나 불쾌해요" },
  { reason: "rights_infringement", label: "내 사진이나 상품 사진이 허락 없이 쓰였어요" },
  { reason: "other", label: "기타" },
];

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const esc = (value: string) => value.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);

const STYLE = `
:root{color-scheme:light;--ink:#151314;--sub:#5F5C56;--line:#E7E6E3;--soft:#F6F5F3;--pri:#151314;--onpri:#FFFFFF}
*{box-sizing:border-box}
body{margin:0;word-break:keep-all;background:#FFFFFF;color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;line-height:1.5}
main{max-width:480px;margin:0 auto;padding:16px 16px 32px}
.brand{font-size:13px;font-weight:700;color:var(--sub);margin:0 0 12px}
.look{position:relative;border-radius:20px;overflow:hidden;background:var(--soft);margin:0 0 12px}
.look img{display:block;width:100%;height:auto}
.badge{position:absolute;left:12px;top:12px;height:24px;padding:0 10px;border-radius:12px;background:rgba(21,19,20,.72);color:#FFFFFF;font-size:12px;font-weight:700;line-height:24px}
h1{font-size:18px;font-weight:800;margin:0}
.expiry{font-size:13px;color:var(--sub);margin:4px 0 12px}
.card{border:1px solid var(--line);border-radius:16px;padding:4px 16px;margin:0 0 16px}
.row{display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--line);font-size:14px}
.row:last-child{border-bottom:0}
.row .k{font-weight:600;overflow-wrap:anywhere}
.row .v{color:var(--sub);white-space:nowrap}
.btn{display:block;width:100%;text-align:center;border-radius:14px;padding:14px 16px;font-size:15px;font-weight:700;text-decoration:none;border:0;cursor:pointer;margin:0 0 8px;font-family:inherit}
.btn.pri{background:var(--pri);color:var(--onpri)}
.btn.ghost{background:transparent;color:var(--sub)}
.dead{text-align:center;padding-top:80px}
.dead .icon{width:72px;height:72px;border-radius:22px;background:var(--soft);margin:0 auto 16px;display:grid;place-items:center;font-size:28px;color:var(--sub)}
.dead h1{font-size:21px}
.dead p,.intro{color:var(--sub);font-size:14px}
fieldset{border:0;padding:0;margin:0 0 16px}
legend{font-weight:700;margin:0 0 8px}
label.reason{display:flex;gap:10px;align-items:center;padding:12px 0;border-bottom:1px solid var(--line);font-size:15px}
.field{display:block;margin:0 0 16px}
.field span{display:block;font-size:13px;color:var(--sub);margin:0 0 6px}
.field input{width:100%;padding:12px;border:1px solid var(--line);border-radius:12px;font-size:15px;font-family:inherit}
.error{color:#C2362B;font-size:14px;margin:0 0 12px}
`;

function document(title: string, body: string, head = ""): string {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${esc(title)}</title>
${head}<style>${STYLE}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}

export interface SharePageView {
  title: string;
  expiresAt: Date;
  items: readonly WornItem[];
  /** 받는 화면 주소. OG 의 og:url 이다 */
  pageUrl: string;
  /** 「AI 생성」 사본 주소. 이미지와 og:image 가 함께 쓴다 */
  imageUrl: string;
  /** 웹 신고 양식 주소 */
  reportUrl: string;
  /** 「NUNO 에서 나도 입어 보기」 가 가는 주소 */
  introUrl: string;
}

/** 받는 화면. 입은 옷은 이름과 분류만 싣는다. */
export function sharePage(view: SharePageView): string {
  const expiry = expiryText(view.expiresAt);
  const rows = view.items
    .map(
      (item) =>
        `<div class="row"><span class="k">${esc(item.name)}</span><span class="v">${esc(categoryLabel(item.category))}</span></div>`,
    )
    .join("\n");
  const head = `<meta property="og:type" content="website">
<meta property="og:site_name" content="NUNO">
<meta property="og:title" content="${esc(view.title)}">
<meta property="og:description" content="${esc(`AI 로 만든 완성 룩이에요. ${expiry}`)}">
<meta property="og:url" content="${esc(view.pageUrl)}">
<meta property="og:image" content="${esc(view.imageUrl)}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:alt" content="${esc(`AI 생성 완성 룩: ${view.title}`)}">
<meta name="twitter:card" content="summary_large_image">
`;
  const body = `<p class="brand">NUNO</p>
<div class="look"><img src="${esc(view.imageUrl)}" alt="${esc(`AI 생성 완성 룩: ${view.title}`)}"><span class="badge">AI 생성</span></div>
<h1>${esc(view.title)}</h1>
<p class="expiry">${esc(expiry)}</p>
${rows ? `<div class="card" aria-label="입은 옷">\n${rows}\n</div>` : ""}
<a class="btn pri" href="${esc(view.introUrl)}">NUNO 에서 나도 입어 보기</a>
<a class="btn ghost" href="${esc(view.reportUrl)}">이 콘텐츠 신고하기</a>`;
  return document(view.title, body, head);
}

/**
 * 닫힌 링크와 없는 토큰이 함께 쓰는 화면. 닫힌 까닭은 싣지 않는다.
 * 제목과 본문은 앱 안 받는 화면의 `SHARE_DEAD_TITLE`, `SHARE_DEAD_BODY`(@nuno/share)와 같아야 한다. page.test.ts 가 비교한다.
 */
export function deadPage(introUrl: string): string {
  return document(
    "이 링크는 볼 수 없어요",
    `<div class="dead">
<div class="icon" aria-hidden="true">&#128279;</div>
<h1>이 링크는 볼 수 없어요</h1>
<p>기간이 지났거나 만든 사람이 공유를 중지했어요.</p>
</div>
<a class="btn ghost" href="${esc(introUrl)}">NUNO 둘러보기</a>`,
  );
}

/** 웹 신고 양식. 로그인 없이 보내므로 신고자를 적지 않는다. */
export function reportFormPage(input: {
  actionUrl: string;
  backUrl: string;
  error?: string;
}): string {
  const reasons = WEB_REPORT_REASONS.map(
    (option) =>
      `<label class="reason"><input type="radio" name="reason" value="${option.reason}" required> ${esc(option.label)}</label>`,
  ).join("\n");
  return document(
    "신고하기",
    `<h1>신고하기</h1>
<p class="intro">신고는 24시간 안에 사람이 확인해요. 신고한 사람이 누구인지는 상대에게 알리지 않아요</p>
${input.error ? `<p class="error" role="alert">${esc(input.error)}</p>` : ""}
<form method="post" action="${esc(input.actionUrl)}">
<fieldset>
<legend>신고 사유</legend>
${reasons}
</fieldset>
<label class="field"><span>본 곳의 주소 (「앱 밖에서 봤어요」 를 골랐을 때)</span><input type="url" name="seenUrl" maxlength="2000" placeholder="본 곳의 주소를 입력해 주세요"></label>
<button class="btn pri" type="submit">신고 보내기</button>
</form>
<a class="btn ghost" href="${esc(input.backUrl)}">돌아가기</a>`,
  );
}

/** 웹 신고를 받은 뒤 화면. 같은 결과의 미처리 웹 신고가 이미 있어도 같은 화면이다. */
export function reportDonePage(backUrl: string): string {
  return document(
    "신고를 보냈어요",
    `<div class="dead">
<h1>신고를 보냈어요. 사람이 확인해요</h1>
</div>
<a class="btn ghost" href="${esc(backUrl)}">돌아가기</a>`,
  );
}

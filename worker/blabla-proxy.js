// 블라블라 중계 서버 (Cloudflare Worker)
//
// 필요한 비밀값 (Cloudflare 대시보드 → Worker → Settings → Variables and Secrets):
//   BLA_COOKIE  : 블라블라에 로그인한 브라우저의 cookie 헤더 값 전체 (기본 계정)
//   (선택) 다른 계정 cookie를 이름 상관없이 더 넣을 수 있음 (예: pano, Smiley4)
//          유니온 레이드·멤버는 소속 계정으로만 조회되므로, 넣어 둔 cookie를 차례로 시도해 맞는 걸 씀
//   ACCOUNTS    : {"계정이름":"1234567890", ...}  (계정 이름 → openid 숫자)
//   ACCESS_KEY  : 아무 긴 문자열. 허브가 요청할 때 ?key= 로 같이 보냄
//
// 로그인 유지: 비밀값에 「로그인 정보」(localStorage의 __ss_storage_ls_cache_login_meta__ JSON)를 넣으면
//   세션이 끊길 때마다 자동으로 다시 로그인함 (아래 「로그인 유지」). 예전 방식 cookie도 그대로 받음
//   → 새로 넣어야 하는 건 토큰 만료일이 지났거나, 그 계정으로 로그아웃해서 토큰이 무효가 됐을 때뿐
//
// 사용법:
//   GET /?key=...                → 등록된 계정 이름 목록 + 쿠키 상태
//   GET /sync?key=...&acc=케니    → 그 계정의 니케 목록·육성 상세·전초기지 원본
//   GET /unions?key=...           → 계정별 소속 유니온(gsn)과 유니온 공개 정보
//   GET /union-raid?key=...&guild=1964&season=1000045[&live=1]
//                                 → 유니온 레이드 시즌 기록 (로그인 쿠키 계정이 속한 유니온만 받을 수 있음)
//   GET /union-members?key=...&guild=1964 → 유니온 전체 멤버 (닉네임·레벨·싱크로, 같은 제한)
//   GET /daily?key=...           → 계정별 시프티패드 매일 미션 (보관함·파견·요격·아레나·타워·미션 포인트)

const API = "https://api.blablalink.com/api/";
const AREA = 83; // 한국 서버
const VERSION = "2026-12-07.3"; // 허브에서 배포된 코드가 최신인지 확인용
const COMMON = { game_id: "29080", area_id: "global", source: "pc_web", intl_game_id: "29080", language: "ko", env: "prod" };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

const reply = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: cors });

const HEADERS = {
  "Content-Type": "application/json",
  "X-Channel-Type": "2",
  "X-Language": "ko",
  "X-Common-Params": JSON.stringify(COMMON),
  "Origin": "https://www.blablalink.com",
  "Referer": "https://www.blablalink.com/",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
};

async function rawPost(path, body, cookie) {
  const r = await fetch(API + path, { method: "POST", headers: { ...HEADERS, "Cookie": cookie || "" }, body: JSON.stringify(body) });
  return r.text();
}

// ---------- 로그인 유지 ----------
// 비밀값(BLA_COOKIE, 유니온용 이름들)에는 둘 중 하나를 넣을 수 있음
//   1) 로그인 정보 (추천): 블라블라 Console에서 copy(localStorage.getItem("__ss_storage_ls_cache_login_meta__"))로 복사한 JSON
//      Level Infinite 로그인 토큰(token, token_expire_time)이 들어 있어서, 블라블라 웹페이지처럼 /api/user/Login을
//      불러 세션을 새로 받음 (빵산기·nikke-api와 같은 방식). 세션이 끊겨도 토큰 만료일까지 알아서 다시 로그인함
//   2) 예전 방식 cookie (Network 탭에서 복사): 세션이 살아 있는 동안 쓰고, 끊기면 cookie 안의 값으로 다시 로그인을 시도
const SESSION_GONE = new Set([300001, 300004]);
const loggedOut = (code) => SESSION_GONE.has(code);
const sessions = new Map();  // 비밀값 → 로그인해서 받은 세션 cookie (이 Worker 인스턴스가 살아 있는 동안)
const lastLogin = new Map(); // 비밀값 → 마지막 로그인 시도 결과 { code, msg } (연결 확인에 실패 이유를 보여 주려고)

function cookieField(cookie, name) {
  const m = String(cookie || "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  if (!m) return "";
  try { return decodeURIComponent(m[1]).trim(); } catch { return m[1].trim(); }
}

const isJsonSecret = (v) => typeof v === "string" && v.trim().startsWith("{");

// JSON 문자열(두 번 감싸진 것, {value, expiry}로 감싼 저장 형식 포함) → 객체
function unwrap(v, depth = 0) {
  let o = v;
  for (let i = 0; i < 3 && typeof o === "string"; i++) { try { o = JSON.parse(o); } catch { return null; } }
  if (!o || typeof o !== "object") return null;
  if (depth < 3 && o.value !== undefined && !o.token && !o.game_token && !o.channel_info) return unwrap(o.value, depth + 1);
  return o;
}

// 비밀값 → 로그인에 필요한 값 { kind, openid, token, uid, channel, expires, fields(이름만) }
function credsOf(secret) {
  if (typeof secret !== "string" || !secret.trim()) return null;
  if (!isJsonSecret(secret)) {
    const f = (n) => cookieField(secret, n);
    const c = { kind: "cookie", openid: f("game_openid"), token: f("game_token"), uid: f("game_uid"),
      channel: Number(f("game_channelid")) || 0, expires: f("game_expire_time"),
      fields: secret.split(";").map((p) => p.split("=")[0].trim()).filter((n) => /^game_/.test(n)) };
    return c.openid && c.token ? c : null;
  }
  const o = unwrap(secret);
  if (!o) return null;
  const ci = o.channel_info && typeof o.channel_info === "object" ? o.channel_info : {};
  const has = (x) => x !== undefined && x !== null && x !== "";
  const pick = (...xs) => xs.find(has);
  let c;
  // 블라블라 로그인 화면이 /api/user/Login에 넘기는 값과 같은 짝으로 맞춤
  if (has(o.game_token)) c = { openid: o.game_openid, token: o.game_token, uid: o.game_uid, channel: o.game_channelid, expires: o.game_expire_time };
  else if (has(o.token)) c = { openid: pick(o.openid, o.open_id), token: o.token, uid: pick(ci.openid, o.uid), channel: pick(ci.channelId, ci.channel_id, o.channel_id, o.channelid), expires: pick(o.token_expire_time, o.expires, o.expire_time) };
  else if (has(ci.token)) c = { openid: ci.openid, token: ci.token, uid: "", channel: pick(ci.channelId, ci.channel_id), expires: ci.expire_ts };
  else return null;
  const out = { kind: "login", openid: String(c.openid ?? ""), token: String(c.token ?? ""), uid: String(c.uid ?? ""),
    channel: Number(c.channel) || 0, expires: String(c.expires ?? ""),
    fields: [...Object.keys(o), ...Object.keys(ci).map((k) => `channel_info.${k}`)] };
  return out.openid && out.token ? out : null;
}

// 로그인 값을 넣으려다 알아볼 수 없는 값이 들어간 비밀값 (null이 복사됨, 형식이 다른 JSON, 토큰 없는 cookie 등)
// → 연결 확인에서 "알아볼 수 없음"과 들어 있는 항목 "이름"만 알려 줌 (값은 절대 안 내보냄). 다른 설정값은 건드리지 않음
const NOT_LOGIN = new Set(["ACCESS_KEY", "ACCOUNTS"]);
function unknownLogin(k, v) {
  if (NOT_LOGIN.has(k) || typeof v !== "string") return null;
  const t = v.trim();
  const json = isJsonSecret(t), cookie = !json && t.includes("=") && t.includes(";");
  const blank = /^(null|undefined|""|'')?$/.test(t);
  if (k !== "BLA_COOKIE" && !json && !cookie && !blank) return null;
  const o = json ? unwrap(t) : null;
  const fields = json ? (o ? Object.keys(o) : ["(JSON이 잘림/깨짐)"])
    : cookie ? t.split(";").filter((p) => p.includes("=")).map((p) => p.split("=")[0].trim()).filter(Boolean)
    : [];
  return { kind: cookie ? "cookie" : "unknown", fields: fields.slice(0, 20) };
}

// 토큰 만료 시각(초). 밀리초로 적혀 있으면 초로 바꿈
function expiresOf(c) {
  let e = Number(c?.expires);
  if (!Number.isFinite(e) || e <= 0) return null;
  if (e > 1e12) e = Math.floor(e / 1000);
  return e;
}

async function login(secret) {
  const c = credsOf(secret);
  if (!c) { lastLogin.set(secret, { code: -1, msg: "로그인 값(openid·token)을 찾지 못함" }); return null; }
  try {
    const r = await fetch(API + "user/Login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "manual",
      body: JSON.stringify({
        game_openid: c.openid, game_channelid: c.channel || 6, game_token: c.token,
        game_id: "29080", game_expire_time: c.expires, game_uid: c.uid,
      }),
    });
    const set = typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : (r.headers.getAll?.("Set-Cookie") || []);
    const j = await r.json().catch(() => ({}));
    lastLogin.set(secret, { code: j.code ?? r.status, msg: String(j.msg || (set.length ? "" : "세션 cookie를 받지 못함")).slice(0, 160) });
    if (j.code !== 0 || !set.length) return null;
    return set.map((x) => x.split(";")[0]).filter(Boolean).join("; ");
  } catch (e) {
    lastLogin.set(secret, { code: -1, msg: String(e?.message || e).slice(0, 160) });
    return null;
  }
}

async function post(env, path, body, secret = env.BLA_COOKIE) {
  if (!secret) return rawPost(path, body, "");
  // 로그인 정보(JSON)는 바로 쓸 수 있는 cookie가 아니라서 먼저 로그인해 세션을 받음
  let session = sessions.get(secret) || (isJsonSecret(secret) ? "" : secret);
  if (!session) {
    session = await login(secret);
    if (!session) return JSON.stringify({ code: 300001, msg: "login failed" });
    sessions.set(secret, session);
  }
  const text = await rawPost(path, body, session);
  if (!loggedOut(codeOf(text))) return text;
  // 세션이 끊김 → 다시 로그인해서 한 번 더 (토큰까지 죽었으면 원래 응답 그대로 → "만료" 표시)
  const fresh = await login(secret);
  if (!fresh) { sessions.delete(secret); return text; }
  sessions.set(secret, fresh);
  return rawPost(path, body, fresh);
}

// 응답 코드만 빠르게 확인 (본문 전체를 파싱하지 않아 CPU 시간을 아낌)
const codeOf = (text) => {
  const m = text.match(/"code":(-?\d+)/);
  return m ? Number(m[1]) : -1;
};

// 블라블라는 동시 요청을 "request too frequently"(212000)로 거절하므로 하나씩 보내고, 거절되면 잠깐 쉬었다 재시도
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function calm(env, path, body, cookie) {
  for (let tries = 0; ; tries++) {
    await sleep(300);
    const text = await post(env, path, body, cookie);
    if (codeOf(text) !== 212000 || tries >= 4) return text;
    await sleep(1000 * (tries + 1));
  }
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });

    const url = new URL(req.url);
    if (!env.ACCESS_KEY || url.searchParams.get("key") !== env.ACCESS_KEY) return reply({ error: "key가 맞지 않습니다" }, 403);

    let accounts;
    try { accounts = JSON.parse(env.ACCOUNTS || "{}"); } catch { return reply({ error: "ACCOUNTS 비밀값 형식이 잘못됐습니다" }, 500); }

    if (url.pathname === "/") {
      const me = await post(env, "game/proxy/Game/GetSavedRoleInfo", {});
      // 로그인 비밀값마다 상태 · 토큰 만료 시각(초) · 진단(형식, 들어 있는 항목 이름, 마지막 로그인 결과). 값 자체는 내보내지 않음
      const extra = {}, expires = {}, diag = {};
      for (const [k, v] of Object.entries(env)) {
        const c = credsOf(v);
        if (!c) {
          const u = unknownLogin(k, v);
          if (u) {
            if (k !== "BLA_COOKIE") extra[k] = "만료 또는 잘못됨";
            diag[k] = { ...u, login: lastLogin.get(v) || null };
          }
          continue;
        }
        if (k !== "BLA_COOKIE") extra[k] = codeOf(await calm(env, "game/proxy/Game/GetSavedRoleInfo", {}, v)) === 0 ? "ok" : "만료 또는 잘못됨";
        const e = expiresOf(c);
        if (e) expires[k] = e;
        diag[k] = { kind: c.kind, fields: c.fields, login: lastLogin.get(v) || null };
      }
      return reply({ version: VERSION, accounts: Object.keys(accounts), cookie: codeOf(me) === 0 ? "ok" : "만료 또는 잘못됨", union_cookies: extra, expires, diag });
    }

    if (url.pathname === "/sync") {
      const name = url.searchParams.get("acc");
      const openid = accounts[name];
      if (!openid) return reply({ error: `등록되지 않은 계정: ${name}` }, 404);
      const who = { intl_open_id: openid, nikke_area_id: AREA };

      const chars = await post(env, "game/proxy/Game/GetUserCharacters", who);
      const code = codeOf(chars);
      if (loggedOut(code)) return reply({ error: "블라블라 로그인 쿠키가 만료됐습니다. BLA_COOKIE를 다시 넣어 주세요." }, 401);
      if (code !== 0) return reply({ error: "니케 목록을 받지 못했습니다", detail: chars.slice(0, 300) }, 502);

      const codes = JSON.parse(chars).data.characters.map((c) => c.name_code);
      const details = [];
      for (let i = 0; i < codes.length; i += 60) {
        const text = await calm(env, "game/proxy/Game/GetUserCharacterDetails", { ...who, name_codes: codes.slice(i, i + 60) });
        if (codeOf(text) !== 0) return reply({ error: "육성 상세를 받지 못했습니다. 잠시 후 다시 시도해 주세요.", detail: text.slice(0, 300) }, 502);
        details.push(text);
      }
      const outpost = await calm(env, "game/proxy/Game/GetUserProfileOutpostInfo", who);

      // 받은 원본 그대로 이어 붙여서 돌려줌 (정리는 허브 쪽에서)
      return reply(`{"account":${JSON.stringify(name)},"fetched_at":${JSON.stringify(new Date().toISOString())},"characters":${chars},"details":[${details.join(",")}],"outpost":${outpost}}`);
    }

    if (url.pathname === "/daily") {
      // 시프티패드 「매일 미션」: 계정 번호를 지정하는 요청이라 기본 쿠키 하나로 계정마다 받음
      const out = {};
      for (const [name, openid] of Object.entries(accounts)) {
        const text = await calm(env, "game/proxy/Game/GetUserDailyContentsProgress", { intl_open_id: openid, nikke_area_id: AREA });
        const code = codeOf(text);
        if (loggedOut(code)) return reply({ error: "블라블라 로그인 쿠키가 만료됐습니다. BLA_COOKIE를 다시 넣어 주세요." }, 401);
        out[name] = code === 0 ? (JSON.parse(text).data?.daily_progress?.[0] || {}) : { error: `받지 못함 (코드 ${code})` };
      }
      return reply({ version: VERSION, fetched_at: new Date().toISOString(), accounts: out });
    }

    if (url.pathname === "/unions") {
      // 계정 프로필의 gsn = 소속 유니온 id
      const members = {};
      for (const [name, openid] of Object.entries(accounts)) {
        const text = await calm(env, "game/proxy/Game/GetUserProfileBasicInfo", { intl_open_id: openid, nikke_area_id: AREA });
        if (loggedOut(codeOf(text))) return reply({ error: "블라블라 로그인 쿠키가 만료됐습니다. BLA_COOKIE를 다시 넣어 주세요." }, 401);
        members[name] = JSON.parse(text).data?.basic_info?.gsn || "";
      }
      const unions = {};
      for (const gid of new Set(Object.values(members).filter(Boolean))) {
        const d = JSON.parse(await calm(env, "game/proxy/Game/GetGuildDetail", { guild_id: gid, nikke_area_id: AREA })).data?.guild_detail || {};
        unions[gid] = {
          name: d.guild_name, level: d.guild_level, members: d.guild_member_cnt, max: d.guild_member_max_cnt,
          ranking: d.ranking, ranking_percent: d.ranking_percent, activity: d.guild_activity, is_member: d.is_member,
          synchro: d.synchro_level_distribution || [],
        };
      }
      return reply({ fetched_at: new Date().toISOString(), members, unions });
    }

    // 유니온 레이드·멤버는 로그인 계정이 속한 유니온만 보이므로, 넣어 둔 쿠키를 차례로 시도
    // (이 유니온에서 성공한 쿠키를 앞에 두기 위해 BLA_COOKIE_<유니온id> 이름이 있으면 먼저 씀)
    const cookieCandidates = (guild) => {
      const all = Object.entries(env).filter(([, v]) => credsOf(v));
      const named = all.filter(([k]) => k === `BLA_COOKIE_${guild}`);
      const rest = all.filter(([k]) => k !== `BLA_COOKIE_${guild}` && k !== "BLA_COOKIE");
      const base = all.filter(([k]) => k === "BLA_COOKIE");
      return [...named, ...rest, ...base];
    };
    // 쿠키 주인(game_openid)의 소속 유니온 id
    const ownerGuild = async (cookie) => {
      const me = credsOf(cookie)?.openid;
      if (!me) return "";
      const text = await calm(env, "game/proxy/Game/GetUserProfileBasicInfo", { intl_open_id: me, nikke_area_id: AREA }, cookie);
      return String(JSON.parse(text).data?.basic_info?.gsn || "");
    };
    // fn(cookie) 결과가 "유니온 소속 아님"이 아닐 때까지 쿠키를 바꿔 가며 시도
    // ownerOnly: 진행 중 시즌 API는 guild_id와 상관없이 쿠키 주인의 유니온 기록을 돌려주므로, 그 유니온 소속 쿠키만 씀
    async function withGuildCookie(guild, fn, ownerOnly = false) {
      let expiredName = "";
      const tried = [];
      for (const [name, cookie] of cookieCandidates(guild)) {
        let owner = "";
        if (ownerOnly) {
          try { owner = await ownerGuild(cookie); } catch {}
          tried.push(`${name}→${owner || "?"}`);
          if (owner !== guild) continue;
        }
        const result = await fn(cookie);
        const code = codeOf(result[0]);
        if (code === 1303028) continue;
        if (loggedOut(code)) { expiredName ||= name; continue; }
        return { result, name, owner };
      }
      return { error: expiredName
        ? reply({ error: `블라블라 로그인 쿠키(${expiredName})가 만료됐습니다. 그 계정 쿠키를 다시 넣어 주세요.` }, 401)
        : reply({ error: `이 유니온 소속 계정의 블라블라 쿠키가 없습니다. 그 유니온 계정으로 로그인한 쿠키를 Cloudflare 비밀값에 추가해 주세요.${tried.length ? ` (확인한 쿠키→소속 유니온: ${tried.join(", ")})` : ""}` }, 403) };
    }

    if (url.pathname === "/union-raid") {
      const guild = url.searchParams.get("guild");
      const season = url.searchParams.get("season");
      if (!/^\d+$/.test(guild || "") || !/^\d+$/.test(season || "")) return reply({ error: "guild, season 값이 필요합니다" }, 400);
      // 진행 중인 시즌은 다른 API를 씀 (블라블라 유니온 레이드 페이지와 같은 방식)
      const live = url.searchParams.get("live") === "1";
      const got = await withGuildCookie(guild, async (cookie) => {
        const me = credsOf(cookie)?.openid || Object.values(accounts)[0];
        const first = live
          ? await calm(env, "game/proxy/Game/GetUnionRaidData", { guild_id: guild, nikke_area_id: AREA, intl_open_id: me }, cookie)
          : await calm(env, "game/proxy/Game/GetUnionRaidDataOfGuildSeason", { area_id: AREA, guild_id: guild, season_id: season }, cookie);
        if (codeOf(first) !== 0) return [first];
        const second = live
          ? await calm(env, "game/proxy/Game/GetUnionRaidLevelInfo", { guild_id: guild, nikke_area_id: AREA, intl_open_id: me }, cookie)
          : await calm(env, "game/proxy/Game/GetUnionRaidLevelDataOfGuildSeason", { area_id: AREA, guild_id: guild, season_id: season }, cookie);
        return [first, second];
      }, live);
      if (got.error) return got.error;
      const [raid, level] = got.result;
      if (codeOf(raid) !== 0) return reply({ error: "유니온 레이드 기록을 받지 못했습니다", detail: raid.slice(0, 300) }, 502);
      return reply(`{"version":${JSON.stringify(VERSION)},"via":${JSON.stringify(got.name)},"via_guild":${JSON.stringify(got.owner)},"guild":${JSON.stringify(guild)},"season":${JSON.stringify(season)},"fetched_at":${JSON.stringify(new Date().toISOString())},"raid":${raid},"level":${level}}`);
    }

    if (url.pathname === "/union-members") {
      const guild = url.searchParams.get("guild");
      if (!/^\d+$/.test(guild || "")) return reply({ error: "guild 값이 필요합니다" }, 400);
      const got = await withGuildCookie(guild, async (cookie) => [await calm(env, "game/proxy/Game/GetGuildMembers", { guild_id: guild, nikke_area_id: AREA }, cookie)]);
      if (got.error) return got.error;
      const [text] = got.result;
      if (codeOf(text) !== 0) return reply({ error: "멤버 목록을 받지 못했습니다", detail: text.slice(0, 300) }, 502);
      const items = JSON.parse(text).data?.items || [];
      return reply({ guild, fetched_at: new Date().toISOString(),
        // raw: 블라블라가 주는 나머지 값(UID·가입 시각 등이 있으면 허브 멤버 기록에서 씀)
        members: items.map((m) => ({ id: m.member_id, nick: m.nickname, level: m.level, synchro: m.synchro_level,
          raw: Object.fromEntries(Object.entries(m).filter(([, v]) => v == null || typeof v !== "object")) })) });
    }

    return reply({ error: "없는 주소입니다" }, 404);
  },
};

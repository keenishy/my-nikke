import { ACCOUNTS } from "./config.js";
import { loadNikkeList, portraitUrl } from "./meta.js";
import { loadDays, gameDate, runCountFor, expectedOf, actualOf, luckActualOf, excludedFromDist } from "./intercept-data.js";
import { loadRaids, best, fmtScore, isPctFinal } from "./raid-data.js";
import { loadBanners, accountSummary, isActiveDaily } from "./gacha-data.js";
import { openTodayEntry } from "./intercept.js";
import { checkWorker, getAccessKey, fetchDaily, COOKIE_CHECK_KEY, rememberCookieCheck, expiryText, WORKER_LATEST } from "./sync.js";
import { downloadBackup, readBackup, restoreBackup } from "./backup.js";
import { achievementsCardHtml, wireAchievements } from "./achievements.js";

// 홈: 각 탭의 데이터를 읽기만 해서 오늘 할 일과 최근 결과를 요약
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pctBadge = (p, final = true) => (p == null ? "" : `<span class="pct ${p <= 1 ? "top1" : p <= 3 ? "top3" : p <= 5 ? "top5" : "rest"}${final ? "" : " tentative"}" title="${final ? "확정" : "잠정"}">${p}%${final ? "" : " <i>잠정</i>"}</span>`);
const card = (title, body, action = "") => `<section class="dash-card"><div class="dash-head"><h3>${title}</h3>${action}</div>${body}</section>`;

function interceptCard(days, rosters) {
    const today = gameDate();
    const day = days.find((d) => d.date === today);
    const done = ACCOUNTS.filter((a) => day?.results?.[a]).length;
    const rows = ACCOUNTS.map((a) => {
        const x = day?.results?.[a];
        const count = runCountFor(rosters[a]?.synchro, today);
        const status = !x ? `<span class="muted">미입력</span>` : x.skip ? `<span class="muted">미참여</span>`
            : `<b>${x.runs.map((r) => r.mod).join("·")}</b>${x.fb ? ` <span class="fmods">+${x.runs.map((r) => r.fmod).join("·")}</span>` : ""}`;
        const total = x && !x.skip ? actualOf(x) : null;
        return `<tr class="${x ? "" : "todo"}"><td>${esc(a)}</td><td>${count}회</td><td>${status}</td><td class="num">${total == null ? "" : `<b>${total}</b>개`}</td></tr>`;
    }).join("");
    return card(`오늘 특특요 <small class="muted">${today.slice(5).replace("-", "/")} · 05시 기준 · ${done}/${ACCOUNTS.length}</small>`,
        `<table class="dash-table"><tbody>${rows}</tbody></table>`,
        `<button class="btn primary small" id="dash-ic-entry">입력하기</button>`);
}

function interceptMonthCard(days) {
    const month = gameDate().slice(0, 7);
    const list = days.filter((d) => d.date.startsWith(month));
    const rows = ACCOUNTS.map((a) => {
        let exp = 0, act = 0, total = 0;
        for (const d of list) { const x = d.results?.[a]; if (x && !excludedFromDist(x)) { exp += expectedOf(x, d.date); act += luckActualOf(x, d.date); total += actualOf(x); } }
        const luck = exp ? (act / exp) * 100 : null;
        return `<tr><td>${esc(a)}</td><td>${total}개</td><td>${luck == null ? "-" : `<b class="${luck >= 100 ? "good" : "bad"}">${luck.toFixed(1)}%</b>`}</td>
            <td class="barcell"><div class="bar ${luck >= 100 ? "good" : "bad"}" style="width:${Math.min(luck || 0, 150) / 1.5}%"></div></td></tr>`;
    }).join("");
    return card(`이번 달 특특요 운빨 <small class="muted">${month.replace("-", "년 ")}월 · ${list.length}일</small>`, `<table class="dash-table"><tbody>${rows}</tbody></table>`);
}

function raidCard(raids, kind, title) {
    const latest = raids.filter((r) => r.kind === kind)
        .sort((a, b) => kind === "solo" ? (b.season ?? 0) - (a.season ?? 0) : (b.start || "").localeCompare(a.start || ""))[0];
    if (!latest) return card(title, `<p class="muted">기록이 없습니다.</p>`);
    const name = `${kind === "solo" && latest.season != null ? `S${latest.season} ` : ""}${latest.boss}`;
    const rows = ACCOUNTS.map((a) => {
        const b = best(latest.results?.[a]);
        return `<tr><td>${esc(a)}</td><td>${b ? `<b>${fmtScore(b.score)}</b>` : `<span class="muted">-</span>`}</td><td>${b ? pctBadge(b.pct, isPctFinal(latest, latest.results?.[a], raids)) : ""}</td></tr>`;
    }).join("");
    return card(`${title} <small class="muted">${esc(name)}</small>`, `<table class="dash-table"><tbody>${rows}</tbody></table>`);
}

function gachaCard(banners, meta) {
    const byName = new Map([...meta.values()].map((n) => [n.name.replace(/\s/g, ""), n]));
    const latest = banners.filter((b) => b.start && !b.daily).sort((a, b) => b.start.localeCompare(a.start)).slice(0, 3);
    const body = latest.map((b) => {
        const n = byName.get(b.name.replace(/\s/g, ""));
        return `<div class="dash-banner">${n ? `<img src="${portraitUrl(n.resource)}" alt="">` : `<div class="noimg"></div>`}
            <div class="grow"><b>${esc(b.name)}</b><div class="muted">${esc(b.type || "")} · ${b.start}</div>
            <div class="bacc">${ACCOUNTS.map((a) => {
                const slots = b.results?.[a];
                if (!slots || !Object.keys(slots).length) return `<span class="bchip none">${esc(a)} -</span>`;
                const s = accountSummary(slots, b.daily);
                return `<span class="bchip ${s.pickup ? "hit" : "miss"}">${esc(a)} <b>${s.pulls || (s.gold ? "골티" : 0)}</b>${s.pickup ? `<i>★${s.pickup}</i>` : ""}</span>`;
            }).join("")}</div></div></div>`;
    }).join("") || `<p class="muted">배너가 없습니다.</p>`;
    return card("최근 가챠", body);
}

// 진행 중인 매일 무료 1뽑: 계정마다 오늘 몇 개 뽑았는지
function dailyCard(banners) {
    const today = gameDate();
    const active = banners.filter((b) => isActiveDaily(b, today));
    if (!active.length) return "";
    const done = (a) => active.filter((b) => b.results?.[a]?.[today]).length;
    const total = ACCOUNTS.reduce((t, a) => t + done(a), 0);
    const rows = ACCOUNTS.map((a) => `<tr class="${done(a) < active.length ? "todo" : ""}"><td>${esc(a)}</td><td>${done(a)}/${active.length}</td>
        <td>${active.map((b) => { const x = b.results?.[a]?.[today]; return x ? (x.d?.length ? `<b class="good">${esc(b.name)} SSR</b>` : `<span class="muted">꽝</span>`) : `<span class="muted">-</span>`; }).join(" · ")}</td></tr>`).join("");
    return card(`오늘 무료 1뽑 <small class="muted">${active.length}개 배너 · ${total}/${active.length * ACCOUNTS.length}</small>`,
        `<table class="dash-table"><tbody>${rows}</tbody></table>`,
        `<button class="btn primary small" id="dash-daily-entry">입력하기</button>`);
}

function accountCard(rosters, meta) {
    const ssr = new Set([...meta.values()].filter((m) => m.rare === "SSR").map((m) => m.code));
    const times = Object.values(rosters).map((r) => r.fetched_at).sort();
    const rows = ACCOUNTS.map((a) => {
        const r = rosters[a];
        if (!r) return `<tr><td>${esc(a)}</td><td colspan="3" class="muted">도감 데이터 없음</td></tr>`;
        const owned = r.nikkes.filter((n) => ssr.has(n.c));
        const maxed = owned.filter((n) => n.k >= 7).length;
        return `<tr><td>${esc(a)}</td><td>싱크로 <b>${r.synchro ?? "-"}</b></td><td>SSR <b>${owned.length}</b></td><td>MAX <b>${maxed}</b></td></tr>`;
    }).join("");
    return card(`계정 현황 <small class="muted">${times.length ? `도감 ${new Date(times[times.length - 1]).toLocaleDateString("ko-KR")} 갱신` : ""}</small>`,
        `<table class="dash-table"><tbody>${rows}</tbody></table>`);
}

// ---------- 시프티패드 매일 미션 (보관함·파견·요격·아레나·타워·미션) ----------
// 하루 단위로 바뀌는 값이라 Firebase에 저장하지 않고 이 브라우저에만 기억, 홈을 열 때 15분 지났으면 다시 받음
const DAILY_KEY = "hub_daily";
const readShifty = () => { try { return JSON.parse(localStorage.getItem(DAILY_KEY) || "null"); } catch { return null; } };
const left = (n) => (n > 0 ? `<b class="warn-num">${n}</b>` : `<span class="muted">0</span>`);

function shiftyRow(a, d) {
    if (!d) return `<tr><td>${esc(a)}</td><td colspan="8" class="muted">데이터 없음</td></tr>`;
    if (d.error) return `<tr><td>${esc(a)}</td><td colspan="8" class="muted">${esc(d.error)}</td></tr>`;
    const box = Math.round((d.outpost_battle_storage_fullness || 0) * 1000) / 10;
    const towers = d.tower_daily_info_list || [];
    const towerLeft = towers.filter((t) => t.is_opened).reduce((s, t) => s + (t.remaining_count || 0), 0);
    const towerMax = towers.filter((t) => t.is_opened).length * 3;
    const got = d.daily_mission_received_points || 0, can = d.daily_mission_receivable_points || 0;
    const sim = d.sim_room_daily_best_record?.chapter ? `${d.sim_room_daily_best_record.chapter}-${d.sim_room_daily_best_record.difficulty}` : "---";
    return `<tr><td>${esc(a)}</td>
        <td><div class="box-cell"><div class="box-bar ${box >= 90 ? "full" : box >= 70 ? "mid" : ""}"><div style="width:${Math.min(box, 100)}%"></div></div><b class="${box >= 90 ? "bad" : ""}">${box}%</b></div></td>
        <td title="수령 가능 / 파견 중">${d.dispatch_completed_count ? `<b class="warn-num">${d.dispatch_completed_count}</b>` : "0"}/${d.dispatch_in_progress_count ?? 0}</td>
        <td>${left(d.intercept_remaining_tickets || 0)}</td>
        <td title="루키 / 스페셜">${left(d.rookie_arena_remaining_count || 0)} · ${left(d.special_arena_remaining_count || 0)}</td>
        <td>${left(d.counsel_remaining_count || 0)}</td>
        <td>${left(towerLeft)}<span class="muted">/${towerMax}</span></td>
        <td title="받은 포인트 (+받을 수 있는 포인트) / 100">${got}${can ? `<b class="warn-num">(+${can})</b>` : ""}<span class="muted">/100</span></td>
        <td>${sim}</td></tr>`;
}

function shiftyCard() {
    const saved = readShifty();
    const reset = new Date(`${gameDate()}T05:00:00+09:00`).getTime();
    const stale = saved && new Date(saved.fetched_at).getTime() < reset;
    const body = saved ? `<div class="table-wrap"><table class="dash-table daily-table"><thead><tr><th></th><th>보관함</th><th>파견</th><th>요격</th><th>아레나</th><th>상담</th><th>타워</th><th>일일 미션</th><th>시뮬룸</th></tr></thead>
        <tbody>${ACCOUNTS.map((a) => shiftyRow(a, saved.accounts?.[a])).join("")}</tbody></table></div>
        <p class="muted small-note">주황 숫자 = 아직 남은 것 · 파견은 수령 가능/파견 중 · 아레나는 루키·스페셜 남은 횟수${stale ? " · <b class=\"bad\">오늘 05시 이전에 받은 값이라 새로고침이 필요합니다</b>" : ""}</p>`
        : `<p class="muted">아직 받지 않았습니다. 「새로고침」을 눌러 주세요.</p>`;
    return `<section class="dash-card daily-card"><div class="dash-head"><h3>오늘 할 일 <small class="muted">시프티패드 매일 미션${saved ? ` · ${new Date(saved.fetched_at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} 기준` : ""}</small></h3>
        <span><span class="muted" id="daily-status"></span> <button class="btn small" id="daily-refresh">새로고침</button></span></div>${body}</section>`;
}

async function refreshShifty(view) {
    const status = $("#daily-status");
    if (status) status.textContent = "받는 중…";
    try {
        const r = await fetchDaily();
        localStorage.setItem(DAILY_KEY, JSON.stringify({ fetched_at: r.fetched_at, accounts: r.accounts }));
        const card = view.querySelector(".daily-card");
        if (card) card.outerHTML = shiftyCard();
        wireShifty(view);
    } catch (e) { if (status) status.textContent = `실패: ${e.message}`; }
}
function wireShifty(view) { $("#daily-refresh")?.addEventListener("click", () => refreshShifty(view)); }

// 블라블라 쿠키 상태: 홈을 열 때마다 확인하면 Worker·블라블라 요청이 늘어나므로 1시간에 한 번만 확인
const COOKIE_LABEL = { BLA_COOKIE: "BLA_COOKIE (케니 · 도감·오늘 할 일·LOVEABLE)" };
async function cookieWarning() {
    if (!getAccessKey()) return "";
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(COOKIE_CHECK_KEY) || "null"); } catch {}
    // 예전 확인 결과에 Worker 버전이 없으면 바로 다시 확인 (버전 경고가 잘못 뜨지 않게)
    if (!saved || !("version" in saved) || Date.now() - saved.at > 3600 * 1000) {
        try {
            saved = rememberCookieCheck(await checkWorker());
        } catch (e) { return `<p class="warn">블라블라 연결을 확인하지 못했습니다: ${esc(e.message)}</p>`; }
    }
    const exp = saved.expires || {}, diag = saved.diag || {};
    const bad = Object.entries(saved.cookies).filter(([, v]) => v !== "ok");
    const soonKeys = Object.entries(exp).filter(([, t]) => t * 1000 - Date.now() < 3 * 86400000).map(([k]) => k);
    // 갱신 방법: BLA_COOKIE 문제면 도감 탭 안내, 유니온용이면 유니온 레이드 탭 안내
    const guide = [...bad.map(([k]) => k), ...soonKeys].includes("BLA_COOKIE") ? "collection" : "union";
    const btns = `<button class="btn small" id="cookie-recheck">지금 다시 확인</button> <button class="btn small" id="cookie-howto" data-guide="${guide}">갱신 방법 보기</button>`;
    // 왜 다시 로그인하지 못했는지 (Worker가 알려 준 형식·로그인 결과로 판단)
    const why = (k) => {
        const d = diag[k];
        if (!d) return "";
        if (d.kind === "unknown") {
            const f = d.fields?.length ? ` <small>(들어 있는 항목: ${esc(d.fields.slice(0, 8).join(", "))}${d.fields.length > 8 ? " …" : ""})</small>` : " <small>(비어 있거나 null — 블라블라에 로그인하지 않은 창에서 명령을 실행하면 이렇게 돼요)</small>";
            return `넣은 값을 알아볼 수 없어요${f}. 「갱신 방법 보기」의 새 방법으로 <code>{"openid":…</code>처럼 <b>{</b>로 시작하는 값을 다시 복사해 넣어 주세요.`;
        }
        if (d.kind === "cookie") return "예전 방식 cookie라서 세션이 끊긴 뒤 다시 로그인하지 못했어요. 「갱신 방법 보기」의 <b>새 방법(로그인 정보 복사)</b>으로 넣으면 앞으로는 끊겨도 자동으로 이어집니다.";
        const m = d.login && d.login.code !== 0 ? esc(d.login.msg || `코드 ${d.login.code}`) : "";
        const when = exp[k] && exp[k] * 1000 <= Date.now() ? "토큰 만료일이 지났어요" : "블라블라가 로그인을 거절했어요 (그 계정으로 로그아웃했거나 토큰이 바뀐 경우)";
        return `${when}${m ? ` <small>— ${m}</small>` : ""}. 로그인 정보를 새로 복사해 넣어 주세요.`;
    };
    // Cloudflare에 배포된 Worker 코드가 예전 것이면 (자동 재로그인 없음) 먼저 알려 줌
    const stale = (saved.version || "") < WORKER_LATEST
        ? `<p class="warn">Cloudflare Worker 코드가 예전 버전입니다 (지금 ${esc(saved.version || "알 수 없음")}, 최신 ${WORKER_LATEST}). GitHub Actions의 「Deploy Worker」를 실행(또는 <code>worker/blabla-proxy.js</code>를 Worker에 붙여넣고 Deploy)한 뒤 ${bad.length ? "아래 " : ""}「지금 다시 확인」을 눌러 주세요.${bad.length ? "" : ` <button class="btn small" id="cookie-recheck">지금 다시 확인</button>`}</p>` : "";
    if (!bad.length) {
        // 아직 살아 있어도 쿠키에 적힌 만료일이 3일 안이면 미리 알려 줌
        if (!soonKeys.length) return stale;
        return stale.replace(/ <button[^]*?<\/button>/, "") + `<p class="warn">블라블라 로그인이 곧 만료됩니다: <b>${soonKeys.map((k) => `${esc(COOKIE_LABEL[k] || k)} ${expiryText(exp[k])}`).join(", ")}</b><br>
            만료 전에 그 계정으로 블라블라에 로그인해서 로그인 정보를 새로 넣어 두면 끊기지 않습니다. ${btns}</p>`;
    }
    const reasons = bad.map(([k]) => why(k) && `<li><b>${esc(COOKIE_LABEL[k] || k)}</b>: ${why(k)}</li>`).filter(Boolean).join("");
    return stale + `<div class="warn">블라블라 로그인이 끊겼습니다: <b>${bad.map(([k]) => esc(COOKIE_LABEL[k] || k) + (exp[k] ? ` <small>(토큰 만료일 ${expiryText(exp[k])})</small>` : "")).join(", ")}</b>
        ${reasons ? `<ul class="warn-why">${reasons}</ul>` : "<br>그 계정으로 블라블라에 로그인해서 로그인 정보를 복사한 뒤, Cloudflare Worker의 같은 이름 비밀값에 넣어 주세요."}
        <span class="muted">(확인 ${new Date(saved.at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}${saved.version ? ` · Worker ${esc(saved.version)}` : ""})</span>
        ${btns}</div>`;
}

export async function renderDashboard() {
    const view = $("#dash-view");
    view.innerHTML = `<p class="empty">불러오는 중…</p>`;
    const rosters = JSON.parse(localStorage.getItem("hub_roster") || "{}");
    const [days, raids, banners, meta, warning, achCard] = await Promise.all([loadDays(), loadRaids(), loadBanners(), loadNikkeList(), cookieWarning(), achievementsCardHtml()]);
    wireAchievements();
    view.innerHTML = `${warning}<div class="dash-links"><a class="btn" href="https://game.naver.com/lounge/nikke/board/48" target="_blank" rel="noopener">공식 공지·점검 일정 (네이버 라운지)</a>
        <span class="spacer"></span><span class="muted" id="backup-status"></span><button class="btn" id="backup-btn" title="모든 기록을 JSON 파일 하나로 내려받습니다">백업 다운로드</button>
        <label class="btn" title="백업 파일로 기록을 되돌립니다">백업 복원<input type="file" id="restore-file" accept=".json,application/json" hidden></label></div>
    <div class="dash-grid">
        ${shiftyCard()}
        ${interceptCard(days, rosters)}
        ${dailyCard(banners)}
        ${interceptMonthCard(days)}
        ${raidCard(raids, "solo", "최근 솔로 레이드")}
        ${raidCard(raids, "coop", "최근 협동 작전")}
        ${gachaCard(banners, meta)}
        ${accountCard(rosters, meta)}
        ${achCard}
    </div>`;
    wireShifty(view);
    // 갱신 방법: BLA_COOKIE면 도감 탭, 유니온용이면 유니온 레이드 탭의 안내를 펼쳐서 보여 줌
    $("#cookie-howto")?.addEventListener("click", async (e) => {
        const kind = e.currentTarget.dataset.guide === "collection" ? "collection" : "union";
        document.querySelector(`.hub-tab[data-tab="${kind}"]`).click();
        const id = `login-help-${kind}`;
        for (let i = 0; i < 20 && !document.getElementById(id); i++) await new Promise((r) => setTimeout(r, 150));
        const d = document.getElementById(id);
        if (d) { d.open = true; d.scrollIntoView({ behavior: "smooth", block: "start" }); }
    });
    // 쿠키를 바꿔 넣은 뒤 1시간을 기다리지 않고 바로 확인
    $("#cookie-recheck")?.addEventListener("click", (e) => {
        e.currentTarget.disabled = true;
        e.currentTarget.textContent = "확인 중…";
        localStorage.removeItem(COOKIE_CHECK_KEY);
        renderDashboard();
    });
    const shifty = readShifty();
    if (getAccessKey() && (!shifty || Date.now() - new Date(shifty.fetched_at).getTime() > 15 * 60 * 1000)) refreshShifty(view);
    $("#backup-btn").addEventListener("click", async (e) => {
        const btn = e.currentTarget, status = $("#backup-status");
        btn.disabled = true;
        try {
            const n = await downloadBackup((m) => (status.textContent = m));
            status.textContent = `문서 ${n.toLocaleString()}개 백업 완료`;
        } catch (err) { status.textContent = `백업하지 못했습니다: ${err.message}`; }
        btn.disabled = false;
    });
    $("#restore-file").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        const status = $("#backup-status");
        try {
            const data = await readBackup(file);
            const counts = Object.entries(data.collections).map(([k, v]) => `· ${k}: ${Object.keys(v).length}개`).join("\n");
            if (!confirm(`${new Date(data.saved_at).toLocaleString("ko-KR")}에 만든 백업으로 되돌릴까요?\n\n${counts}\n\n· 백업에 있는 기록은 백업 당시 내용으로 덮어씁니다.\n· 백업 뒤에 새로 만든 기록은 지우지 않고 그대로 둡니다.`)) return;
            const n = await restoreBackup(data, (m) => (status.textContent = m));
            alert(`문서 ${n.toLocaleString()}개를 복원했습니다. 화면을 새로 불러옵니다.`);
            location.reload();
        } catch (err) { status.textContent = `복원하지 못했습니다: ${err.message}`; }
    });
    $("#dash-daily-entry")?.addEventListener("click", () => document.querySelector('.hub-tab[data-tab="gacha"]').click());
    $("#dash-ic-entry")?.addEventListener("click", () => {
        document.querySelector('.hub-tab[data-tab="interception"]').click();
        openTodayEntry();
    });
}

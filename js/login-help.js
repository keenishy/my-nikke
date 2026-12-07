// 블라블라 로그인 갱신 방법 (도감 탭 = BLA_COOKIE, 유니온 레이드 탭 = 유니온용 비밀값)
// 새 방법: localStorage의 로그인 정보(JSON)를 넣으면 Worker가 세션이 끊길 때마다 알아서 다시 로그인함
// 예전 방법: Network 탭의 cookie (세션이 끊기면 다시 넣어야 할 수 있음)

// 로그인 정보 전체는 구글 연동 정보(이메일·구글 토큰 등)까지 들어 있어 5kB가 넘음 → Cloudflare 비밀값 한도(5.1kB) 초과.
// 그래서 다시 로그인에 필요한 항목만 골라 복사함 (블라블라가 /api/user/Login에 넘기는 값과 같은 짝):
//   openid · token · token_expire_time · channel_info.channelId · channel_info.openid  (200자 안팎)
// 콘솔 결과: 성공하면 '복사 완료', 로그인 안 된 창이면 빨간 TypeError
export const LOGIN_INFO_CMD = `copy(JSON.stringify((m=>({openid:m.openid,token:m.token,token_expire_time:m.token_expire_time,channel_info:{channelId:m.channel_info.channelId,openid:m.channel_info.openid}}))(JSON.parse(localStorage.getItem("__ss_storage_ls_cache_login_meta__"))))),"복사 완료"`;

const TARGET = {
    collection: {
        title: "블라블라 로그인 갱신 방법 <small class=\"muted\">(도감 「전체 갱신」·홈 「오늘 할 일」·LOVEABLE용 = BLA_COOKIE)</small>",
        what: `<b>BLA_COOKIE = 케니 계정</b>의 로그인입니다. 도감 「전체 갱신」, 홈 「오늘 할 일」, LOVEABLE 유니온에 씁니다. 다른 유니온용은 유니온 레이드 탭의 안내를 보세요.`,
        account: "<b>케니</b> 계정",
        secret: "<b>BLA_COOKIE</b>",
    },
    union: {
        title: "블라블라 로그인 갱신 방법 <small class=\"muted\">(유니온용: Pastel6·Smiley4·pano …)</small>",
        what: `유니온 레이드·멤버는 <b>그 유니온에 소속된 계정</b>으로 로그인해야 받을 수 있습니다. 홈 경고에 만료된 이름이 나오고, 그 이름이 어느 계정인지는 아래 유니온 카드의 계정 칩을 참고하세요. LOVEABLE은 BLA_COOKIE(케니)라서 도감 탭 안내를 보면 됩니다. 비밀값 이름은 아무거나 괜찮습니다.`,
        account: "<b>그 유니온 소속</b> 계정",
        secret: "<b>경고에 나온 이름</b>(Pastel6·Smiley4·pano …)",
    },
};

export function loginHelpHtml(kind) {
    const t = TARGET[kind];
    return `<details class="cookie-help" id="login-help-${kind}"><summary>${t.title}</summary>
    <p class="lh-what">${t.what}</p>
    <h4 class="lh-sub">새 방법 · 추천 <small class="muted">로그인 정보 복사 — 세션이 끊겨도 Worker가 자동으로 다시 로그인해서 토큰 만료일까지 그대로 씁니다</small></h4>
    <ol>
        <li>크롬·웨일 <b>시크릿 창</b>을 새로 엽니다. 이미 열린 시크릿 창이 있으면 <b>모두 닫고</b> 새로 엽니다.</li>
        <li><b>blablalink.com</b>에 ${t.account}으로 로그인합니다. 「캐릭터를 연동해 주세요」가 보이면 <b>연동</b>을 누릅니다.</li>
        <li><b>F12</b>로 개발자 도구를 열고 위쪽 탭에서 <b>Console</b>(한국어 화면은 <b>콘솔</b>)을 누릅니다. 탭이 안 보이면 <b>»</b>를 눌러 찾습니다.
            화면이 「Paused in debugger」(디버거에서 일시중지됨)로 멈추면 <b>Ctrl + F8</b> → <b>F8</b>.</li>
        <li>아래 <b>「명령 복사」</b>를 누르고 → 콘솔 맨 아래 <b>&gt;</b> 옆 빈칸을 클릭 → <b>Ctrl + V</b> → <b>Enter</b>.<br>
            <code class="lh-cmd">${LOGIN_INFO_CMD}</code> <button type="button" class="btn small" data-copy-login-cmd>명령 복사</button>
            <ul class="lh-cases">
                <li><b>붙여넣기가 안 되고 경고문이 나오면</b>: 그 빈칸에 <code>붙여넣기 허용</code>을 <b>직접 타이핑</b>하고 Enter → 다시 Ctrl + V → Enter.
                    <span class="muted">(경고문에 <code>{PH1}</code>이라고 나와도 똑같이 <code>붙여넣기 허용</code>. 영어 화면만 <code>allow pasting</code> — 한국어 화면에서 이걸 치면 빨간 SyntaxError가 납니다)</span></li>
                <li><code>'복사 완료'</code>가 나오면 <b>성공</b>. 필요한 로그인 항목만 클립보드에 들어갔습니다 (값이 화면에 안 나오는 게 정상).</li>
                <li>빨간 오류(<code>TypeError … null</code>)가 나오면 로그인이 안 된 상태 → 블라블라에 로그인됐는지 확인 → F5 → 다시.</li>
            </ul>
            <span class="muted">명령은 다시 로그인에 필요한 항목만 골라 복사합니다 (구글 이메일·구글 토큰 같은 건 빼고). 그래서 Cloudflare 한도(5.1kB)에도 걸리지 않습니다.</span></li>
        <li><b>Cloudflare 대시보드</b> → Workers &amp; Pages → <b>my-nikke</b> → 위쪽 <b>Settings</b> → <b>Variables and Secrets</b> → ${t.secret} 줄의 <b>연필(편집)</b> → Value 칸에 <b>Ctrl + V</b> → <b>Deploy</b>.<br>
            <span class="muted">비밀값이라 원래 값은 안 보이는 게 정상입니다. 붙여넣은 값이 <code>{"openid":…</code>처럼 <b>{</b>로 시작하는 200자 안팎 글이면 맞아요. 예전 cookie 자리에 그대로 덮어쓰면 됩니다.<br>
            「<b>too large</b> … exceeds the limit」 오류가 나오면 예전 명령으로 복사한 것 → 허브를 <b>Ctrl + F5</b>로 새로고침하고 새 「명령 복사」로 4번을 다시 하세요.</span></li>
        <li><b>블라블라에서 로그아웃하지 말고</b> 시크릿 창을 그냥 닫습니다 (로그아웃하면 그 토큰이 바로 무효).</li>
        <li>허브 홈 경고의 「지금 다시 확인」 → 경고가 사라지면 끝. 토큰 만료일이 다가오면 홈 화면이 3일 전부터 알려 줍니다.</li>
    </ol>
    <details class="lh-old"><summary>예전 방법 <small class="muted">Network 탭 cookie 복사 — 새 방법이 안 될 때만</small></summary>
    <ol>
        <li>위 1~3번처럼 시크릿 창에서 로그인하고 F12를 엽니다.</li>
        <li><b>Network</b> 탭 → 「<b>Disable cache</b>」 체크 → 필터 <b>Fetch/XHR</b> → <b>F5</b> → 목록에서 <code>GetSavedRoleInfo</code> 클릭 → Headers → Request Headers의 <b>Cookie</b> 값 우클릭 → <b>Copy value</b>.<br>
            <code>game_token=</code>과 <code>game_openid=</code>이 들어 있으면 OK. 「Provisional headers are shown」만 보이면 다른 <code>Get…</code> 요청을 누릅니다.
            <span class="muted">(Console의 <code>copy(document.cookie)</code>로는 로그인 토큰이 안 나와서 쓸 수 없음)</span></li>
        <li>위 5~7번과 같이 Cloudflare에 넣고, 로그아웃하지 말고 창을 닫고, 홈에서 확인합니다.</li>
    </ol>
    <p class="muted">이 cookie는 블라블라 세션이라 세션이 끊기면 다시 넣어야 할 수 있습니다. 새 방법을 쓰면 이 일이 거의 없어집니다.</p></details>
    <p class="muted">로그인 정보·cookie는 계정 로그인 값이라 채팅이나 다른 곳에 올리지 마세요. Cloudflare 비밀값에만 넣습니다.</p></details>`;
}

// 「명령 복사」 버튼 (도감·유니온 탭 어디서든)
let wired = false;
export function wireLoginHelp() {
    if (wired) return;
    wired = true;
    document.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-copy-login-cmd]");
        if (!b) return;
        try { await navigator.clipboard.writeText(LOGIN_INFO_CMD); b.textContent = "복사됨 ✓"; }
        catch { b.textContent = "직접 드래그해서 복사해 주세요"; }
        setTimeout(() => (b.textContent = "명령 복사"), 2000);
    });
}

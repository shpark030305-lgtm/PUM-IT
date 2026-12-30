const $ = (s) => document.querySelector(s),
  I = (n) => icons[n],
  won = (n) => n.toLocaleString("ko-KR") + "원";
const escapeText = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const tabs = ["홈", "자원등록", "공유마켓", "회복현황", "내 정보"],
  symbols = ["house", "clipboard-list", "store", "refresh-cw", "user-round"];
const cats = ["객실", "주방", "식자재", "비품", "보관공간"],
  pics = [
    "bed-double",
    "cooking-pot",
    "shopping-basket",
    "package",
    "warehouse",
  ];
function toast(s) {
  clearTimeout(timer);
  $("#toast").textContent = s;
  timer = setTimeout(() => ($("#toast").textContent = ""), 2600);
}
function modal(title, html) {
  dlg.innerHTML =
    '<div class="row"><h2>' +
    title +
    '</h2><button aria-label="닫기" onclick="dlg.close()">' +
    I("x") +
    "</button></div>" +
    html;
  dlg.showModal();
  dlg.scrollTop = 0;
}
function act(label, fn, cls = "primary") {
  return (
    '<button class="' + cls + '" onclick="' + fn + '">' + label + "</button>"
  );
}
function box(i) {
  return '<span class="box c' + i + '">' + I(pics[i]) + "</span>";
}
function line(a, b) {
  return '<div class="line"><span>' + a + "</span><b>" + b + "</b></div>";
}
function heading(t, s) {
  return "<h1>" + t + "</h1><p>" + s + "</p>";
}
function go(n) {
  if (!d) return auth();
  dlg.close();
  page = n;
  cat = -1;
  query = "";
  render();
  main.scrollTop = 0;
}
function render() {
  $("nav").innerHTML = tabs
    .map((t, i) =>
      act(I(symbols[i]) + t, "go(" + i + ")", page === i ? "active" : ""),
    )
    .join("");
  $("#steps").innerHTML = ["자원 사전 약정", "공유마켓 전환", "회복 자본 순환"]
    .map((s, i) =>
      act(
        "<strong>0" + (i + 1) + "</strong>" + s + I("chevron-right"),
        "go(" + (i + 1) + ")",
        page === i + 1 ? "active" : "",
      ),
    )
    .join("");
  main.innerHTML = [home, register, market, recovery, profile][page]();
}
function home() {
  return `<section class="hero"><label>●　경주 상인 네트워크</label><h2>함께 나누는 자원,<br>다시 웃는 경주</h2>${act("자원 등록하기 " + I("chevron-right"), "edit()", "white")}</section>
<div class="summary">${[
    ["내 자원", d.mine.length + "개", 1],
    ["내 거래", d.records.length + "건", 4],
    ["지역 회복기금", won(fund()), 3],
  ]
    .map(([a, b, n]) =>
      act("<small>" + a + "</small><b>" + b + "</b>", "go(" + n + ")", ""),
    )
    .join("")}</div>
<div class="row"><h2>자원 둘러보기</h2></div><div class="cats">${cats.map((c, i) => act(box(i) + c, "go(2);filterCat(" + i + ")", "")).join("")}</div>
<div class="row"><h2>우리 동네 공유마켓</h2>${act("전체보기 " + I("chevron-right"), "go(2)", "link")}</div>${cards(3)}${act("거래 관리", "go(4)", "soft")}`;
}
function register() {
  return (
    heading("자원 사전 약정", "평소에 이용료와 보상 기준을 정해 두세요.") +
    act(I("plus") + " 자원 등록하기", "edit()") +
    "<h2>내 자원 " +
    d.mine.length +
    "개</h2>" +
    myResources() +
    "<section><b>공유 전 확인 사항</b><p>등록한 자원을 선택하고 안전 상태를 확인해 공개하세요. 약정 수정이나 이용 완료 후에는 다시 공개해야 합니다.</p></section>"
  );
}
function myResources() {
  return (
    d.mine
      .map((r, k) =>
        act(
          box(r.i) +
            "<div><b>" +
            escapeText(r.t) +
            "</b><small>" +
            escapeText(r.a) +
            " · " +
            won(r.p) +
            "/회</small></div><label>" +
            labels[r.status] +
            "</label>",
          "mine(" + k + ")",
          "card",
        ),
      )
      .join("") || "<p>아직 등록한 자원이 없어요.</p>"
  );
}
function edit(k = -1) {
  const r = d.mine[k] || { i: 1, t: "", a: "", p: 12000 };
  modal(
    "자원 " + (k < 0 ? "등록" : "수정"),
    `<form id="resource">자원 종류<select name="kind">${cats.map((c, i) => "<option " + (r.i === i ? "selected" : "") + ">" + c + "</option>").join("")}</select>
자원 이름<input required pattern=".*\\S.*" maxlength="30" name="title" placeholder="예) 한옥 주방 조리대" value="${escapeText(r.t)}">
이용 가능 시간과 조건<input required pattern=".*\\S.*" maxlength="50" name="hours" placeholder="예) 평일 15–18시" value="${escapeText(r.a)}">
1회 사용료 (원)<input required name="price" type="number" min="100" max="10000000" value="${r.p}">
<section>이용자는 파손 시 실비를 보상하고, 신청자는 이용 완료 전까지 취소할 수 있습니다. 거래액의 2%를 모의 적립합니다.</section>
<label><input required type="checkbox"> 위 조건으로 사전 약정합니다.</label><button class="primary">약정 저장</button></form>`,
  );
  $("#resource").onsubmit = (e) => {
    e.preventDefault();
    const f = e.target.elements;

    const body = {
      title: f.title.value,
      hours: f.hours.value,
      price: Number(f.price.value),
      category: f.kind.selectedIndex,
      agreed: true,
    };
    send(
      k < 0 ? "resources" : "resources/" + r.id + "?version=" + r.v,
      body,
      1,
      k < 0 ? "POST" : "PUT",
    );
  };
}
function filters() {
  return ["전체", ...cats]
    .map((c, i) =>
      act(c, "filterCat(" + (i - 1) + ")", cat === i - 1 ? "active" : ""),
    )
    .join("");
}
function filterCat(i) {
  cat = i;
  $("#filters").innerHTML = filters();
  $("#list").innerHTML = cards();
}
let d = null,
  page = 0,
  cat = -1,
  query = "",
  timer,
  busy = false,
  seq = 0;
const dlg = $("dialog"),
  main = $("main"),
  fund = () => d.fund,
  E = escapeText;
const labels = {
  draft: "비공개",
  open: "공개 중",
  pending: "승인 대기",
  approved: "이용 중",
  done: "거래 완료",
  cancelled: "취소",
  rejected: "거절",
};
function auth(signup = false) {
  d = null;
  dlg.close();
  $("nav").innerHTML = "";
  $("#steps").innerHTML = "";
  page = 0;
  main.innerHTML =
    '<section class="hero"><label>●　경주 상인 네트워크</label><h2>함께 나누는 자원,<br>다시 웃는 경주</h2></section>' +
    heading(
      signup ? "상인 회원가입" : "상인 로그인",
      "경주 지역의 다른 상인과 자원을 나눠 보세요.",
    ) +
    '<form id="account">' +
    (signup
      ? '상호<input required name="shop" maxlength="30" placeholder="예) 황남밥상">'
      : "") +
    '아이디<input name="login" autocomplete="username" required pattern="[a-zA-Z0-9_]{4,40}" placeholder="영문, 숫자, 밑줄 4~40자">비밀번호<input type="password" name="password" autocomplete="' +
    (signup ? "new" : "current") +
    '-password" required minlength="10" maxlength="128" placeholder="10자 이상"><button class="primary">' +
    (signup ? "가입하고 시작하기" : "로그인") +
    "</button></form>" +
    act(
      signup ? "로그인으로 돌아가기" : "처음이신가요? 회원가입",
      "auth(" + !signup + ")",
      "soft",
    ) +
    "<small>기금과 결제는 모의 계산입니다. 실제 송금은 발생하지 않습니다.</small>";
  $("#account").onsubmit = (e) => {
    e.preventDefault();
    send(
      signup ? "signup" : "login",
      Object.fromEntries(new FormData(e.target)),
      0,
    );
  };
}
async function api(path, body, method) {
  const res = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Pum": "1" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.json();
  if (res.status === 401 && path !== "login") auth();
  if (!res.ok)
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "입력 값과 길이를 확인해 주세요.",
    );
  return data;
}
function errorMsg(e) {
  const msg = e instanceof TypeError ? "서버 연결을 확인해 주세요." : e.message;
  if (dlg.open) {
    dlg.querySelector(".err")?.remove();
    const p = document.createElement("p");
    p.className = "err";
    p.textContent = msg;
    dlg.append(p);
    p.scrollIntoView();
  } else toast(msg);
}
async function refresh(n = page, quiet = false) {
  const id = ++seq;
  try {
    const state = await api("state");
    if (
      id !== seq ||
      (quiet &&
        (dlg.open || busy || document.activeElement.tagName === "INPUT"))
    )
      return;
    state.mine = state.items.filter((r) => r.own);
    if (quiet && JSON.stringify(d) === JSON.stringify(state)) return;
    d = state;
    if (quiet) {
      let y = main.scrollTop;
      render();
      main.scrollTop = y;
    } else go(n);
  } catch (e) {
    if (!quiet) errorMsg(e);
  }
}
async function send(path, body, n = page, method = "POST") {
  if (busy) return;
  busy = true;
  seq++;
  try {
    await api(path, body, method);
    dlg.close();
    if (path === "logout") auth();
    else await refresh(n);
  } catch (e) {
    errorMsg(e);
  } finally {
    busy = false;
  }
}
function cards(limit = 200) {
  return (
    d.items
      .filter(
        (r) =>
          r.status === "open" &&
          (cat < 0 || cat === r.i) &&
          [r.t, r.shop, cats[r.i]].join(" ").includes(query),
      )
      .slice(0, limit)
      .map((r) =>
        act(
          box(r.i) +
            "<div><b>" +
            E(r.t) +
            "</b><small>" +
            E(r.shop) +
            "</small><strong>" +
            won(r.p) +
            " / 회</strong></div><label>" +
            (r.own ? "내 자원" : "신청 가능") +
            "</label>",
          r.own ? "mine(" + d.mine.indexOf(r) + ")" : "detail(" + r.id + ")",
          "card",
        ),
      )
      .join("") ||
    "<section><b>공개된 자원이 없어요</b><p>자원을 등록한 뒤 내 자원에서 안전 상태를 직접 확인하고 공개하세요.</p>" +
      act("내 자원 관리", "go(1)", "link") +
      "</section>"
  );
}
function manage(r, action, title) {
  return act(
    title,
    "send('resources/" +
      r.id +
      "/" +
      action +
      "?version=" +
      r.v +
      "',undefined," +
      (action === "request" ? 4 : 1) +
      ")",
    action === "remove" ? "link" : "primary",
  );
}
function mine(k) {
  const r = d.mine[k],
    available = ["draft", "open"].includes(r.status);
  modal(
    E(r.t),
    line("이용 조건", E(r.a)) +
      line("사용료", won(r.p) + "/회") +
      (available
        ? (r.status === "draft"
            ? "<p>안전 상태는 제공자가 직접 확인합니다. 공개하면 다른 회원이 신청할 수 있어요.</p>" +
              manage(r, "attest", "안전 상태를 확인하고 공개")
            : manage(r, "hide", "공개 중단")) +
          act("약정 수정", "edit(" + k + ")", "soft") +
          act("약정 철회", "confirmRemove(" + k + ")", "link")
        : act("거래 관리", "go(4)")),
  );
}
function confirmRemove(k) {
  modal("약정을 철회할까요?", manage(d.mine[k], "remove", "철회 확정"));
}
function detail(id) {
  const r = d.items.find((x) => x.id === id);
  modal(
    E(r.t),
    line("제공 상점", E(r.shop)) +
      line("이용 조건", E(r.a)) +
      line("1회 사용료", won(r.p)) +
      "<p>제공자가 안전 상태를 직접 확인했습니다. 파손 시 실비 보상 조건이며 실제 결제는 진행되지 않습니다.</p>" +
      manage(r, "request", "조건에 동의하고 이용 신청"),
  );
}
function market() {
  return (
    heading(
      "공유마켓",
      "제공자가 직접 확인한 자원을 한 번에 한 팀이 신청할 수 있어요.",
    ) +
    act(I("refresh-cw") + " 목록 새로고침", "refresh()", "link") +
    '<input type="search" placeholder="자원, 상호 검색" value="' +
    E(query) +
    '" oninput="query=this.value.trim();filterCat(cat)"><div id="filters">' +
    filters() +
    '</div><div id="list">' +
    cards() +
    "</div>"
  );
}
function recovery() {
  return (
    heading(
      "회복 자본 순환",
      "전체 회원의 이용 완료 내역을 기준으로 계산합니다.",
    ) +
    '<section class="blue">지역 회복기금 · 모의 적립<h1>' +
    won(d.fund) +
    "</h1>완료 거래 " +
    d.count +
    "건　·　상인 계정 " +
    d.shops +
    '개</section><h2>기금 사용 계획</h2><div class="bar"></div>' +
    line("위기 대비 70%", won(Math.round(d.fund * 0.7))) +
    line("공동 마케팅 30%", won(d.fund - Math.round(d.fund * 0.7))) +
    "<p>거래액의 2%를 원 단위로 반올림해 집계합니다. 실제 결제나 기금 이체는 발생하지 않아요.</p><h2>기업 공동구매</h2><p>답례품 공급 희망 여부를 기록합니다. 외부 기업에 자동 전송되지 않아요.</p>" +
    act(
      d.joined ? "참여 신청 취소" : "참여 희망 등록",
      "send('group/" + !d.joined + "',undefined,3,'PUT')",
      "soft",
    )
  );
}
function record(b) {
  const btn = (label, action, style = "primary") =>
    act(label, "send('bookings/" + b.id + "/" + action + "')", style);
  let actions = "";
  if (b.selling && b.status === "pending")
    actions = btn("신청 승인", "approve") + btn("거절", "reject", "soft");
  if (!b.selling) {
    if (b.status === "approved")
      actions = btn("모의 결제 및 이용 완료", "complete");
    if (["approved", "pending"].includes(b.status))
      actions += btn("신청 취소", "cancel", "soft");
  }
  return (
    "<section><small>" +
    (b.selling ? "제공" : "신청") +
    " · " +
    new Date(b.created * 1000).toLocaleDateString("ko-KR") +
    " · " +
    E(b.shop) +
    "</small><h3>" +
    E(b.title) +
    "</h3><small>" +
    E(b.hours) +
    "</small>" +
    line(labels[b.status], won(b.total)) +
    (b.status === "done" ? line("모의 적립", won(b.share)) : "") +
    actions +
    "</section>"
  );
}
function profile() {
  return (
    heading(E(d.name), "상인 계정 · 경주시") +
    act("로그아웃", "send('logout')", "soft") +
    '<div class="row"><h2>거래 관리</h2>' +
    act("새로고침", "refresh()", "link") +
    "</div>" +
    (d.records.map(record).join("") ||
      "<p>아직 신청하거나 받은 거래가 없습니다.</p>")
  );
}
function alerts() {
  if (!d) return auth();
  go(4);
  refresh();
}
$("#bell").innerHTML = I("bell");
document
  .querySelectorAll(".logo")
  .forEach(
    (el) => (el.innerHTML = I("handshake") + "품앗이 <span>PUM-IT</span>"),
  );
main.innerHTML =
  "<p>상점 정보를 불러오는 중입니다.</p>" + act("다시 시도", "refresh()");
refresh();
setInterval(() => {
  if (d && !document.hidden && !busy && !dlg.open) refresh(page, true);
}, 8000);

// เลขเวอร์ชันที่ตัวโหลด (index.html) ส่งมา — ใช้โหลดไฟล์ลูกให้เป็นฉบับเดียวกัน ไม่ใช้ของเก่าที่มือถือจำไว้
const APP_V = new URL(import.meta.url).searchParams.get("v") || String(Date.now());
const { parseSlipText, parseSlipQr, mergeSlip, checkReceiver } = await import(`./slip-parse.js?v=${encodeURIComponent(APP_V)}`);

const CFG = window.VO_CONFIG;
const $app = document.getElementById("app");
let idToken = null;
let me = null;
let houseId = null;
let flash = null;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const baht = (v) => (v === null || v === undefined || v === "" ? "-" : Number(v).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const TH_M = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const thDate = (iso) => {
  if (!iso) return "-";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00+07:00" : iso);
  return `${d.getDate()} ${TH_M[d.getMonth()]} ${d.getFullYear() + 543}`;
};
const thDateTime = (iso) => (iso ? `${thDate(iso)} ${new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}` : "-");
const STATUS = {
  NEW: ["รอนิติฯ รับเรื่อง", ""],
  WAIT_CASH: ["รอนิติฯ ยืนยันรับเงินสด", "b-warn"],
  WAIT_REVIEW: ["รอนิติฯ ตรวจสอบ", "b-warn"],
  ACCEPTED: ["รับเงินแล้ว ออกใบเสร็จ", "b-ok"],
  IN_APPROVAL: ["รออนุมัติ", "b-warn"],
  APPROVED: ["อนุมัติแล้ว", "b-ok"],
  RETURNED: ["ส่งกลับ", "b-bad"],
  REJECTED: ["ไม่อนุมัติ", "b-bad"],
  CANCELLED: ["ยกเลิก", "b-bad"],
  INVALID: ["ไม่ผ่านการตรวจ", "b-bad"],
  RECEIVED: ["นิติฯ รับเรื่องแล้ว", "b-warn"],
  DONE: ["ดำเนินการแล้ว", "b-ok"],
  ACTIVE: ["ผูกแล้ว", "b-ok"],
};
const MONTH_TH = { FULL: "ครบ", PARTIAL: "บางส่วน", OVERDUE: "ค้าง", DUE: "รอชำระ", FUTURE: "ล่วงหน้า", NONE: "-" };
const PLAN_TH = { M1: "รายเดือน", M6: "ราย 6 เดือน", M12: "รายปี" };
// ปุ่มเลือกไฟล์ — หน้าตาเดียวกันทุกหน้า (input จริงซ่อนไว้ กดที่ปุ่ม)
const filePick = (id, accept, label = "เลือกไฟล์") =>
  `<div class="filepick"><input type="file" id="${id}" accept="${accept}" class="filepick-input" /><label for="${id}" class="filepick-btn"><img src="${MASCOT("attach")}" alt="" />${esc(label)}</label><span class="filepick-name" data-for="${id}">ยังไม่ได้เลือกไฟล์</span></div>`;
document.addEventListener("change", (e) => {
  const t = e.target;
  if (!(t instanceof HTMLInputElement) || t.type !== "file") return;
  const sp = document.querySelector(`.filepick-name[data-for="${t.id}"]`);
  if (sp) {
    sp.textContent = t.files?.[0]?.name || "ยังไม่ได้เลือกไฟล์";
    sp.classList.toggle("has", !!t.files?.length);
  }
});
// ความถี่ที่นิติฯ ซิงก์ข้อมูล (ตั้งในโปรแกรม) เช่น "อัปเดตทุก 5 นาที เมื่อนิติฯ เปิดระบบ"
const syncText = () => {
  const m = Number(me?.village?.sync_minutes || 0);
  if (!m) return "อัปเดตเมื่อนิติฯ ซิงก์ข้อมูล";
  return `อัปเดตทุก ${m % 60 === 0 ? `${m / 60} ชม.` : `${m} นาที`} เมื่อนิติฯ เปิดระบบ`;
};
const badge = (s) => `<span class="badge ${STATUS[s]?.[1] ?? ""}">${esc(STATUS[s]?.[0] ?? s)}</span>`;

async function api(action, payload = {}) {
  const res = await fetch(CFG.API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" }, // ไม่มี preflight
    body: JSON.stringify({ action, idToken, ...payload }),
  });
  const data = await res.json();
  if (!data.ok) {
    if (data.code === "AUTH") {
      // ใน LINE (LIFF browser) ไม่ต้อง login ใหม่ — โหลดหน้าใหม่ครั้งเดียวเพื่อรับ token ใหม่
      if (liff.isInClient()) {
        if (!sessionStorage.getItem("vo_reloaded")) {
          sessionStorage.setItem("vo_reloaded", "1");
          location.reload();
        }
        throw new Error("กรุณาปิดหน้านี้แล้วเปิดจากเมนูใน LINE อีกครั้ง");
      }
      liff.logout();
      liff.login({ redirectUri: location.href });
    }
    throw new Error(data.error || "ระบบขัดข้อง");
  }
  sessionStorage.removeItem("vo_reloaded");
  return data;
}

async function load() {
  me = await api("me");
  document.getElementById("village").textContent = me.village?.name || "นิติบุคคลหมู่บ้าน";
  document.getElementById("asof").textContent = me.as_of ? `ข้อมูล ณ ${thDateTime(me.as_of)} (${syncText()})` : "ยังไม่มีข้อมูลจากนิติฯ";
  if (!houseId || !me.houses.some((h) => h.house_id === houseId)) houseId = me.houses[0]?.house_id ?? null;
}

const house = () => me.houses.find((h) => h.house_id === houseId);
const msg = () => (flash ? `<div class="alert ${flash[0]}">${flash[0] === "ok" ? `<img src="${MASCOT("success")}" alt="" />` : flash[0] === "err" ? `<img src="${MASCOT("error")}" alt="" />` : ""}${esc(flash[1])}</div>` : "");
// ───── น้องบ้านจัง (มาสคอตของหมู่บ้าน) — ท่าทางตามเมนู ─────
// เวอร์ชันรูป: เปลี่ยนเมื่อเปลี่ยนรูปน้องบ้านจัง เพื่อไม่ให้ LINE ใช้รูปเก่าที่จำไว้ (cache)
const ASSET_V = "20261221";
const MASCOT = (pose) => `mascot-${pose}.png?v=${ASSET_V}`;

// ───── โครงหน้า (ส่วนหัว + เมนูล่าง) — สร้างที่นี่ เพื่อให้ index.html เป็นตัวโหลดที่ไม่ต้องแก้อีก ─────
(function shell() {
  // index.html ฉบับเก่าที่มือถือยังจำไว้ (มี CSS ในตัว ไม่มี style.css) → เติม style.css ให้
  if (!document.querySelector('link[href^="style.css"]')) {
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = `style.css?v=${encodeURIComponent(APP_V)}`;
    document.head.appendChild(l);
  }
  const app = document.getElementById("app");
  if (!document.querySelector("body > header"))
    app.insertAdjacentHTML(
      "beforebegin",
      `<header>
    <div class="ava"><img src="${MASCOT("wave")}" alt="น้องบ้านจัง" /></div>
    <div class="hd"><div class="t" id="village">นิติบุคคลหมู่บ้าน</div><div class="s" id="asof">กำลังโหลด…</div></div>
    <a class="bell hidden" id="bell" href="#notices" aria-label="แจ้งเตือน"><img src="${MASCOT("bell")}" alt="" /><span class="bd hidden" id="bellCount">0</span></a>
  </header>`,
    );
  if (!document.getElementById("nav"))
    app.insertAdjacentHTML(
      "afterend",
      `<nav id="nav" class="hidden">
    <a href="#home" data-v="home"><img src="${MASCOT("home")}" alt="" />หน้าแรก</a>
    <a href="#contact" data-v="contact"><img src="${MASCOT("contact")}" alt="" />ติดต่อนิติฯ</a>
    <a href="#balance" data-v="pay" class="fab"><span class="c"><img src="${MASCOT("pay")}" alt="" /></span>แจ้งชำระ</a>
    <a href="#support" data-v="support"><img src="${MASCOT("admin")}" alt="" />ติดต่อแอดมิน</a>
    <a href="#profile" data-v="profile"><img src="${MASCOT("profile")}" alt="" />โปรไฟล์</a>
  </nav>`,
    );
  if (app.querySelector(".boot")) app.innerHTML = `<div class="loadbox"><img src="${MASCOT("loading")}" alt="" /><div>น้องบ้านจังกำลังเปิดข้อมูลให้…</div></div>`;
})();
const hero = (pose, html, small) => `<div class="hero${small ? " sm" : ""}"><img src="${MASCOT(pose)}" alt="น้องบ้านจัง" /><div class="bubble">${html}</div></div>`;
const emptyBox = (text) => `<div class="empty"><img src="${MASCOT("empty")}" alt="" /><div>${esc(text)}</div></div>`;
function setFlash(kind, text) {
  flash = [kind, text];
}

function houseSelect() {
  if (me.houses.length <= 1) return `<div class="muted">บ้านเลขที่ <b>${esc(house()?.house_no)}</b></div>`;
  return `<select id="hsel">${me.houses.map((h) => `<option value="${h.house_id}" ${h.house_id === houseId ? "selected" : ""}>บ้าน ${esc(h.house_no)}</option>`).join("")}</select>`;
}
function bindHouseSelect() {
  const s = document.getElementById("hsel");
  if (s) s.onchange = () => {
    houseId = Number(s.value);
    render();
  };
}

// ───────────── เจ้าหน้าที่/กรรมการนิติฯ ─────────────
// สิทธิ์แยกรายคน (Admin ตั้งในโปรแกรม → LINE OA → LINE เจ้าหน้าที่ · ค่าเริ่มต้นปิดทั้งหมด)
const STAFF_TILES = [
  { perm: "inbox", v: "staff-inbox", pose: "discount", t: "คำขอส่วนลด", s: "ส่งเข้าอนุมัติ (Admin)" },
  { perm: "approve", v: "staff-approvals", pose: "sign", t: "อนุมัติคำขอ", s: "คิวอนุมัติของนิติฯ" },
  { perm: "debt", v: "staff-debt", pose: "balance", t: "ยอดค้างชำระ", s: "รายบ้าน · เดือนที่ค้าง" },
  { perm: "monthly", v: "staff-monthly", pose: "receipts", t: "สรุปรายเดือน", s: "จ่ายแล้ว · ค้างกี่หลัง" },
  { perm: "profiles", v: "directory", pose: "directory", t: "โปรไฟล์ลูกบ้าน", s: "ชื่อ · ซอย · การพักอาศัย" },
  { perm: "res_phones", v: "directory", pose: "contact", t: "เบอร์ลูกบ้าน", s: "ค้นหาชื่อ / บ้าน / เบอร์" },
  { perm: "phones", v: "staff-phones", pose: "phone", t: "เบอร์ภายใน", s: "สำหรับงานนิติฯ" },
];
const staffPerm = (k) => !!me.staff?.perms?.[k];
function staffCard() {
  if (me.staff) {
    const n = Number(me.staff.approvals || 0) + Number(me.staff.inbox || 0);
    return `<div class="card"><h2>สำหรับเจ้าหน้าที่นิติฯ</h2><div class="muted">ผูกกับบัญชี ${esc(me.staff.name)}</div>
      <button onclick="location.hash='#staff'">เมนูเจ้าหน้าที่${n ? ` <span class="badge b-bad">${n}</span>` : ""}</button></div>`;
  }
  return `<details class="card"><summary class="muted">สำหรับเจ้าหน้าที่/กรรมการนิติฯ: ผูก LINE กับบัญชีผู้ใช้</summary>
    ${me.staff_pending ? `<div class="alert info" style="margin-top:8px">รอนิติฯ ยืนยันในรอบซิงก์ถัดไป</div>` : ""}
    <label>โค้ดเจ้าหน้าที่ (จากผู้ดูแลระบบ)</label><input id="staffCode" placeholder="เช่น ABCD-EFGH" maxlength="12" style="text-transform:uppercase;letter-spacing:2px" />
    <button class="ghost" id="btnStaff">ผูก LINE เจ้าหน้าที่</button></details>`;
}
function bindStaffCard() {
  const b = document.getElementById("btnStaff");
  if (!b) return;
  b.onclick = async (e) => {
    e.target.disabled = true;
    try {
      await api("staffLink", { code: document.getElementById("staffCode").value });
      setFlash("ok", "ส่งคำขอผูก LINE เจ้าหน้าที่แล้ว — ใช้งานได้หลังนิติฯ ซิงก์ข้อมูลรอบถัดไป");
      await load();
      render();
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
}
const staffOnly = () => `${msg()}<div class="card"><p class="muted">เฉพาะเจ้าหน้าที่/กรรมการนิติฯ ที่ผูก LINE แล้ว</p></div>`;
const staffNoPerm = (what) => `${msg()}${hero("info", `บัญชีนี้ยังไม่ได้รับสิทธิ์ดู<b>${esc(what)}</b> ติดต่อแอดมินนิติฯ เพื่อเปิดสิทธิ์ครับ`)}<button class="ghost" onclick="location.hash='#staff'">กลับเมนูเจ้าหน้าที่</button>`;
const staffBack = `<button class="ghost" onclick="location.hash='#staff'" style="margin-top:4px">กลับเมนูเจ้าหน้าที่</button>`;
const staffNote = `<div class="muted" style="font-size:12.5px">ข้อมูลภายในนิติฯ ใช้เพื่องานนิติฯ เท่านั้น · ระบบบันทึกการเปิดดูทุกครั้ง · อัปเดตตามรอบซิงก์</div>`;

function viewStaff() {
  if (!me.staff) return staffOnly();
  // มีทั้งโปรไฟล์และเบอร์ลูกบ้าน → แสดงไทล์เดียว (หน้าเดียวกัน)
  const tiles = STAFF_TILES.filter((t) => staffPerm(t.perm) && !(t.perm === "res_phones" && staffPerm("profiles")));
  const n = Number(me.staff.approvals || 0);
  return `${msg()}${hero("admin", `สวัสดีครับคุณ<b>${esc(me.staff.name)}</b> เมนูสำหรับเจ้าหน้าที่/กรรมการนิติฯ ครับ`)}
    ${tiles.length
      ? `<div class="tiles">${tiles.map((t) => { const c = t.perm === "approve" ? n : t.perm === "inbox" ? Number(me.staff.inbox || 0) : 0; return `<a class="tile" href="#${t.v}">${mImg(t.pose)}<div><b>${t.t}${c ? ` <span class="badge b-bad">${c}</span>` : ""}</b><span>${t.s}</span></div></a>`; }).join("")}</div>`
      : `<div class="card"><p class="muted">บัญชีนี้ยังไม่ได้รับสิทธิ์ดูข้อมูลใดในเมนูเจ้าหน้าที่ — ติดต่อแอดมินนิติฯ เพื่อเปิดสิทธิ์</p></div>`}
    <div class="card">${staffNote}</div>`;
}

// 1) เบอร์ภายใน (สมุดผู้ติดต่อที่ไม่แสดงให้ลูกบ้าน)
function viewStaffPhones() {
  if (!me.staff) return staffOnly();
  if (!staffPerm("phones")) return staffNoPerm("เบอร์ภายใน");
  return `${msg()}${hero("phone", "เบอร์ติดต่อ<b>ภายในนิติฯ</b> ครับ", true)}<div class="card"><h2>เบอร์ภายใน</h2>${staffNote}<div id="spList" class="muted" style="margin-top:8px">กำลังโหลด…</div></div>${staffBack}`;
}
function bindStaffPhones() {
  const list = document.getElementById("spList");
  if (!list) return;
  api("staffData", { kind: "phones" })
    .then((r) => {
      const rows = r.contacts || [];
      list.innerHTML = rows.length
        ? rows.map((c) => `<div class="row" style="display:block"><b>${esc(c.name)}</b> <span class="muted">${esc(c.category)}${c.company ? ` · ${esc(c.company)}` : ""}</span>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">${[c.phone, c.phone2].filter(Boolean).map((p) => `<a class="callbtn" href="tel:${esc(tel(p))}">${esc(p)}</a>`).join("")}${c.line_id ? `<span class="muted">LINE: ${esc(c.line_id)}</span>` : ""}</div>
            ${c.hours || c.note ? `<div class="muted">${esc([c.hours, c.note].filter(Boolean).join(" · "))}</div>` : ""}</div>`).join("")
        : `<div class="muted">ยังไม่มีเบอร์ภายใน (ตั้งในโปรแกรม → สมุดผู้ติดต่อ → ไม่แสดงให้ลูกบ้าน)</div>`;
    })
    .catch((err) => (list.textContent = err.message));
}

// 2) โปรไฟล์ลูกบ้าน (ชื่อ · ความเกี่ยวข้อง · ซอย · การพักอาศัย · ประกาศขาย)
let dirData = null;
function viewDirectory() {
  if (!me.staff) return staffOnly();
  const pf = staffPerm("profiles");
  const ph = staffPerm("res_phones");
  if (!pf && !ph) return staffNoPerm("โปรไฟล์ลูกบ้าน");
  const title = pf ? (ph ? "โปรไฟล์และเบอร์ลูกบ้าน" : "โปรไฟล์ลูกบ้าน") : "เบอร์ลูกบ้าน";
  return `${msg()}${hero("directory", `${title} สำหรับงานนิติฯ เท่านั้นนะครับ`, true)}<div class="card"><h2>${title}</h2>
    ${staffNote}
    <input id="dirQ" placeholder="ค้นหา บ้านเลขที่ / ชื่อ${ph ? " / เบอร์" : ""}${pf ? " / ซอย / ประกาศขาย" : ""}" style="margin-top:8px" />
    ${pf ? `<div class="seg" style="margin:8px 0 0"><button class="ghost" data-dirf="sale">เฉพาะประกาศขาย</button><button class="ghost" data-dirf="">ทั้งหมด</button></div>` : ""}
    <div id="dirList" class="muted" style="margin-top:8px">กำลังโหลด…</div></div>${staffBack}`;
}
function bindDirectory() {
  if (!staffPerm("profiles") && !staffPerm("res_phones")) return;
  const list = document.getElementById("dirList");
  const q = document.getElementById("dirQ");
  let onlySale = false;
  const draw = () => {
    const k = q.value.trim().toLowerCase();
    const sale = onlySale || /ขาย/.test(k);
    const kd = k.replace(/\D/g, "");
    const rows = (dirData ?? []).filter((h) => (!sale || h.for_sale) && (!k || /ขาย/.test(k) || h.house_no.toLowerCase().includes(k) || String(h.soi || "").toLowerCase().includes(k) || soiLabel(h.soi).toLowerCase().includes(k)
      || h.people.some((p) => (p.name || "").toLowerCase().includes(k) || (kd.length >= 3 && String(p.mobile || "").replace(/\D/g, "").includes(kd)))));
    list.innerHTML = rows.length
      ? `<div class="muted" style="margin-bottom:4px">${rows.length} หลัง</div>` + rows.slice(0, 200).map((h) => `<div class="row" style="display:block"><b>บ้าน ${esc(h.house_no)}</b>${h.soi ? ` <span class="muted">${esc(soiLabel(h.soi))}</span>` : ""}
        <div style="margin-top:2px">${h.occupancy ? `<span class="badge">${esc(h.occupancy)}</span> ` : ""}${h.for_sale ? `<span class="badge b-warn">ประกาศขาย</span>` : ""}</div>
        ${h.people.length ? h.people.map((p) => `<div style="display:flex;justify-content:space-between;gap:8px;margin-top:4px"><div>${esc(p.name)} <span class="muted">${esc(REL_TH[p.relation] ?? "")}</span></div>${p.mobile ? `<a class="callbtn" href="tel:${esc(tel(p.mobile))}">${esc(p.mobile)}</a>` : ""}</div>`).join("") : `<div class="muted">ไม่มีข้อมูลผู้อยู่อาศัย</div>`}</div>`).join("")
      : `<div class="muted">ไม่พบ</div>`;
  };
  q.oninput = draw;
  document.querySelectorAll("[data-dirf]").forEach((b) => (b.onclick = () => {
    onlySale = b.dataset.dirf === "sale";
    document.querySelectorAll("[data-dirf]").forEach((x) => x.classList.toggle("ghost", x !== b));
    draw();
  }));
  if (dirData) return draw();
  api("directory", {})
    .then((r) => {
      dirData = r.houses;
      draw();
    })
    .catch((err) => (list.textContent = err.message));
}

// 3) Dashboard ยอดค้างชำระรายบ้าน
function viewStaffDebt() {
  if (!me.staff) return staffOnly();
  if (!staffPerm("debt")) return staffNoPerm("ยอดค้างชำระ");
  return `${msg()}${hero("balance", "สรุป<b>ยอดค้างชำระ</b>รายบ้านครับ", true)}<div id="sdBox"><div class="card muted">กำลังโหลด…</div></div>${staffBack}`;
}
function bindStaffDebt() {
  const box = document.getElementById("sdBox");
  if (!box) return;
  api("staffData", { kind: "debt" })
    .then((r) => {
      const b = r.board || { houses: [] };
      const hs = b.houses || [];
      const grp = (n) => hs.filter((h) => (n === 3 ? h.overdue_count >= 3 : h.overdue_count === n)).length;
      box.innerHTML = `<div class="card"><h2>ภาพรวม</h2>${staffNote}
          <div class="grid2" style="margin-top:8px">
            <div class="kpi"><span>บ้านที่มียอดค้าง</span><b>${hs.length} หลัง</b></div>
            <div class="kpi"><span>ยอดค้างรวม</span><b>${baht(b.total)}</b></div>
            <div class="kpi"><span>ค้าง 1 เดือน</span><b>${grp(1)} หลัง</b></div>
            <div class="kpi"><span>ค้าง 2 เดือน</span><b>${grp(2)} หลัง</b></div>
            <div class="kpi bad"><span>ค้าง 3 เดือนขึ้นไป</span><b>${grp(3)} หลัง</b></div>
            <div class="kpi"><span>ยังไม่เกินกำหนด</span><b>${grp(0)} หลัง</b></div>
          </div>
          <div class="muted" style="margin-top:6px">ข้อมูล ณ ${esc(thDate(b.as_of))}</div></div>
        <div class="card"><h2>รายบ้าน</h2><input id="sdQ" placeholder="ค้นหาบ้านเลขที่" />
          <div id="sdList" style="margin-top:8px"></div></div>`;
      const q = document.getElementById("sdQ");
      const draw = () => {
        const k = q.value.trim();
        const rows = hs.filter((h) => !k || h.house_no.includes(k));
        document.getElementById("sdList").innerHTML = rows.length
          ? rows.map((h) => `<div class="row" style="display:block"><div style="display:flex;justify-content:space-between;gap:8px"><b>บ้าน ${esc(h.house_no)}</b><b>${baht(h.outstanding)}</b></div>
              <div class="muted">${h.overdue_count ? `ค้าง ${h.overdue_count} เดือน` : "ยังไม่เกินกำหนด"}${h.months.length ? `: ${esc(h.months.join(", "))}` : ""}${h.opening ? ` · ยอดยกมา ${baht(h.opening.amount)}${h.opening.months ? ` (${h.opening.months} เดือน)` : ""}` : ""}</div></div>`).join("")
          : `<div class="muted">ไม่มีบ้านที่มียอดค้าง</div>`;
      };
      q.oninput = draw;
      draw();
    })
    .catch((err) => (box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`));
}

// 4) Dashboard สรุปรายเดือน
function viewStaffMonthly() {
  if (!me.staff) return staffOnly();
  if (!staffPerm("monthly")) return staffNoPerm("สรุปรายเดือน");
  return `${msg()}${hero("receipts", "สรุป<b>ค่าส่วนกลางรายเดือน</b> จ่ายแล้วกี่หลัง ค้างกี่หลังครับ", true)}<div id="smBox"><div class="card muted">กำลังโหลด…</div></div>${staffBack}`;
}
function bindStaffMonthly() {
  const box = document.getElementById("smBox");
  if (!box) return;
  api("staffData", { kind: "monthly" })
    .then((r) => {
      const b = r.board || { months: [] };
      const ms = b.months || [];
      if (!ms.length) return (box.innerHTML = `<div class="card"><p class="muted">ยังไม่มีการออกยอดค่าส่วนกลาง</p></div>`);
      const m0 = ms[0];
      const pct = (n) => (m0.billed ? Math.round((n * 100) / m0.billed) : 0);
      box.innerHTML = `<div class="card"><h2>${esc(m0.label)}</h2>${staffNote}
          <div class="bar" style="margin-top:8px"><i class="ok" style="width:${pct(m0.full)}%"></i><i class="part" style="width:${pct(m0.partial)}%"></i><i class="bad" style="width:${pct(m0.unpaid)}%"></i></div>
          <div class="grid2" style="margin-top:8px">
            <div class="kpi"><span>ออกยอด</span><b>${m0.billed} หลัง</b></div>
            <div class="kpi ok"><span>จ่ายครบ</span><b>${m0.full} หลัง</b></div>
            <div class="kpi"><span>จ่ายบางส่วน</span><b>${m0.partial} หลัง</b></div>
            <div class="kpi bad"><span>ค้างจ่าย</span><b>${m0.unpaid} หลัง</b></div>
            <div class="kpi"><span>รอชำระ (ยังไม่เกินกำหนด)</span><b>${m0.due} หลัง</b></div>
            <div class="kpi"><span>รับแล้ว / เรียกเก็บ</span><b>${baht(m0.paid)} / ${baht(m0.amount)}</b></div>
          </div>
          <div class="muted" style="margin-top:6px">ทั้งหมด ${b.houses} หลัง · ข้อมูล ณ ${esc(thDate(b.as_of))}</div></div>
        <div class="card"><h2>ย้อนหลัง</h2>
          <div style="overflow:auto"><table class="mtbl"><thead><tr><th>เดือน</th><th>ออกยอด</th><th>ครบ</th><th>บางส่วน</th><th>ค้าง</th><th>ค้าง (บาท)</th></tr></thead>
          <tbody>${ms.map((m) => `<tr><td>${esc(m.label)}</td><td>${m.billed}</td><td>${m.full}</td><td>${m.partial}</td><td>${m.unpaid}</td><td>${baht(m.outstanding)}</td></tr>`).join("")}</tbody></table></div></div>`;
    })
    .catch((err) => (box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`));
}

// 5) อนุมัติผ่าน LINE (มีผลในรอบซิงก์ · กติกาเดียวกับในโปรแกรม)
let apprData = null;
function viewStaffApprovals() {
  if (!me.staff) return staffOnly();
  if (!staffPerm("approve")) return staffNoPerm("คิวอนุมัติ");
  return `${msg()}${hero("sign", "คำขอที่<b>รออนุมัติ</b>ครับ กดแล้วจะมีผลในรอบซิงก์ถัดไป", true)}<div id="saBox"><div class="card muted">กำลังโหลด…</div></div>${staffBack}`;
}
const DEC_TH = { APPROVE: "อนุมัติ", RETURN: "ส่งกลับแก้ไข", REJECT: "ไม่อนุมัติ" };
function bindStaffApprovals() {
  const box = document.getElementById("saBox");
  if (!box) return;
  const draw = () => {
    const items = apprData.items || [];
    const recent = apprData.recent || [];
    box.innerHTML = (items.length
      ? items.map((a) => `<div class="card appr" data-id="${a.id}">
          <div style="display:flex;justify-content:space-between;gap:8px"><span class="badge">${esc(a.label)}</span><span class="muted">#${a.id}</span></div>
          <h2 style="margin-top:6px">${esc(a.title)}</h2>
          <div class="muted">ผู้ส่ง ${esc(a.requester)} · ${esc(thDateTime(a.requested_at))}${a.required > 1 ? ` · ต้องอนุมัติ ${a.required} คน (ได้แล้ว ${a.approvals})` : ""}</div>
          ${a.reason ? `<div class="muted">เหตุผลที่ส่ง: ${esc(a.reason)}</div>` : ""}
          ${(a.summary || []).length ? `<div class="kv">${a.summary.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>` : `<div class="muted" style="margin-top:6px">ดูรายละเอียดเต็มได้ในโปรแกรมนิติฯ</div>`}
          ${(a.files || []).length ? `<div style="margin-top:8px">${a.files.map((f) => `<button class="ghost afile" data-req="${a.id}" data-doc="${f.doc_id}" ${f.ready ? "" : "disabled"} style="width:auto;margin:2px 4px 2px 0;padding:6px 12px">📎 ${esc(f.name)}${f.ready ? "" : " (รอซิงก์)"}</button>`).join("")}</div>` : ""}
          ${a.own && !a.sent ? `<div class="alert info" style="margin-top:10px">คำขอนี้คุณเป็นผู้ส่ง — Super Admin อนุมัติเองได้ ต้องระบุเหตุผล</div>` : ""}
          ${a.sent
            ? `<div class="alert info" style="margin-top:10px">ส่งผลการพิจารณาแล้ว — รอซิงก์รอบถัดไป</div>`
            : `<label style="margin-top:10px">เหตุผล${a.approve_reason_required || a.own ? " (จำเป็นทุกกรณี)" : " (จำเป็นเมื่อส่งกลับ/ไม่อนุมัติ)"}</label>
              <textarea class="areason" rows="2" maxlength="500"></textarea>
              <div class="grid3" style="margin-top:8px">
                <button class="adec" data-dec="APPROVE">อนุมัติ</button>
                <button class="ghost adec" data-dec="RETURN">ส่งกลับ</button>
                <button class="ghost danger adec" data-dec="REJECT">ไม่อนุมัติ</button>
              </div>`}
        </div>`).join("")
      : `<div class="card">${hero("success", "ไม่มีคำขอที่รอคุณอนุมัติครับ", true)}</div>`)
      + (apprData.inbox && (apprData.inbox.requests || apprData.inbox.payments)
        ? `<div class="card"><h2>รอนิติฯ ตรวจในโปรแกรม</h2><div class="muted">คำขอจากลูกบ้านที่เจ้าหน้าที่ยังไม่ได้ตรวจและส่งเข้าคิวอนุมัติ — จะแสดงในหน้านี้เมื่อส่งเข้าคิวแล้ว</div>
            <div class="grid2" style="margin-top:8px"><div class="kpi"><span>คำขอจากลูกบ้าน</span><b>${apprData.inbox.requests} รายการ</b></div><div class="kpi"><span>ในนั้นเป็นคำขอส่วนลด</span><b>${apprData.inbox.discount} รายการ</b></div>
            ${apprData.inbox.payments ? `<div class="kpi"><span>แจ้งชำระรอตรวจ</span><b>${apprData.inbox.payments} รายการ</b></div>` : ""}</div></div>`
        : "")
      + (recent.length ? `<div class="card"><h2>ที่ส่งล่าสุด</h2>${recent.map((x) => `<div class="row" style="display:block"><b>#${esc(x.request_id)}</b> ${esc(x.decision)} <span class="badge ${x.status === "DONE" ? "b-ok" : x.status === "NEW" ? "b-warn" : "b-bad"}">${x.status === "NEW" ? "รอซิงก์" : x.status === "DONE" ? "สำเร็จ" : "ไม่สำเร็จ"}</span><div class="muted">${esc(thDateTime(x.created_at))}${x.note ? ` · ${esc(x.note)}` : ""}</div></div>`).join("")}</div>` : "");
    box.querySelectorAll(".afile").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await api("staffFile", { request_id: Number(b.dataset.req), doc_id: Number(b.dataset.doc) });
        await showFile(r.base64, r.mime, r.name);
      } catch (err) {
        setFlash("err", err.message);
        render();
      }
      b.disabled = false;
    }));
    box.querySelectorAll(".adec").forEach((b) => (b.onclick = async () => {
      const card = b.closest(".appr");
      const a = items.find((x) => String(x.id) === card.dataset.id);
      const reason = card.querySelector(".areason").value.trim();
      const dec = b.dataset.dec;
      if ((dec !== "APPROVE" || a.approve_reason_required || a.own) && !reason) {
        card.querySelector(".areason").focus();
        return setFlash("err", dec === "APPROVE" ? "การอนุมัติคำขอประเภทนี้ต้องระบุเหตุผล" : "การส่งกลับหรือไม่อนุมัติต้องระบุเหตุผล"), render();
      }
      if (!confirm(`${DEC_TH[dec]}คำขอ #${a.id}?\n${a.title}`)) return;
      card.querySelectorAll("button").forEach((x) => (x.disabled = true));
      try {
        await api("staffDecide", { request_id: a.id, version: a.version, decision: dec, reason });
        setFlash("ok", `ส่งผล "${DEC_TH[dec]}" คำขอ #${a.id} แล้ว — มีผลเมื่อนิติฯ ซิงก์รอบถัดไป`);
      } catch (err) {
        setFlash("err", err.message);
      }
      apprData = null;
      await load();
      render();
    }));
  };
  if (apprData) return draw();
  api("staffApprovals", {})
    .then((r) => {
      apprData = r;
      draw();
    })
    .catch((err) => (box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`));
}
// 7) Admin: คำขอส่วนลดจากลูกบ้าน → ส่งเข้าอนุมัติ / ไม่รับคำขอ (มีผลในรอบซิงก์)
let inboxData = null;
function viewStaffInbox() {
  if (!me.staff) return staffOnly();
  if (!staffPerm("inbox")) return staffNoPerm("คำขอส่วนลดที่รอส่งเข้าอนุมัติ");
  return `${msg()}${hero("discount", "คำขอ<b>ส่วนลดทำตามระเบียบ</b>จากลูกบ้าน ตรวจแบบฟอร์มแล้วส่งเข้าอนุมัติได้เลยครับ", true)}<div id="siBox"><div class="card muted">กำลังโหลด…</div></div>${staffBack}`;
}
function bindStaffInbox() {
  const box = document.getElementById("siBox");
  if (!box) return;
  const draw = () => {
    const items = inboxData.items || [];
    const p = inboxData.period || { from: "", to: "" };
    const recent = inboxData.recent || [];
    box.innerHTML = (items.length
      ? `<div class="card"><div class="muted">รอส่งเข้าอนุมัติ ${items.filter((x) => !x.sent).length} รายการ · ผู้อนุมัติ (คนละคนกับผู้ส่ง) จะอนุมัติในคิวอนุมัติ</div></div>` + items.map((x) => `<div class="card inb" data-src="${esc(x.source_id)}">
          <div style="display:flex;justify-content:space-between;gap:8px"><b>บ้าน ${esc(x.house_no)}</b><span class="muted">${esc(thDateTime(x.submitted_at))}</span></div>
          <div class="muted" style="white-space:pre-wrap;margin-top:4px">${esc(x.detail)}</div>
          <div style="margin-top:4px"><span class="badge">${x.sign_mode === "SIGNED" ? "เซ็นบนมือถือ" : x.sign_mode === "UPLOAD" ? "พิมพ์เซ็นแล้วอัปโหลด" : "แบบคำขอ"}</span></div>
          ${x.has_file ? `<button class="ghost ifile" style="width:auto;margin-top:8px;padding:6px 12px">📎 เปิดแบบฟอร์มที่แนบ</button>` : ""}
          ${x.sent
            ? `<div class="alert info" style="margin-top:10px">ส่งคำสั่ง "${x.sent_action === "REJECT" ? "ไม่รับคำขอ" : "ส่งเข้าอนุมัติ"}" แล้ว — รอซิงก์รอบถัดไป</div>`
            : `<div class="grid2" style="margin-top:10px"><div><label>มีผลตั้งแต่</label><input type="date" class="ifrom" value="${esc(p.from)}" /></div><div><label>ถึง (ไม่บังคับ)</label><input type="date" class="ito" value="${esc(p.to)}" /></div></div>
              <label>หมายเหตุ / เหตุผล</label><textarea class="inote" rows="2" maxlength="300" placeholder="ถึงผู้อนุมัติ · ถ้าไม่รับคำขอ ข้อความนี้จะแจ้งลูกบ้าน"></textarea>
              <div class="grid2" style="margin-top:8px"><button class="iact" data-act="SUBMIT">ส่งเข้าอนุมัติ</button><button class="ghost danger iact" data-act="REJECT">ไม่รับคำขอ</button></div>`}
        </div>`).join("")
      : `<div class="card">${hero("success", "ไม่มีคำขอส่วนลดที่รอส่งเข้าอนุมัติครับ", true)}</div>`)
      + (recent.length ? `<div class="card"><h2>ที่ส่งล่าสุด</h2>${recent.map((r) => `<div class="row" style="display:block"><b>บ้าน ${esc(r.house_no)}</b> ${esc(r.action)} <span class="badge ${r.status === "DONE" ? "b-ok" : r.status === "NEW" ? "b-warn" : "b-bad"}">${r.status === "NEW" ? "รอซิงก์" : r.status === "DONE" ? "สำเร็จ" : "ไม่สำเร็จ"}</span><div class="muted">${esc(thDateTime(r.created_at))}${r.note ? ` · ${esc(r.note)}` : ""}</div></div>`).join("")}</div>` : "");
    box.querySelectorAll(".ifile").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await api("staffInboxFile", { source_id: b.closest(".inb").dataset.src });
        await showFile(r.base64, r.mime, r.name);
      } catch (err) {
        setFlash("err", err.message);
        render();
      }
      b.disabled = false;
    }));
    box.querySelectorAll(".iact").forEach((b) => (b.onclick = async () => {
      const card = b.closest(".inb");
      const x = items.find((i) => String(i.source_id) === card.dataset.src);
      const act = b.dataset.act;
      const note = card.querySelector(".inote").value.trim();
      const from = card.querySelector(".ifrom").value;
      const to = card.querySelector(".ito").value;
      if (act === "REJECT" && !note) {
        card.querySelector(".inote").focus();
        return setFlash("err", "ระบุเหตุผลที่ไม่รับคำขอ (ข้อความนี้จะแจ้งลูกบ้าน)"), render();
      }
      if (act === "SUBMIT" && !from) return setFlash("err", "ระบุวันที่เริ่มมีผล"), render();
      if (!confirm(act === "SUBMIT" ? `ส่งคำขอส่วนลดบ้าน ${x.house_no} เข้าอนุมัติ?\nมีผลตั้งแต่ ${thDate(from)}${to ? ` ถึง ${thDate(to)}` : ""}` : `ไม่รับคำขอส่วนลดบ้าน ${x.house_no}?`)) return;
      card.querySelectorAll("button").forEach((y) => (y.disabled = true));
      try {
        await api("staffInboxAct", { source_id: x.source_id, op: act, effective_from: from, effective_to: to, note });
        setFlash("ok", `ส่งคำสั่ง "${act === "SUBMIT" ? "ส่งเข้าอนุมัติ" : "ไม่รับคำขอ"}" บ้าน ${x.house_no} แล้ว — มีผลเมื่อนิติฯ ซิงก์รอบถัดไป`);
      } catch (err) {
        setFlash("err", err.message);
      }
      inboxData = null;
      await load();
      render();
    }));
  };
  if (inboxData) return draw();
  api("staffInbox", {})
    .then((r) => {
      inboxData = r;
      draw();
    })
    .catch((err) => (box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`));
}
const STAFF_VIEWS = {
  "staff-inbox": [viewStaffInbox, bindStaffInbox],
  staff: [viewStaff, () => {}],
  directory: [viewDirectory, bindDirectory],
  "staff-phones": [viewStaffPhones, bindStaffPhones],
  "staff-debt": [viewStaffDebt, bindStaffDebt],
  "staff-monthly": [viewStaffMonthly, bindStaffMonthly],
  "staff-approvals": [viewStaffApprovals, bindStaffApprovals],
};
const REL_TH = { OWNER: "เจ้าของ", RESIDENT: "ผู้พักอาศัย", TENANT: "ผู้เช่า", CONTACT: "ผู้ติดต่อ" };

// ───────────── views ─────────────
function viewLink(extra = false) {
  const auto = me.village?.auto_code !== false;
  const pre = !!window.__prefillCode; // เปิดจากปุ่ม "ผูกบัญชีเลย" ในการ์ดโค้ด → มีโค้ดแล้ว ข้ามขั้นที่ 1
  return `${msg()}
  ${hero("wave", extra ? "ผูกบ้านเพิ่มได้เลยครับ ขอโค้ดของบ้านหลังใหม่ได้ด้านล่าง" : "สวัสดีครับ ผม<b>น้องบ้านจัง</b> ผูกบัญชีแค่ 2 ขั้นตอนเท่านั้นครับ")}
  <div class="card step${pre ? " hidden" : ""}" id="step1">
    <h2><span class="stepno">1</span>${auto ? "กรอกบ้านเลขที่เพื่อขอโค้ด" : "ขอโค้ดผูกบัญชี"}</h2>
    ${
      auto
        ? `<p class="muted">น้องบ้านจังจะออก "โค้ดผูกบัญชี" ให้ทันทีครับ</p>
    <input id="houseNo" type="text" inputmode="text" enterkeyhint="go" placeholder="เช่น 138/25" maxlength="20" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" style="font-size:20px" />
    <button id="btnCode">ขอโค้ด</button>
    <p class="muted" style="margin:8px 0 0;font-size:13.5px">แตะแล้วแป้นพิมพ์ไม่ขึ้น? ปิดหน้านี้ แล้ว<b>พิมพ์บ้านเลขที่</b> เช่น 138/25 ในแชต LINE นิติฯ น้องบ้านจังจะส่งโค้ดให้ทันทีครับ</p>
    <div id="vqBox" class="vq hidden">
      <div id="vqWrong" class="vq-wrong hidden">คำตอบยังไม่ถูกต้องครับ ลองข้อใหม่นะครับ</div>
      <div class="vq-head">บ้านนี้ได้รับการผูกไลน์แล้ว กรุณายืนยันตัวตนเพื่อผูกไลน์เพิ่มครับ</div>
      <div id="vqQ" class="vq-q"></div>
      <input id="vqAns" placeholder="พิมพ์คำตอบ" maxlength="100" autocomplete="off" />
      <button id="btnVq">ตอบ</button>
      <p class="muted" id="vqLeft"></p>
    </div>
    <div id="codeMsg"></div>`
        : `<p class="muted">พิมพ์<b>บ้านเลขที่</b> เช่น 138/25 ในแชต LINE นิติฯ เจ้าหน้าที่จะส่งโค้ดให้ในเวลาทำการครับ</p>
    <button class="ghost" onclick="liff.closeWindow()">กลับไปที่แชต</button>`
    }
  </div>
  <div class="card step${pre ? "" : " dim"}" id="step2">
    <h2><span class="stepno">2</span>${extra ? "ผูกบ้านเพิ่ม" : "ผูกบัญชี LINE กับบ้าน"}</h2>
    <label>โค้ดผูกบัญชี</label>
    <input id="code" autocomplete="one-time-code" placeholder="เช่น ABCD-EFGH" maxlength="12" style="text-transform:uppercase;letter-spacing:2px;font-size:20px" />
    <div class="check" style="margin-top:12px"><input type="checkbox" id="consent" /><label for="consent" style="margin:0">
      ยินยอมให้นิติบุคคลเก็บ LINE user ID และชื่อที่แสดงใน LINE เพื่อแจ้งยอด รับแจ้งชำระ และส่งใบเสร็จ
      ข้อมูลสลิปเก็บไม่เกิน 1 ปี ส่วนสำเนาในระบบบัญชีนิติฯ เก็บไม่เกิน 2 ปี และเปิดดูได้เฉพาะแอดมินและผู้อนุมัติ (ยกเว้นกรณีมีข้อพิพาท) ยกเลิกการผูกได้ทุกเมื่อที่เมนูโปรไฟล์</label></div>
    <button id="btnLink">ผูกบัญชี</button>
    ${pre ? "" : `<p class="muted" id="haveCode">มีโค้ดจากนิติฯ แล้ว? <a href="#" id="lnkHaveCode">กรอกที่นี่</a></p>`}
  </div>
  ${extra ? `<button class="ghost" onclick="location.hash='#profile'">กลับ</button>` : ""}
  ${staffCard()}`;
}
/** ผลขอโค้ด/ตอบคำถาม (จาก Apps Script) → ข้อความในหน้า */
const CODE_MSG = {
  off: () => "เจ้าหน้าที่จะส่งโค้ดให้ทางแชต LINE นิติฯ ในเวลาทำการครับ",
  need_house: () => "กรอกบ้านเลขที่ก่อนครับ เช่น 138/25",
  not_found: (r) => `ไม่พบบ้านเลขที่ ${esc(r.house_no)} ครับ ตรวจสอบอีกครั้ง เช่น 138/25`,
  mine: (r) => `บัญชีนี้ผูกกับบ้าน ${esc(r.house_no)} ไว้แล้วครับ`,
  full: (r) => `บ้าน ${esc(r.house_no)} ผูก LINE ครบ ${r.max} บัญชีแล้วครับ หากต้องการเปลี่ยนผู้ผูก กรุณาติดต่อนิติฯ`,
  verify_off: (r) => `บ้าน ${esc(r.house_no)} มีผู้ผูก LINE แล้วครับ ผู้ติดต่อเพิ่มเติมขอโค้ดจากนิติฯ ทางแชตได้เลย`,
  no_data: (r) => `บ้าน ${esc(r.house_no)} มีผู้ผูก LINE แล้ว แต่ยังไม่มีข้อมูลสำหรับยืนยันตัวตน กรุณาติดต่อนิติฯ ทางแชตครับ`,
  locked: (r) => `ยืนยันตัวตนไม่สำเร็จครบ 3 ครั้ง ระงับการขอโค้ดบ้าน ${esc(r.house_no)} ไว้ 24 ชั่วโมงครับ หากอยู่บ้านนี้จริง กรุณาติดต่อนิติฯ ทางแชต`,
  limit: () => "ขอโค้ดครบ 3 ครั้งแล้ววันนี้ครับ ลองใหม่พรุ่งนี้ หรือติดต่อนิติฯ ทางแชต",
  expired: () => "คำถามหมดเวลาแล้วครับ กด \"ขอโค้ด\" อีกครั้ง",
};
/** iOS (LINE in-app) บางเครื่องแตะช่องกรอกแล้วแป้นพิมพ์ไม่ขึ้น → สั่ง focus เองในจังหวะแตะ (นับเป็นการกระทำของผู้ใช้ แป้นพิมพ์จึงขึ้น) */
function tapFocus(el) {
  if (!el) return;
  const f = (e) => {
    if (document.activeElement === el) return;
    if (e.cancelable) e.preventDefault();
    el.focus({ preventScroll: false });
    try { const n = el.value.length; el.setSelectionRange(n, n); } catch { /* ignore */ }
  };
  el.addEventListener("touchend", f);
  el.addEventListener("click", () => document.activeElement !== el && el.focus());
}
function bindLink() {
  bindStaffCard();
  const code = document.getElementById("code");
  tapFocus(code);
  const step2 = document.getElementById("step2");
  const ready = (focus) => {
    step2.classList.remove("dim");
    document.getElementById("haveCode")?.classList.add("hidden");
    if (focus) step2.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  if (window.__prefillCode) {
    code.value = window.__prefillCode;
    window.__prefillCode = null;
  }
  const have = document.getElementById("lnkHaveCode");
  if (have)
    have.onclick = (e) => {
      e.preventDefault();
      ready(true);
      code.focus();
    };
  code.oninput = () => code.value.trim() && ready(false);
  const box = document.getElementById("codeMsg");
  const vq = document.getElementById("vqBox");
  const show = (r) => {
    box.innerHTML = "";
    vq?.classList.add("hidden");
    if (!r) return;
    if (r.t === "code") {
      code.value = r.code;
      box.innerHTML = `<div class="alert ok">ได้โค้ดบ้าน ${esc(r.house_no)} แล้วครับ${r.verified ? " · ยืนยันตัวตนเรียบร้อย คุณจะผูกเป็นผู้ติดต่อเพิ่มเติม" : ""}<br />ติ๊กยินยอม แล้วกด "ผูกบัญชี" ในขั้นที่ 2 ได้เลยครับ</div>`;
      ready(true);
      return;
    }
    if (r.t === "ask") {
      vq.classList.remove("hidden");
      document.getElementById("vqWrong").classList.toggle("hidden", !r.wrong);
      document.getElementById("vqQ").innerHTML = esc(r.question).replace(/\n/g, "<br />");
      document.getElementById("vqLeft").textContent = `ตอบภายใน 10 นาที · ตอบได้อีก ${r.left} ครั้ง`;
      const a = document.getElementById("vqAns");
      a.value = "";
      a.focus();
      return;
    }
    const t = CODE_MSG[r.t];
    box.innerHTML = `<div class="alert ${r.t === "mine" ? "ok" : "err"}">${t ? t(r) : "ขอโค้ดไม่สำเร็จ กรุณาลองใหม่ครับ"}</div>${r.t === "mine" ? `<button class="ghost" onclick="location.hash='#home'">ไปหน้าแรก</button>` : ""}`;
  };
  const run = async (btn, action, body) => {
    btn.disabled = true;
    try {
      show((await api(action, body)).result);
    } catch (err) {
      box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`;
    }
    btn.disabled = false;
  };
  const btnCode = document.getElementById("btnCode");
  if (btnCode) {
    const hn = document.getElementById("houseNo");
    tapFocus(hn);
    btnCode.onclick = () => run(btnCode, "autocode", { house_no: hn.value });
    hn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); btnCode.click(); } }); // ห้ามใช้ onkeydown = (e) => ... && ... : คืนค่า false แล้วพิมพ์ไม่ได้
    const btnVq = document.getElementById("btnVq");
    const ans = document.getElementById("vqAns");
    tapFocus(ans);
    btnVq.onclick = () => (ans.value.trim() ? run(btnVq, "verify", { answer: ans.value }) : ans.focus());
    ans.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); btnVq.click(); } });
  }
  document.getElementById("btnLink").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const r = await api("link", { code: code.value, consent: document.getElementById("consent").checked });
      setFlash("ok", r.already ? `บัญชีนี้ผูกกับบ้าน ${r.house_no} อยู่แล้ว` : `ผูกกับบ้าน ${r.house_no} แล้ว (นิติฯ จะยืนยันในรอบ sync ถัดไป)`);
      await load();
      location.hash = "#home";
      render();
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
}

// ───── ยอดหนี้รวม (ค้างชำระเกินกำหนด + ค่าใช้จ่ายเพิ่มเติม) ─────
const INST_TH = { PAID: ["ชำระครบ", "b-ok"], PARTIAL: ["ชำระบางส่วน", "b-warn"], DUE: ["ยังไม่ถึงกำหนด", ""], OVERDUE: ["เลยกำหนด", "b-bad"] };
const pendingDebtReq = () =>
  (me.requests ?? []).filter((r) => ["DEBT_PLAN", "DEBT_REDUCE"].includes(r.kind) && r.house_no === house()?.house_no && ["NEW", "RECEIVED", "IN_APPROVAL"].includes(r.status));
function debtCard() {
  const d = house()?.data?.debt;
  if (!d) return "";
  const pend = pendingDebtReq();
  return `<div class="card" style="border:2px solid var(--danger)"><h2>ยอดหนี้รวม (ค้างชำระเกินกำหนด)</h2>
    <div class="muted">เลขที่ ${esc(d.case_no)} · รวมยอด ณ ${thDate(d.as_of)}</div>
    <div class="big" style="color:var(--danger)">${baht(d.outstanding)} บาท</div>
    <div class="row" style="border:0"><div class="muted">ยอดหนี้รวม</div><div>${baht(d.total)}</div></div>
    <div class="row" style="border:0"><div class="muted">ชำระ/หักแล้ว</div><div>${baht(d.paid)}</div></div>
    <details style="margin-top:6px"><summary class="muted">รายละเอียด (${d.items.length} รายการ)</summary>
      ${d.items.map((i) => `<div class="row"><div>${esc(i.label)}</div><div>${baht(i.amount)}${Number(i.outstanding) < Number(i.amount) ? `<div class="muted">คงค้าง ${baht(i.outstanding)}</div>` : ""}</div></div>`).join("")}
    </details>
    ${(d.installments ?? []).length ? `<h2 style="margin-top:12px">งวดผ่อนชำระ</h2>${d.installments.map((i) => `<div class="row"><div>งวด ${i.seq} · ${thDate(i.due_date)}</div><div>${baht(i.amount)} <span class="badge ${INST_TH[i.status]?.[1] ?? ""}">${INST_TH[i.status]?.[0] ?? i.status}</span></div></div>`).join("")}` : ""}
    ${pend.length ? pend.map((r) => `<div class="alert info" style="margin-top:8px">${esc(KIND_TH[r.kind])}: รอนิติฯ พิจารณา${r.note ? ` — ${esc(r.note)}` : ""}</div>`).join("") : ""}
    <button onclick="location.hash='#pay'">แจ้งชำระเงิน</button>
    <div style="display:flex;gap:8px">
      <button class="ghost" id="btnDebtPlan" ${pend.some((r) => r.kind === "DEBT_PLAN") ? "disabled" : ""}>ขอผ่อนชำระ</button>
      <button class="ghost" id="btnDebtReduce" ${pend.some((r) => r.kind === "DEBT_REDUCE") ? "disabled" : ""}>ขอลดหนี้</button>
    </div>
    <button class="ghost" onclick="location.hash='#contact'">ติดต่อนิติฯ</button>
    <div id="debtForm" class="hidden" style="margin-top:10px">
      <h2 id="dfTitle"></h2>
      <div id="dfPlan"><label>ต้องการผ่อนกี่งวด (เดือน)</label><input id="df_count" type="number" min="2" max="60" value="6" />
        <label>ยอดที่สะดวกชำระต่องวด (บาท, ไม่บังคับ)</label><input id="df_each" inputmode="decimal" /></div>
      <div id="dfReduce"><label>ยอดที่ขอลด (บาท, ไม่บังคับ)</label><input id="df_amount" inputmode="decimal" /></div>
      <label>เหตุผล / รายละเอียด *</label><textarea id="df_reason" rows="3" maxlength="600"></textarea>
      <p class="muted">นิติฯ จะพิจารณาและแจ้งผลทาง LINE · ระหว่างรอผลยังชำระบางส่วนได้ตามปกติ</p>
      <button id="btnDebtSend">ส่งคำขอ</button>
      <button class="ghost" id="btnDebtCancel">ยกเลิก</button>
    </div>
  </div>`;
}
function bindBalance() {
  bindHouseSelect();
  const form = document.getElementById("debtForm");
  if (!form) return;
  let kind = null;
  const open = (k) => {
    kind = k;
    form.classList.remove("hidden");
    document.getElementById("dfTitle").textContent = k === "DEBT_PLAN" ? "ขอผ่อนชำระ" : "ขอลดหนี้";
    document.getElementById("dfPlan").classList.toggle("hidden", k !== "DEBT_PLAN");
    document.getElementById("dfReduce").classList.toggle("hidden", k !== "DEBT_REDUCE");
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const bp = document.getElementById("btnDebtPlan");
  const br = document.getElementById("btnDebtReduce");
  if (bp) bp.onclick = () => open("DEBT_PLAN");
  if (br) br.onclick = () => open("DEBT_REDUCE");
  document.getElementById("btnDebtCancel").onclick = () => form.classList.add("hidden");
  document.getElementById("btnDebtSend").onclick = async (e) => {
    const reason = document.getElementById("df_reason").value.trim();
    if (reason.length < 3) return alert("ระบุเหตุผล / รายละเอียด");
    const d = house().data.debt;
    let detail;
    if (kind === "DEBT_PLAN") {
      const n = Number(document.getElementById("df_count").value);
      if (!(n >= 2 && n <= 60)) return alert("จำนวนงวด 2–60");
      const each = document.getElementById("df_each").value.trim();
      detail = `ขอผ่อนชำระ ${n} งวด${each ? ` งวดละ ${each} บาท` : ""} (ยอดคงค้าง ${baht(d.outstanding)} บาท, ${d.case_no}) — ${reason}`;
    } else {
      const amt = document.getElementById("df_amount").value.trim();
      detail = `ขอลดหนี้${amt ? ` ${amt} บาท` : ""} (ยอดคงค้าง ${baht(d.outstanding)} บาท, ${d.case_no}) — ${reason}`;
    }
    e.target.disabled = true;
    try {
      await api("request", { house_id: houseId, kind, detail: detail.slice(0, 1000) });
      setFlash("ok", "ส่งคำขอแล้ว นิติฯ จะแจ้งผลทาง LINE");
      await load();
      render();
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
}

function viewBalance() {
  const h = house();
  const d = h.data;
  const open = d?.open ?? [];
  const owe = Number(d?.outstanding) > 0;
  return `${msg()}
  ${owe ? hero("balance", `อุ๊ย! บ้าน ${esc(h.house_no)} มียอดค้าง <b>${baht(d.outstanding)} บาท</b> ชำระได้ง่ายๆ ที่ปุ่มแจ้งชำระเลยครับ`) : hero("success", d ? "เยี่ยมไปเลย! <b>ไม่มียอดค้าง</b> ขอบคุณที่ชำระตรงเวลานะครับ" : "รอนิติฯ ส่งข้อมูลยอดล่าสุดอยู่นะครับ")}
  <div class="card">${houseSelect()}
    ${h.provisional ? `<div class="alert info" style="margin-top:8px">รอนิติฯ ยืนยันการผูกบัญชีในรอบ sync ถัดไป</div>` : ""}
    <div class="muted" style="margin-top:8px">ยอดค้างชำระรวม</div>
    <div class="big" style="color:${Number(d?.outstanding) > 0 ? "var(--danger)" : "var(--teal)"}">${d ? baht(d.outstanding) : "-"} บาท</div>
    ${Number(d?.credit) > 0 ? `<div class="muted">เครดิตคงเหลือ ${baht(d.credit)} บาท (หักจากยอดที่ต้องชำระให้อัตโนมัติ)</div>` : ""}
    <button onclick="location.hash='#pay'">แจ้งชำระเงิน</button>
  </div>
  ${debtCard()}
  <div class="card"><h2>รายการค้างชำระ</h2>
    ${open.length ? open.map((o) => `<div class="row"><div>${esc(o.billing_no)}<div class="muted">${o.period_start ? `${thDate(o.period_start)} – ${thDate(o.period_end)}` : o.kind === "OPENING" ? "ยอดยกมา" : esc(o.kind)} · ครบกำหนด ${thDate(o.due_date)}</div>${Number(o.credit_used) > 0 ? `<div class="muted">หักเครดิตแล้ว ${baht(o.credit_used)} บาท</div>` : ""}</div><div><b>${baht(o.outstanding)}</b></div></div>`).join("") : emptyBox("ไม่มียอดค้าง สบายใจได้เลย")}
  </div>
  <div class="card"><h2>สถานะรายเดือน ปี ${new Date().getFullYear() + 543}</h2>
    <div class="months">${[...(d?.months ?? [])].sort((a, b) => a.month.localeCompare(b.month)).map((m) => `<div class="m ${m.status}">${TH_M[Number(m.month.slice(5, 7)) - 1]}<br>${MONTH_TH[m.status] ?? ""}</div>`).join("") || `<div class="muted" style="grid-column:1/-1">ยังไม่มียอดเรียกเก็บปีนี้</div>`}</div>
  </div>`;
}

let slip = null; // { base64, dataUrl, ocr, engine }
// วันที่ปัจจุบันตามเวลาไทย (ใช้เปิด/ปิดตัวเลือกแผน 6 เดือน/รายปี — Apps Script ตรวจซ้ำอีกชั้น)
const todayBkk = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const payData = () => house().data?.pay ?? { monthly: [], blocks: [], compliance_pct: "0" };
const openBlocks = (plan) => (payData().blocks ?? []).filter((b) => b.plan === plan && todayBkk() >= b.window_from && todayBkk() <= b.window_to);
/** รายการที่เลือกได้ของแผนนั้น เรียงเก่า→ใหม่ */
function payList(plan) {
  const p = payData();
  if (plan === "M1") return p.monthly ?? [];
  const blk = openBlocks(plan)[0];
  if (!blk) return [];
  const byKey = Object.fromEntries((p.monthly ?? []).map((x) => [x.key, x]));
  return [...blk.before.map((k) => byKey[k]).filter(Boolean), { ...blk, isBlock: true }];
}
/** บ้านที่เพิ่งผูก LINE (รอนิติฯ ยืนยันในรอบซิงก์ถัดไป) — ยังไม่มียอดของบ้านในหน้า LINE */
const waitSyncText = () => `บ้านนี้เพิ่งผูกบัญชี LINE — รอนิติฯ ยืนยันในรอบซิงก์ถัดไป ยอดค่าส่วนกลางจะแสดงและแจ้งชำระได้หลังซิงก์${me.as_of ? ` (ซิงก์ล่าสุด ${thDateTime(me.as_of)})` : ""}`;
function viewPay() {
  const methods = me.methods ?? [];
  const m6 = openBlocks("M6").length > 0, m12 = openBlocks("M12").length > 0;
  return `${msg()}
  ${hero("pay", "โอนแล้วแนบสลิปได้เลยครับ ถ้ายอดตรง <b>ออกใบเสร็จให้อัตโนมัติ</b> ทันที")}
  <div class="card">${houseSelect()}
    ${!house()?.data ? `<div class="alert info" id="payWaitSync" style="margin-top:8px">${esc(waitSyncText())}</div>` : ""}
    <label>ชำระค่าอะไร</label>
    <div class="radios">
      <label class="radio"><input type="radio" name="paycat" value="COMMON" checked /> ค่าส่วนกลาง</label>
      <label class="radio"><input type="radio" name="paycat" value="OTHER" /> อื่นๆ</label>
    </div>
    <div id="otherBox" class="hidden">
      <label for="paydetail">ระบุว่าเป็นค่าอะไร <span class="req">*</span></label>
      <input id="paydetail" maxlength="100" placeholder="เช่น ค่าบัตรผ่าน, ค่าปรับ" />
    </div>
    <div id="commonBox">
      <label>แผนชำระ</label>
      <div class="radios">
        <label class="radio"><input type="radio" name="plan" value="M1" checked /> รายเดือน</label>
        <label class="radio ${m6 ? "" : "off"}"><input type="radio" name="plan" value="M6" ${m6 ? "" : "disabled"} /> ราย 6 เดือน</label>
        <label class="radio ${m12 ? "" : "off"}"><input type="radio" name="plan" value="M12" ${m12 ? "" : "disabled"} /> รายปี</label>
      </div>
      ${m6 || m12 ? "" : `<div class="muted">ราย 6 เดือน / รายปี เลือกได้ช่วง ${esc(me.village?.plan_window_text || "25 ธ.ค.–15 ม.ค. และ 25 มิ.ย.–15 ก.ค.")}${me.village?.plan_due_text ? ` · ครบกำหนด 6 เดือน ${esc(me.village.plan_due_text.m6)} · รายปี ${esc(me.village.plan_due_text.m12)}` : ""}</div>`}
      <label>รายการที่ชำระ <span class="muted" style="font-weight:normal">(ต้องเลือกรายการเก่าก่อน)</span></label>
      <div id="itemsBox"></div>
      <div id="ontop"></div>
      <div id="creditBox"></div>
    </div>
    <label>ช่องทาง</label>
    <select id="method">${methods.map((m) => `<option value="${esc(m.code)}" ${m === (methods.find((x) => !x.is_cash) ?? methods[0]) ? "selected" : ""}>${esc(m.name_th)}</option>`).join("")}</select>
    ${!methods.some((m) => !m.is_cash) && !(me.banks ?? []).length ? `<div class="muted" style="margin-top:6px">ขณะนี้แจ้งชำระผ่าน LINE ได้เฉพาะเงินสด — ช่องทางโอนเงินจะเปิดเมื่อนิติฯ ตั้งค่าบัญชีรับโอนเรียบร้อย</div>` : ""}
    <label id="amountLabel">ยอดเงิน (บาท)</label><input id="amount" inputmode="decimal" />
    <div id="transfer">
      <div id="qrBox" class="qrbox hidden"></div>
      <div id="banks" class="muted" style="margin-top:10px">${(me.banks ?? []).map((b) => `โอนเข้า: <b>${esc(b.bank_name)}</b> ${esc(b.account_no)} (${esc(b.account_name)})`).join("<br>")}</div>
      ${(me.banks ?? []).length > 1 ? `<label>บัญชีที่โอนเข้า</label><select id="bankacc">${me.banks.map((b) => `<option value="${b.id}">${esc(b.bank_name)} ${esc(b.account_no)}</option>`).join("")}</select>` : ""}
      <label>รูปสลิป</label>
      ${filePick("slip", "image/*", "เลือกรูปสลิป")}
      <div id="ocrState" class="muted"></div>
      <div id="rcvState" class="rcv hidden"></div>
      <img id="prev" class="preview hidden" alt="สลิป" />
    </div>
    <div id="tfields">
      <label>วันที่โอน</label><input id="pdate" type="date" />
      <label>เวลาโอน</label><input id="ptime" type="time" />
      <label>ธนาคารผู้โอน</label><input id="pbank" />
      <label>เลขอ้างอิง</label><input id="pref" />
      <p class="muted">ระบบอ่านค่าจากสลิปให้อัตโนมัติ กรุณาตรวจให้ถูกต้องก่อนส่ง (ค่าที่อ่านได้ไม่ใช่การยืนยันว่าเงินเข้าแล้ว) · ค่าส่วนกลาง: ถ้าสลิปมี QR และยอดในสลิปตรงกับยอดที่ต้องชำระ ระบบออกใบเสร็จให้อัตโนมัติในรอบซิงก์ถัดไป</p>
    </div>
    <button id="btnPay">ยืนยันแจ้งชำระ</button>
  </div>`;
}
const payCat = () => document.querySelector('input[name="paycat"]:checked')?.value || "COMMON";
const payPlan = () => document.querySelector('input[name="plan"]:checked')?.value || "M1";
const selectedItems = () => [...document.querySelectorAll(".pitem:checked")].map((c) => payList(payPlan())[Number(c.dataset.i)]);

// ───── QR พร้อมเพย์ (EMVCo / Thai QR) พร้อมยอดเงิน ─────
function crc16(s) {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
const tlv = (id, v) => id + String(v.length).padStart(2, "0") + v;
export function promptPayPayload(id, amount) {
  const d = String(id).replace(/\D/g, "");
  const target = d.length === 10 ? tlv("01", "0066" + d.slice(1)) : d.length === 13 ? tlv("02", d) : tlv("03", d);
  const p = tlv("00", "01") + tlv("01", amount ? "12" : "11") + tlv("29", tlv("00", "A000000677010111") + target) + tlv("53", "764") +
    (amount ? tlv("54", Number(amount).toFixed(2)) : "") + tlv("58", "TH") + "6304";
  return p + crc16(p);
}
function renderQr(total) {
  const box = document.getElementById("qrBox");
  const pp = me.village?.promptpay_id;
  const m = me.methods.find((x) => x.code === document.getElementById("method").value);
  const show = payCat() === "COMMON" && !m?.is_cash && Number(total) > 0;
  box.classList.toggle("hidden", !show);
  if (!show) return;
  if (pp && window.QRCodeLib) {
    box.innerHTML = `<div class="qrtitle">สแกนจ่ายด้วยแอปธนาคาร (พร้อมเพย์)</div><canvas id="qrc"></canvas><div class="qramt">${baht(total)} บาท</div><div class="muted">ยอดถูกใส่ใน QR แล้ว — จ่ายแล้วแนบสลิปด้านล่าง</div>`;
    window.QRCodeLib.toCanvas(document.getElementById("qrc"), promptPayPayload(pp, total), { width: 240, margin: 1 });
  } else {
    box.innerHTML = `<div class="qrtitle">ยอดที่ต้องโอน</div><div class="qramt">${baht(total)} บาท</div>${(me.banks ?? []).map((b) => `<div>${esc(b.bank_name)} <b>${esc(b.account_no)}</b><br><span class="muted">${esc(b.account_name)}</span></div>`).join("")}`;
  }
}

function renderItems() {
  const list = payList(payPlan());
  const box = document.getElementById("itemsBox");
  // รายเดือน: แสดงเฉพาะบิลที่ออกแล้วและยังไม่ชำระครบ · ชำระล่วงหน้าได้เฉพาะราย 6 เดือน / รายปี
  const advHint = payPlan() === "M1" ? `<div class="muted" style="margin-top:6px">ต้องการชำระล่วงหน้า เลือกแผนราย 6 เดือนหรือรายปี (ในช่วงที่เปิดให้เลือก)</div>` : "";
  if (!list.length) {
    box.innerHTML = !house()?.data ? `<div class="muted">รอนิติฯ ซิงก์ข้อมูลบ้านนี้ก่อน</div>` : `<div class="muted">ไม่มียอดที่ต้องชำระ</div>${advHint}`;
  } else {
    box.innerHTML = list.map((it, i) => `<label class="pick" for="pi${i}"><input type="checkbox" class="pitem round" id="pi${i}" data-i="${i}" ${i === 0 ? "checked" : i > 1 ? "disabled" : ""} />
      <span class="ptext">${esc(it.label)}${it.isBlock ? `<span class="muted"> · ลด ${Number(it.discount_pct)}%${it.due ? ` · ครบกำหนด ${esc(thDate(it.due))}` : ""}</span>` : ""}${it.compliance ? ` <span class="tag">ส่วนลดระเบียบ</span>` : ""}${Number(it.credit_used) > 0 ? `<br><span class="muted">หักเครดิตแล้ว ${baht(it.credit_used)} บาท</span>` : ""}</span><b>${baht(it.amount)}</b></label>`).join("") +
      `<div id="firstHint" class="muted hidden" style="margin-top:4px">รายการแรก (เก่าสุด) ต้องชำระทุกครั้ง จึงยกเลิกการเลือกไม่ได้</div>` +
      (list.length > 1 ? `<button class="ghost" id="btnAll" style="margin-top:6px">เลือกทั้งหมด</button>` : "") + advHint;
    const boxes = [...box.querySelectorAll(".pitem")];
    boxes.forEach((c, i) => (c.onchange = () => {
      // รายการแรก (เก่าสุด) ต้องชำระเสมอ → แตะแล้วไม่หลุดการเลือก (เดิมแตะวงกลมที่เลือกอยู่แล้วจะยกเลิก ทำให้ส่งไม่ได้ "กรุณาเลือกรายการที่จะชำระ")
      if (i === 0 && !c.checked) {
        c.checked = true;
        const hint = document.getElementById("firstHint");
        if (hint) hint.classList.remove("hidden");
      }
      // ต้องเลือกต่อเนื่องจากรายการแรก: เลือกได้เมื่อรายการก่อนหน้าถูกเลือก · เอาออกแล้วรายการหลังจากนั้นออกด้วย
      if (!c.checked) boxes.slice(i + 1).forEach((x) => (x.checked = false));
      boxes.forEach((x, j) => (x.disabled = j > 0 && !boxes[j - 1].checked));
      updateTotal();
    }));
    const all = document.getElementById("btnAll");
    if (all) all.onclick = () => { boxes.forEach((x) => { x.checked = true; x.disabled = false; }); updateTotal(); };
  }
  const comp = list.some((x) => x.compliance);
  document.getElementById("ontop").innerHTML = comp ? `<div class="alert ok" style="margin-top:8px">ได้รับส่วนลดทำตามระเบียบเพิ่ม ${Number(payData().compliance_pct)}% (อนุมัติแล้ว)</div>` : "";
  updateTotal();
}
/** ยอดสุทธิหลังหักเครดิต — สูตรเดียวกับโปรแกรมและ Apps Script */
function netOf(items) {
  const gross = items.reduce((a, x) => a + Math.round(Number(x.amount) * 100), 0);
  const blk = items.find((x) => x.isBlock);
  const avail = Math.round(Number(payData().credit || 0) * 100) + (blk ? Math.round(Number(blk.credit_release || 0) * 100) : 0);
  const ded = Math.min(avail, gross);
  return { gross: gross / 100, credit: ded / 100, total: (gross - ded) / 100 };
}
function updateTotal() {
  if (payCat() !== "COMMON") return;
  const n = netOf(selectedItems());
  document.getElementById("amount").value = n.total ? n.total.toFixed(2) : "";
  const cb = document.getElementById("creditBox");
  if (cb)
    cb.innerHTML = n.credit > 0
      ? `<div class="alert info" style="margin-top:8px">ยอดรายการ ${baht(n.gross)} บาท<br>หักเครดิตคงเหลือ <b>−${baht(n.credit)}</b> บาท<br>ยอดที่ต้องชำระ <b>${baht(n.total)}</b> บาท${n.total === 0 ? "<br>เครดิตครอบคลุมยอดแล้ว ไม่ต้องชำระเพิ่ม" : ""}</div>`
      : "";
  renderQr(n.total);
}
function bindPay() {
  bindHouseSelect();
  const method = document.getElementById("method");
  const syncMethod = () => {
    const m = me.methods.find((x) => x.code === method.value);
    document.getElementById("transfer").classList.toggle("hidden", !!m?.is_cash);
    document.getElementById("tfields").classList.toggle("hidden", !!m?.is_cash);
    updateTotal();
  };
  method.onchange = syncMethod;
  const syncCat = () => {
    const other = payCat() === "OTHER";
    document.getElementById("otherBox").classList.toggle("hidden", !other);
    document.getElementById("commonBox").classList.toggle("hidden", other);
    const amt = document.getElementById("amount");
    amt.readOnly = !other; // ค่าส่วนกลาง: ยอดคำนวณจากระบบ แก้เองไม่ได้
    amt.classList.toggle("locked", !other);
    document.getElementById("amountLabel").textContent = other ? "ยอดเงิน (บาท)" : "ยอดที่ต้องชำระ (บาท)";
    if (other) {
      amt.value = "";
      document.getElementById("qrBox").classList.add("hidden");
      document.getElementById("paydetail").focus();
    } else renderItems();
  };
  document.querySelectorAll('input[name="paycat"]').forEach((r) => (r.onchange = syncCat));
  document.querySelectorAll('input[name="plan"]').forEach((r) => (r.onchange = renderItems));
  syncCat();
  syncMethod();
  document.getElementById("slip").onchange = (e) => e.target.files[0] && readSlip(e.target.files[0]);
  document.getElementById("btnPay").onclick = submitPay;
}

async function resizeImage(file) {
  const img = await new Promise((ok, bad) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = bad;
    i.src = URL.createObjectURL(file);
  });
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return { canvas: c, ctx, dataUrl: c.toDataURL("image/jpeg", 0.85) };
}

let slipReading = false;
async function readSlip(file) {
  slipReading = true;
  const btn = document.getElementById("btnPay");
  if (btn) btn.disabled = true;
  const st = document.getElementById("ocrState");
  st.classList.remove("ocr-bad");
  st.textContent = "กำลังอ่านสลิป…";
  showReceiver(null);
  try {
    const { canvas, ctx, dataUrl } = await resizeImage(file);
    const prev = document.getElementById("prev");
    prev.src = dataUrl;
    prev.classList.remove("hidden");
    slip = { base64: dataUrl.split(",")[1], ocr: null, engine: "" };
    let qr = null;
    try {
      const im = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = window.jsQR && window.jsQR(im.data, im.width, im.height);
      if (code) qr = parseSlipQr(code.data);
    } catch (_) {}
    // เก็บผล QR ทันที — ถ้าอ่านตัวอักษร (OCR) ไม่สำเร็จ ยังมีเลขอ้างอิงจาก QR ให้ระบบยืนยันสลิปได้
    if (qr) {
      slip.ocr = mergeSlip(null, qr);
      slip.ocr.qr = true;
      slip.engine = "qr";
      if (qr.reference_no) document.getElementById("pref").value = qr.reference_no;
      if (qr.bank_name) document.getElementById("pbank").value = qr.bank_name;
    }
    let ocr = null;
    let receiver = null;
    if (window.Tesseract) {
      const r = await window.Tesseract.recognize(canvas, "tha+eng", {
        logger: (m) => m.status === "recognizing text" && (st.textContent = `กำลังอ่านสลิป ${Math.round(m.progress * 100)}%`),
      });
      ocr = parseSlipText(r.data.text);
      // ตรวจบัญชีปลายทาง: เลขบัญชี (ปิดบังบางส่วน) / ชื่อผู้รับ เทียบกับบัญชีธนาคารของนิติฯ
      receiver = checkReceiver(r.data.text, {
        accounts: (me.banks ?? []).map((b) => b.account_no),
        names: [...(me.banks ?? []).map((b) => b.account_name), ...(me.village?.slip_names ?? [])],
        prefixes: me.village?.slip_prefixes ?? [],
      });
    }
    const v = mergeSlip(ocr, qr);
    slip.ocr = { ...v, qr: !!qr, ...(receiver ? { receiver } : {}) };
    showReceiver(receiver);
    slip.engine = `${ocr ? "tesseract.js" : ""}${qr ? "+qr" : ""}`;
    const amt = document.getElementById("amount");
    if (v.amount && !amt.readOnly) amt.value = v.amount;
    else if (v.amount && amt.value && Math.abs(Number(v.amount) - Number(amt.value)) > 0.004)
      setTimeout(() => {
        const e = document.getElementById("ocrState");
        e.textContent = `ยอดในสลิป ${baht(v.amount)} บาท ไม่ตรงกับยอดที่ต้องชำระ ${baht(amt.value)} บาท — กรุณาตรวจสอบ`;
        e.classList.add("ocr-bad");
      }, 0);
    if (v.paid_date) document.getElementById("pdate").value = v.paid_date;
    if (v.paid_time) document.getElementById("ptime").value = v.paid_time;
    if (v.bank_name) document.getElementById("pbank").value = v.bank_name;
    if (v.reference_no) document.getElementById("pref").value = v.reference_no;
    st.textContent = v.amount || v.reference_no ? "อ่านสลิปแล้ว — กรุณาตรวจค่าด้านล่าง" : "อ่านสลิปไม่ได้ กรุณากรอกเอง";
  } catch (err) {
    st.textContent = slip?.ocr?.qr ? "อ่าน QR บนสลิปแล้ว — กรุณาตรวจค่าด้านล่าง" : "อ่านสลิปไม่ได้ กรุณากรอกเอง";
  } finally {
    slipReading = false;
    const b = document.getElementById("btnPay");
    if (b) b.disabled = false;
  }
}

/** ผลตรวจบัญชีปลายทาง → ข้อความใต้สลิป (✅ ตรง · ⚠️ ไม่แน่ใจ · ❌ ไม่ตรง) */
function showReceiver(r) {
  const el = document.getElementById("rcvState");
  if (!el) return;
  el.className = "rcv";
  if (!r) return el.classList.add("hidden");
  const acct = (me.banks ?? [])[0];
  const who = acct ? `${esc(acct.bank_name)} ${esc(acct.account_name)}` : "บัญชีของนิติฯ";
  if (r.status === "MATCH") {
    el.classList.add("ok");
    el.innerHTML = `✅ บัญชีปลายทางตรงกับ${who}`;
  } else if (r.status === "MISMATCH") {
    el.classList.add("bad");
    el.innerHTML = `❌ สลิปนี้ดูเหมือนโอนเข้า<b>บัญชีอื่น</b> ไม่ใช่${who}<br>กรุณาตรวจสอบสลิปอีกครั้งก่อนส่งครับ`;
  } else {
    el.classList.add("warn");
    el.innerHTML = `⚠️ อ่านบัญชีปลายทางในสลิปไม่ชัด นิติฯ จะตรวจให้อีกครั้งครับ`;
  }
}

async function submitPay(e) {
  const m = me.methods.find((x) => x.code === document.getElementById("method").value);
  const cat = payCat();
  const detail = document.getElementById("paydetail").value.trim();
  if (cat === "OTHER" && !detail) {
    document.getElementById("paydetail").focus();
    return alert("กรุณาระบุว่าชำระค่าอะไร");
  }
  const items = cat === "COMMON" ? selectedItems() : [];
  if (cat === "COMMON" && !payList(payPlan()).length && !house()?.data) return alert(waitSyncText());
  if (cat === "COMMON" && !payList(payPlan()).length)
    return alert(payPlan() === "M1" ? "บ้านนี้ไม่มียอดค่าส่วนกลางที่ต้องชำระในตอนนี้ (ชำระครบแล้ว หรือบิลเดือนถัดไปยังไม่ออก)\n\nต้องการชำระล่วงหน้า เลือกแผนราย 6 เดือนหรือรายปี (ในช่วงที่เปิดให้เลือก)" : "ไม่มีรายการที่ชำระได้ในแผนนี้");
  if (cat === "COMMON" && !items.length) return alert("กรุณาเลือกรายการที่จะชำระ");
  if (cat === "COMMON" && netOf(items).total === 0) return alert("เครดิตคงเหลือครอบคลุมยอดที่เลือกแล้ว ไม่ต้องชำระเพิ่ม — ระบบจะหักให้อัตโนมัติเมื่อออกบิล");
  const periods = items.map((x) => x.label).join(", ");
  const body = { house_id: houseId, pay_category: cat, pay_detail: cat === "OTHER" ? detail : "", method_code: m.code, amount: document.getElementById("amount").value, period_note: periods };
  if (cat === "COMMON") Object.assign(body, { pay_plan: payPlan(), pay_items: items.map((x) => x.key) });
  if (!m.is_cash) {
    if (slipReading) return alert("ระบบกำลังอ่านสลิป กรุณารอสักครู่แล้วกดส่งอีกครั้ง");
    if (!slip) return alert("กรุณาแนบรูปสลิป");
    if (slip.ocr?.receiver?.status === "MISMATCH" && !confirm("สลิปนี้ดูเหมือนโอนเข้าบัญชีอื่น ไม่ใช่บัญชีของนิติฯ\n\nถ้ามั่นใจว่าโอนเข้าบัญชีนิติฯ ถูกต้อง กด \"ตกลง\" เพื่อส่ง (นิติฯ จะตรวจสอบอีกครั้ง)\nถ้าไม่แน่ใจ กด \"ยกเลิก\" แล้วเลือกสลิปใหม่")) return;
    Object.assign(body, {
      paid_date: document.getElementById("pdate").value,
      paid_time: document.getElementById("ptime").value,
      bank_name: document.getElementById("pbank").value,
      reference_no: document.getElementById("pref").value,
      bank_account_id: document.getElementById("bankacc")?.value || (me.banks[0]?.id ?? ""),
      slip_base64: slip.base64,
      ocr_engine: slip.engine,
      ocr_raw: slip.ocr,
    });
  }
  if (!confirm(`ยืนยันแจ้งชำระ${cat === "OTHER" ? ` ค่า${detail.replace(/^ค่า/, "")}` : `ค่าส่วนกลาง (${PLAN_TH[payPlan()]})\n${periods}\n`} ${baht(body.amount)} บาท ?`)) return;
  e.target.disabled = true;
  try {
    const r = await api("submit", body);
    slip = null;
    setFlash("ok", r.cash ? "รับแจ้งชำระเงินสดแล้ว รอนิติฯ ยืนยันรับเงิน" : "ส่งแจ้งชำระแล้ว นิติฯ จะตรวจและแจ้งผลทาง LINE");
    await load();
    location.hash = "#notices";
  } catch (err) {
    setFlash("err", err.message);
    e.target.disabled = false;
    render();
  }
}

function viewReceipts() {
  // ย้อนหลังสูงสุด 1 ปี (ใบเก่ากว่านั้นขอได้ที่นิติฯ)
  const since = new Date();
  since.setFullYear(since.getFullYear() - 1);
  const rs = (me.receipts ?? []).filter((r) => Number(r.house_id) === houseId && new Date(r.issued_at) >= since).sort((a, b) => (a.issued_at < b.issued_at ? 1 : -1));
  return `${msg()}${hero("receipts", rs.length ? `ใบเสร็จของบ้านคุณ <b>${rs.length} ใบ</b> กดดูหรือบันทึกได้เลยครับ` : "ยังไม่มีใบเสร็จในช่วงนี้ครับ")}<div class="card">${houseSelect()}<h2 style="margin-top:10px">ใบเสร็จรับเงิน</h2>
    <div class="muted">ย้อนหลัง 1 ปี (ตั้งแต่ ${thDate(since.toISOString())})</div>
    ${rs.length ? rs.map((r) => `<div class="row"><div>${esc(r.receipt_no)}<div class="muted">${thDate(r.issued_at)} · ${baht(r.amount)} บาท ${r.status === "VOIDED" ? "· ยกเลิกแล้ว" : ""}</div></div><div><button class="ghost dl" data-no="${esc(r.receipt_no)}" style="margin:0;padding:8px 12px;width:auto">PDF</button></div></div>`).join("") : emptyBox("ยังไม่มีใบเสร็จ (ออกให้หลังนิติฯ อนุมัติ)")}
  </div>`;
}
function bindReceipts() {
  bindHouseSelect();
  document.querySelectorAll(".dl").forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        try {
          const r = await api("receipt", { receipt_no: b.dataset.no });
          await showFile(r.base64, "application/pdf", r.name || `${b.dataset.no}.pdf`);
        } catch (err) {
          alert(err.message);
        }
        b.disabled = false;
      }),
  );
}

function viewNotices() {
  return `${msg()}
  ${hero("notices", (me.notices ?? []).length ? `มีข่าวจากนิติฯ <b>${me.notices.length} เรื่อง</b> ครับ` : "ยังไม่มีแจ้งเตือนใหม่ครับ")}
  <div class="card"><h2>แจ้งเตือน</h2>
    ${(me.notices ?? []).length ? me.notices.map((n) => `<div class="row"><div>${esc(n.body)}<div class="muted">${thDateTime(n.created_at)}</div></div></div>`).join("") : emptyBox("ยังไม่มีแจ้งเตือน")}
  </div>
  <div class="card"><h2>ประวัติการแจ้งชำระ</h2>
    ${(me.submissions ?? []).length ? me.submissions.map((s) => `<div class="row"><div>บ้าน ${esc(s.house_no)} · ${s.pay_category === "OTHER" ? `อื่นๆ: ${esc(s.pay_detail)}` : "ค่าส่วนกลาง"} · ${baht(s.amount)} บาท<div class="muted">${thDateTime(s.created_at)} ${s.method_code === "CASH" ? "· เงินสด" : ""}${s.note ? ` · ${esc(s.note)}` : ""}</div></div><div>${badge(s.status)}</div></div>`).join("") : `<div class="muted">ยังไม่มี</div>`}
  </div>
  <div class="card"><h2>คำขอ</h2>
    ${(me.requests ?? []).length ? me.requests.map((r) => `<div class="row"><div>${esc(KIND_TH[r.kind] ?? r.kind)}: ${esc(r.detail)}<div class="muted">${thDateTime(r.created_at)}${r.note ? ` · ${esc(r.note)}` : ""}</div></div><div>${badge(r.status)}</div></div>`).join("") : `<div class="muted">ยังไม่มี</div>`}
  </div>`;
}

const KIND_TH = { CONTACT: "แก้ข้อมูลติดต่อ / ข้อมูลใบเสร็จ", OWNER: "เปลี่ยนเจ้าของบ้าน", AREA: "แก้ไขพื้นที่", PLAN: "เปลี่ยนแผนชำระ", DISCOUNT: "ขอส่วนลดตามระเบียบ", UNLINK: "ยกเลิกการผูก", OTHER: "อื่น ๆ / ติดต่อนิติฯ", PROFILE: "แก้ไขข้อมูลของฉัน", DEBT_PLAN: "ขอผ่อนชำระหนี้", DEBT_REDUCE: "ขอลดหนี้", SUPPORT: "ติดต่อแอดมิน", PHONE: "เพิ่มเบอร์ติดต่อ", SOI: "แก้ไขเลขที่ซอย / ถนน", CONSTRUCTION: "แจ้งก่อสร้าง / ต่อเติม", RECEIPT_NAME: "ชื่อในใบเสร็จ" };
function viewProfile() {
  const h = house();
  return `${pageHead("โปรไฟล์", `บ้าน ${esc(h?.house_no)} · ${isOwnerLine() ? "เจ้าของบ้าน" : "ผู้อยู่อาศัย / ผู้ติดต่อ"}`, "profile", "mint")}${msg()}
  <div class="card"><h2>บ้านที่ผูกกับ LINE นี้</h2>
    ${me.houses.map((x) => `<div class="row"><div>บ้าน ${esc(x.house_no)}${x.provisional ? ` <span class="badge b-warn">รอยืนยัน</span>` : ""}</div><div>${x.is_primary || x.expect_primary ? `<span class="badge b-ok">เจ้าของบ้าน (ผู้ติดต่อหลัก)</span>` : `<span class="badge">ผู้อยู่อาศัย / ผู้ติดต่อ</span>`}</div></div>`).join("")}
    ${me.houses.length > 1 ? `<label>ดูข้อมูลของบ้าน</label>${houseSelect()}` : ""}
    <div class="row" style="border:0;margin-top:6px"><div class="muted">พื้นที่บ้าน ${esc(h?.house_no)}</div><div><b>${h?.data?.land_area ? `${Number(h.data.land_area).toLocaleString("th-TH", { maximumFractionDigits: 2 })} ตร.วา` : "-"}</b></div></div>
    <div class="muted">พื้นที่ใช้คำนวณค่าส่วนกลาง · ไม่ตรงโฉนด? <a href="#request" onclick="window.__preKind='AREA'">แจ้งแก้พื้นที่</a></div>
    <div class="row" style="border:0;margin-top:6px"><div class="muted">ซอย / ถนน</div><div><b>${esc(soiLabel(h?.data?.soi))}</b></div></div>
    <div class="muted">ซอย/ถนนไม่ถูกต้อง? <a href="#request" onclick="window.__preKind='SOI'">แจ้งแก้ซอย</a></div>
    <button class="ghost" onclick="location.hash='#link'">ผูกบ้านเพิ่ม</button>
  </div>
  ${ownerCard()}
  ${receiptNameCard()}
  <div class="card"><h2>ส่วนลดค่าส่วนกลาง (ปฏิบัติตามระเบียบ)</h2>
    <div class="row" style="border:0"><div class="muted">สถานะ</div><div>${dBadge(discOf().state)}</div></div>
    <button class="ghost" onclick="location.hash='#discount'">${discOf().state === "NONE" && !discountClosed() ? "ยื่นคำขอส่วนลด" : "ดูสถานะ / เอกสาร"}</button>
  </div>
  ${starsCard()}
  ${staffCard()}
  <div class="card"><h2>ยกเลิกการผูกบ้าน ${esc(h?.house_no)}</h2>
    <p class="muted">LINE นี้จะไม่เห็นข้อมูลและไม่ได้รับแจ้งเตือนของบ้านนี้อีก</p>
    <button class="danger" id="btnUnlink">ยกเลิกการผูก</button>
  </div>`;
}
// ข้อมูลเจ้าของบ้าน (ใช้ออกใบเสร็จ/ใบกำกับภาษี) — ลูกบ้านเห็นข้อมูลของตนเองแบบเต็ม ไม่ปิดบัง
// ข้อมูลเจ้าของบ้าน (ใช้ออกใบเสร็จ/ใบกำกับภาษี) — ลูกบ้านเห็นข้อมูลของตนเองแบบเต็ม และแก้ไขเองได้
// เบอร์โทร/อีเมล/ที่อยู่ มีผลในรอบซิงก์ถัดไป · ชื่อ-นามสกุลรอนิติฯ ยืนยัน · นิติฯ เก็บ log ทุกครั้ง
const TITLES = ["นาย", "นาง", "นางสาว", "ด.ช.", "ด.ญ.", "ดร.", "คุณ", "บริษัท", "ห้างหุ้นส่วนจำกัด", "นิติบุคคล"];
const pendingProfile = () =>
  (me.requests ?? []).find((r) => r.kind === "PROFILE" && r.house_no === house()?.house_no && ["NEW", "RECEIVED", "IN_APPROVAL"].includes(r.status));
/** LINE นี้เป็นเจ้าของบ้าน (ผู้ติดต่อหลักของบ้าน) หรือไม่ — เซ็นแบบฟอร์มออนไลน์ได้เฉพาะเจ้าของบ้าน */
// ผู้ผูกคนแรกที่รอซิงก์ (expect_primary) จะเป็นผู้ติดต่อหลัก → กรอกโปรไฟล์/ยื่นส่วนลดแบบเจ้าของบ้านได้ทันที
const isOwnerLine = () => !!(house()?.is_primary || house()?.expect_primary);
const joinName = (o) => {
  const t = o?.title || "";
  return `${t}${t && ["บริษัท", "ห้างหุ้นส่วนจำกัด", "นิติบุคคล"].includes(t) ? " " : ""}${o?.first_name || ""}${o?.last_name ? ` ${o.last_name}` : ""}`.trim();
};
/** ข้อมูลเจ้าของที่จะแสดง: ถ้าเพิ่งส่งแก้ไข (ยังไม่ซิงก์) ใช้ค่าที่กรอกล่าสุด เพื่อให้หน้า LINE จำค่าที่กรอกไว้ */
function ownerView() {
  const o = house()?.data?.owner ?? null;
  const p = pendingProfile();
  if (!p || p.status !== "NEW" || !p.payload) return o;
  const v = { ...(o || {}), ...p.payload, pending: true };
  v.name = joinName(v) || o?.name || "";
  return v;
}
/** การเปลี่ยนชื่อที่ซิงก์แล้วและรอนิติฯ ยืนยัน */
const nameAwaitingStaff = () => {
  const p = pendingProfile();
  return !!p && p.status !== "NEW";
};
function ownerCard() {
  const h = house();
  // บ้านที่เพิ่งผูก (รอซิงก์): ผู้ติดต่อหลักกรอกโปรไฟล์ได้เลย (เพื่อยื่นขอส่วนลด) · คนอื่นยังไม่แสดง
  if (!h?.data && !(h?.provisional && h?.expect_primary)) return "";
  const o = ownerView();
  const pend = pendingProfile();
  const r = (k, v) => `<div class="row" style="border:0"><div class="muted">${k}</div><div style="text-align:right">${esc(v || "-")}</div></div>`;
  const v = (k) => esc(o?.[k] ?? "");
  const titleOpts = [...new Set([...(o?.title && !TITLES.includes(o.title) ? [o.title] : []), ...TITLES])];
  return `<div class="card" id="ownerCard"><h2>ข้อมูลเจ้าของ (สำหรับใบเสร็จ) — บ้าน ${esc(h.house_no)}</h2>
    <p class="warn-red">โปรไฟล์นี้คือโปรไฟล์ของบ้าน — กรุณาระบุข้อมูลของ<b>เจ้าของบ้าน</b>เท่านั้น (ไม่ใช่ผู้เช่า/ผู้ติดต่ออื่น) ข้อมูลนี้ใช้ออกใบเสร็จและเติมในแบบฟอร์มขอส่วนลด</p>
    ${o ? `${r("ชื่อ", o.name)}${r("โทร", o.mobile)}${r("อีเมล", o.email)}
    ${r("ที่อยู่", o.address || `บ้านเลขที่ ${h.house_no} (ที่อยู่ในโครงการ)`)}
    ${r("เลขประจำตัวผู้เสียภาษี", o.tax_id ? `${o.tax_id}${o.tax_branch ? ` (${o.tax_branch})` : ""}` : "")}` : `<p class="muted">ยังไม่มีข้อมูล หรือยังไม่ได้ยินยอม PDPA · ใบเสร็จจะออกในนามบ้านเลขที่</p>`}
    ${pend ? `<div class="alert info" style="margin-top:8px">${pend.status === "NEW" ? "แสดงข้อมูลที่คุณเพิ่งบันทึก — จะเข้าระบบนิติฯ ในรอบซิงก์ถัดไป" : `มีการแก้ไขที่รอดำเนินการ${pend.note ? `: ${esc(pend.note)}` : ""}`}</div>` : ""}
    ${isOwnerLine() ? `<button class="ghost" id="btnPfOpen">${o ? "แก้ไขข้อมูลของฉัน" : "กรอกข้อมูลของฉัน"}</button>` : `<div class="alert info" style="margin-top:10px"><span class="badge b-ro">ดูได้อย่างเดียว</span> แก้ไขได้เฉพาะ<b>เจ้าของบ้าน</b> (ผู้ติดต่อหลัก) — ถ้าข้อมูลไม่ถูกต้อง แจ้งเจ้าของบ้าน หรือส่งคำขอถึงนิติฯ</div>`}
    ${isOwnerLine() ? `<div id="pfForm" class="hidden">` : `<div class="hidden">`}
      <label>คำนำหน้า</label>
      <select id="pf_title"><option value="">— ไม่ระบุ —</option>${titleOpts.map((t) => `<option ${o?.title === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>
      <label>ชื่อ *</label><input id="pf_first" value="${v("first_name") || (o && !o.first_name ? esc(o.name) : "")}" maxlength="100" />
      <label>นามสกุล</label><input id="pf_last" value="${v("last_name")}" maxlength="100" />
      <label>เบอร์โทร</label><input id="pf_mobile" value="${v("mobile")}" inputmode="tel" maxlength="30" />
      <label>อีเมล</label><input id="pf_email" value="${v("email")}" inputmode="email" maxlength="120" />
      <label>ที่อยู่สำหรับใบเสร็จ</label><textarea id="pf_address" rows="2" maxlength="300" placeholder="เว้นว่าง = ใช้บ้านเลขที่ในโครงการ">${v("address")}</textarea>
      <label>เลขประจำตัวผู้เสียภาษี (ไม่บังคับ)</label><input id="pf_tax" value="${esc(String(o?.tax_id ?? "").replace(/-/g, ""))}" inputmode="numeric" maxlength="17" placeholder="13 หลัก (สำหรับใบเสร็จ/ใบกำกับภาษี)" />
      <label>สำนักงานใหญ่ / สาขา (เฉพาะนิติบุคคล)</label><input id="pf_branch" value="${v("tax_branch")}" maxlength="40" placeholder="เช่น สำนักงานใหญ่ / 00001" />
      <div class="check" style="margin-top:10px"><input type="checkbox" id="pf_ok" /><label for="pf_ok" style="margin:0">ยินยอมให้นิติฯ เก็บและใช้ข้อมูลนี้เพื่อติดต่อและออกใบเสร็จ/ใบกำกับภาษี</label></div>
      <p class="muted">ข้อมูลจะเข้าระบบนิติฯ ในรอบซิงก์ถัดไป · กรอกครั้งแรกมีผลทันทีทุกช่อง · ครั้งต่อไปการเปลี่ยนคำนำหน้า/ชื่อ/นามสกุล นิติฯ จะตรวจสอบก่อน · ระบบบันทึกประวัติการแก้ไขทุกครั้ง</p>
      <button id="btnPfSave">บันทึกข้อมูล</button>
      <button class="ghost" id="btnPfCancel">ยกเลิก</button>
    </div>
  </div>`;
}
function validTaxId(id) {
  if (!/^\d{13}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(id[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(id[12]);
}
function bindOwnerCard() {
  const open = document.getElementById("btnPfOpen");
  if (!open) return;
  const form = document.getElementById("pfForm");
  open.onclick = () => {
    form.classList.remove("hidden");
    open.classList.add("hidden");
  };
  if (window.__openProfileForm) {
    window.__openProfileForm = false;
    open.click();
    setTimeout(() => document.getElementById("ownerCard")?.scrollIntoView({ behavior: "smooth" }), 60);
  }
  document.getElementById("btnPfCancel").onclick = () => render();
  document.getElementById("btnPfSave").onclick = async (e) => {
    const val = (id) => document.getElementById(id).value.trim();
    const p = { title: val("pf_title"), first_name: val("pf_first"), last_name: val("pf_last"), mobile: val("pf_mobile"), email: val("pf_email"), address: val("pf_address"), tax_id: val("pf_tax").replace(/[\s-]/g, ""), tax_branch: val("pf_branch"), consent: document.getElementById("pf_ok").checked };
    if (p.tax_id && !validTaxId(p.tax_id)) return alert("เลขประจำตัวผู้เสียภาษีไม่ถูกต้อง (13 หลัก)");
    if (!p.first_name) return alert("กรอกชื่อ");
    if (p.mobile && !/^[0-9+\-\s()]{6,30}$/.test(p.mobile)) return alert("เบอร์โทรไม่ถูกต้อง");
    if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) return alert("อีเมลไม่ถูกต้อง");
    if (!p.consent) return alert("กรุณาติ๊กยินยอมให้นิติฯ เก็บข้อมูล");
    const o0 = house()?.data?.owner;
    e.target.disabled = true;
    try {
      const name = `${p.title}${p.first_name}${p.last_name ? ` ${p.last_name}` : ""}`;
      await api("request", { house_id: houseId, kind: "PROFILE", detail: `แก้ไขข้อมูลเจ้าของ: ${name}`, payload: p });
      setFlash("ok", o0 ? "บันทึกแล้ว — ข้อมูลจะเข้าระบบนิติฯ ในรอบซิงก์ถัดไป (ถ้าเปลี่ยนชื่อ-นามสกุล นิติฯ จะตรวจสอบก่อน)" : "บันทึกแล้ว — น้องจำข้อมูลไว้ให้แล้ว และจะเข้าระบบนิติฯ ในรอบซิงก์ถัดไปครับ");
      await load();
      render();
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
}
function reqOwnerFix() {
  window.__preKind = "CONTACT";
  window.__preDetail = "ขอแก้ไขเลขประจำตัวผู้เสียภาษี (และสาขา กรณีนิติบุคคล): ";
  location.hash = "#request";
}
window.reqOwnerFix = reqOwnerFix;
// สมุดผู้ติดต่อ (รปภ. คนสวน ช่าง ฯลฯ) — นิติฯ เลือกว่ารายการใดแสดงให้ลูกบ้าน
const tel = (p) => String(p || "").split(/[,/]/)[0].replace(/[^0-9+]/g, "");
function contactsCard() {
  const list = me.village?.contacts ?? [];
  if (!list.length) return "";
  const groups = {};
  list.forEach((c) => (groups[c.category] ??= []).push(c));
  return `<div class="card" id="contacts"><h2>เบอร์ติดต่อในหมู่บ้าน</h2>
    ${Object.entries(groups).map(([cat, cs]) => `<div class="cgrp">${esc(cat)}</div>${cs.map((c) => `<div class="row"><div><b>${esc(c.name)}</b>${c.company ? ` <span class="muted">${esc(c.company)}</span>` : ""}
      <div class="muted">${[c.phone, c.phone2].filter(Boolean).map(esc).join(" · ")}${c.line_id ? ` · LINE ${esc(c.line_id)}` : ""}${c.hours ? `<br>${esc(c.hours)}` : ""}${c.note ? `<br>${esc(c.note)}` : ""}</div></div>
      ${c.phone || c.phone2 ? `<a class="callbtn" href="tel:${esc(tel(c.phone || c.phone2))}"><img src="${MASCOT("phone")}" alt="" />โทร</a>` : ""}</div>`).join("")}`).join("")}
  </div>`;
}
/** ชื่อในใบเสร็จ: เจ้าของบ้านเลือกเอง (ไม่ต้องอนุมัติ มีผลกับการแจ้งชำระครั้งถัดไปทันที) · ค่าเริ่มต้น = ไม่ประสงค์รับใบเสร็จระบุชื่อ (ใช้ชื่อ LINE) */
function receiptNameCard() {
  const h = house();
  if (!h) return "";
  const named = !!h.receipt_named;
  const o = ownerView();
  const ownerName = o?.name || joinName(o || {}) || "";
  const lineName = me.user?.name || "ชื่อ LINE";
  const can = isOwnerLine();
  const opt = (v, title, sub) => `<label class="radio" style="align-items:flex-start;margin:8px 0"><input type="radio" name="rname" value="${v}" ${(v === "1") === named ? "checked" : ""} ${can ? "" : "disabled"} style="margin-top:4px" /><span><b>${title}</b><br><span class="muted">${sub}</span></span></label>`;
  return `<div class="card" id="receiptName"><h2>ชื่อในใบเสร็จ — บ้าน ${esc(h.house_no)}</h2>
    ${opt("0", "ไม่ประสงค์รับใบเสร็จระบุชื่อ", `ใบเสร็จแสดงชื่อ LINE ของผู้แจ้งชำระ (เช่น “${esc(lineName)}”)`)}
    ${opt("1", "ระบุชื่อ-นามสกุลจากโปรไฟล์บ้าน", ownerName ? `ใบเสร็จแสดง “${esc(ownerName)}”` : "ต้องกรอกโปรไฟล์ (ชื่อ-นามสกุลเจ้าของบ้าน) ก่อน")}
    ${can ? `<button class="ghost" id="btnRName" disabled>บันทึกการเลือก</button><p class="muted">มีผลกับการแจ้งชำระครั้งถัดไปทันที ไม่ต้องรอนิติฯ อนุมัติ · ระบบบันทึกประวัติการเปลี่ยนทุกครั้ง</p>`
      : `<div class="alert info" style="margin-top:8px"><span class="badge b-ro">ดูได้อย่างเดียว</span> เปลี่ยนได้เฉพาะ<b>เจ้าของบ้าน</b> (ผู้ติดต่อหลัก)</div>`}
  </div>`;
}
function bindReceiptName() {
  const btn = document.getElementById("btnRName");
  if (!btn) return;
  const cur = () => document.querySelector('input[name="rname"]:checked')?.value;
  const init = cur();
  document.querySelectorAll('input[name="rname"]').forEach((r) => (r.onchange = () => (btn.disabled = cur() === init)));
  btn.onclick = async () => {
    const named = cur() === "1";
    btn.disabled = true;
    btn.textContent = "กำลังบันทึก…";
    try {
      await api("request", { house_id: houseId, kind: "RECEIPT_NAME", detail: named ? "ใบเสร็จระบุชื่อ-นามสกุลจากโปรไฟล์บ้าน" : "ไม่ประสงค์รับใบเสร็จระบุชื่อ (ใช้ชื่อ LINE)", payload: { named } });
      setFlash("ok", named ? "บันทึกแล้ว — ใบเสร็จจะระบุชื่อ-นามสกุลจากโปรไฟล์บ้าน ตั้งแต่การแจ้งชำระครั้งถัดไป" : "บันทึกแล้ว — ใบเสร็จจะใช้ชื่อ LINE ตั้งแต่การแจ้งชำระครั้งถัดไป");
      await load();
      render();
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
}
function bindProfile() {
  bindHouseSelect();
  bindStaffCard();
  bindOwnerCard();
  bindReceiptName();
  if (window.__scrollStars) {
    window.__scrollStars = false;
    setTimeout(() => document.getElementById("stars")?.scrollIntoView({ behavior: "smooth" }), 60);
  }
  celebrateStars();
  document.getElementById("btnUnlink").onclick = async (e) => {
    if (!confirm("ยืนยันยกเลิกการผูกบ้านนี้?")) return;
    e.target.disabled = true;
    try {
      await api("request", { house_id: houseId, kind: "UNLINK", detail: "ลูกบ้านยกเลิกเอง" });
      setFlash("ok", "ยกเลิกการผูกแล้ว");
      await load();
      render();
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
}

// ───────────── คำขอส่วนลดทำตามระเบียบ (เซ็นบนจอ หรือพิมพ์เซ็นแล้วอัปโหลด) ─────────────
const FORM_URL = () => new URL("discount-form.pdf", location.href).href;
const pendingDiscount = () =>
  (me.requests ?? []).find((r) => r.kind === "DISCOUNT" && r.house_no === house()?.house_no && ["NEW", "RECEIVED", "IN_APPROVAL"].includes(r.status));
let sigDirty = false;
let discFile = null; // { base64, mime }
const DSTATE = {
  APPROVED: ["ได้รับอนุมัติแล้ว", "b-ok"],
  APPROVED_FUTURE: ["อนุมัติแล้ว (รอวันเริ่มมีผล)", "b-ok"],
  PENDING: ["รอพิจารณา", "b-warn"],
  RETURNED: ["รอพิจารณา (กำลังตรวจเพิ่มเติม)", "b-warn"],
  REJECTED: ["ไม่ได้รับอนุมัติ", "b-bad"],
  REVOKED: ["ถูกยกเลิกสิทธิ์", "b-bad"],
  EXPIRED: ["สิทธิ์หมดอายุ", "b-bad"],
  NONE: ["ยังไม่ได้ยื่นคำขอ", ""],
};
const DOCST = { APPROVED: "b-ok", APPROVED_FUTURE: "b-ok", PENDING: "b-warn", REJECTED: "b-bad", REVOKED: "b-bad", EXPIRED: "", CANCELLED: "" };
const discOf = () => {
  const d = house()?.data?.discount ?? null;
  // คำขอที่เพิ่งยื่นแต่นิติฯ ยังไม่ซิงก์ → ถือว่ารอพิจารณา
  if (pendingDiscount() && (!d || !["APPROVED", "APPROVED_FUTURE", "PENDING", "RETURNED"].includes(d.state)))
    return { ...(d ?? { docs: [], history: [] }), state: "PENDING", note: "นิติฯ จะรับเรื่องในรอบซิงก์ถัดไป" };
  // บ้านที่เพิ่งผูก (ยังไม่มีรายละเอียดจนกว่านิติฯ จะซิงก์) → ใช้สถานะย่อจากโปรแกรม ยื่นคำขอได้ทันที
  if (!d && !house()?.data && house()?.lite?.ds) return { state: house().lite.ds, docs: [], history: [], lite: true };
  return d ?? { state: house()?.data?.compliance ? "APPROVED" : "NONE", docs: [], history: [], from: house()?.data?.compliance?.from, to: house()?.data?.compliance?.to, lite: !house()?.data };
};
/** ปิดรับคำขอส่วนลดแล้ว → วันสุดท้าย (YYYY-MM-DD) · "" = ยังเปิดรับ (ตั้งที่ค่าระบบในโปรแกรม) */
const discountClosed = () => {
  const until = me.village?.discount_apply_until;
  if (!until) return "";
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  return today > until ? until : "";
};
const dBadge = (st) => `<span class="badge ${DSTATE[st]?.[1] ?? ""}">${esc(DSTATE[st]?.[0] ?? st)}</span>`;
function viewDiscount() {
  const d = discOf();
  const canApply = ["NONE", "REJECTED", "REVOKED", "EXPIRED"].includes(d.state);
  const period = d.from ? `ตั้งแต่ ${thDate(d.from)}${d.to ? ` ถึง ${thDate(d.to)}` : " (ไม่มีกำหนดสิ้นสุด)"}` : "";
  const status = `${msg()}${hero("discount", ["APPROVED", "APPROVED_FUTURE"].includes(d.state) ? "เย้! บ้านคุณได้<b>ส่วนลดทำตามระเบียบ</b> อย่าลืมชำระตรงเวลานะครับ ไม่งั้นส่วนลดหายนะ" : "ทำตามระเบียบหมู่บ้าน รับ<b>ส่วนลดค่าส่วนกลาง</b>ได้ครับ")}<div class="card">${houseSelect()}<h2 style="margin-top:10px">ส่วนลดค่าส่วนกลาง (ปฏิบัติตามระเบียบ)</h2>
    <div class="row" style="border:0"><div>สถานะ</div><div>${dBadge(d.state)}</div></div>
    ${period ? `<div class="muted">${["PENDING", "RETURNED"].includes(d.state) ? "ช่วงที่ขอ" : "ช่วงที่มีผล"}: ${esc(period)}</div>` : ""}
    ${d.note ? `<div class="alert ${["REJECTED", "REVOKED"].includes(d.state) ? "err" : "info"}" style="margin-top:8px">${["REJECTED", "REVOKED"].includes(d.state) ? "เหตุผล: " : ""}${esc(d.note)}</div>` : ""}
    ${["APPROVED", "APPROVED_FUTURE"].includes(d.state) ? `<div class="muted" style="margin-top:6px">ระบบหักส่วนลดให้อัตโนมัติในหน้าแจ้งชำระ</div>` : ""}
    ${d.lite ? `<div class="alert info" style="margin-top:8px">ผูกบัญชีแล้ว รอนิติฯ ยืนยัน — <b>ยื่นคำขอได้เลย</b> · รายละเอียด/เอกสารจะแสดงหลังนิติฯ ซิงก์รอบถัดไป${me.as_of ? ` (ซิงก์ล่าสุด ${esc(thDateTime(me.as_of))})` : ""}</div>` : ""}
  </div>
  <div class="card"><h2>เอกสารของฉัน</h2>
    ${(d.docs ?? []).length ? d.docs.map((x) => `<div class="row"><div style="min-width:0">${esc(x.label)}${x.status ? ` <span class="badge ${DOCST[x.status] ?? ""}">${esc(x.status_label ?? x.status)}</span>` : ""}${x.status_note ? `<div class="muted">${["REJECTED", "REVOKED", "CANCELLED"].includes(x.status) ? "เหตุผล: " : ""}${esc(x.status_note)}</div>` : ""}<div class="muted">ยื่นเมื่อ ${thDateTime(x.at)}</div></div><button class="ghost doc" data-id="${x.id}" style="width:auto;margin:0;padding:6px 14px;white-space:nowrap;flex:0 0 auto;align-self:center">เปิดดู</button></div>`).join("") : `<div class="muted">ยังไม่มีเอกสาร${d.state === "PENDING" ? " (เอกสารจะแสดงหลังนิติฯ ซิงก์ข้อมูล)" : ""}</div>`}
  </div>
  ${(d.history ?? []).length ? `<div class="card"><h2>ประวัติ</h2>${d.history.map((h) => `<div class="row"><div>${esc(h.text)}${h.note ? `<div class="muted">${esc(h.note)}</div>` : ""}</div><div class="muted" style="white-space:nowrap">${h.at ? thDate(h.at) : ""}</div></div>`).join("")}</div>` : ""}`;
  if (!canApply) return status;
  const closed = discountClosed();
  if (closed)
    return `${status}<div class="card" id="discClosed"><h2>ปิดรับคำขอแล้ว</h2>
      ${hero("sleepy", `ปิดรับคำขอส่วนลดแล้วครับ <b>ยื่นได้ถึง ${esc(thDate(closed))}</b> หากนิติฯ เปิดรับรอบใหม่ จะประกาศให้ทราบครับ`)}
      <button class="ghost" onclick="location.hash='#contact'">ติดต่อนิติฯ</button>
    </div>`;
  // ยื่นได้ 2 แบบ: เซ็นออนไลน์ (ต้องมีโปรไฟล์ — น้องกรอกแบบฟอร์มให้) หรือ พิมพ์แบบฟอร์มไปเซ็นแล้วอัปโหลด (กระดาษ)
  const o = ownerView();
  const waitName = nameAwaitingStaff();
  const isOwner = isOwnerLine();
  // เจ้าของบ้าน (ผู้ติดต่อหลัก): ต้องกรอกโปรไฟล์ (ข้อมูลเจ้าของบ้าน) ก่อนยื่นทุกแบบ
  // ผู้ติดต่ออื่น/ผู้เช่า: เซ็นออนไลน์ไม่ได้ แต่อัปโหลดแบบฟอร์มที่เซ็นเองได้เสมอ (ไม่ต้องรอโปรไฟล์เจ้าของบ้าน)
  // บ้านที่เพิ่งผูก: โปรแกรมมีโปรไฟล์เจ้าของแล้ว (แต่ยังไม่ส่งรายละเอียดมา) → ไม่ต้องกรอกซ้ำ ใช้แบบอัปโหลดได้
  if (!o && isOwner && !(house()?.lite?.hp))
    return `${status}<div class="card" id="needProfile"><h2>กรอกโปรไฟล์ก่อนยื่นคำขอ</h2>
      ${hero("profile", "ก่อนยื่นขอส่วนลด กรอก<b>ข้อมูลเจ้าของบ้าน</b>ในโปรไฟล์ก่อนนะครับ ใช้เวลาไม่ถึง 1 นาที")}
      <button onclick="window.__openProfileForm=true;location.hash='#profile'">แก้ไขโปรไฟล์</button>
    </div>`;
  const ready = isOwner && !!(o && o.first_name && o.last_name && !waitName);
  if (!isOwner) discMode = "upload"; // ผู้ติดต่อคนอื่นของบ้าน → อัปโหลดแบบฟอร์มที่เซ็นเองเท่านั้น
  if (!discMode) discMode = ready ? "sign" : "upload";
  const tabs = `<div class="seg" style="margin:4px 0 12px">
      <button class="${discMode === "sign" ? "" : "ghost"}" data-dmode="sign" ${isOwner ? "" : "disabled"}>เซ็นออนไลน์</button>
      <button class="${discMode === "upload" ? "" : "ghost"}" data-dmode="upload">พิมพ์ / อัปโหลด</button>
    </div>
    ${isOwner ? "" : `<p class="warn-red" id="ownerOnly">เมนูเซ็นออนไลน์สำหรับผู้ติดต่อหลักหรือเจ้าของบ้านเท่านั้น — ท่านยังอัปโหลดเอกสารออนไลน์ได้: พิมพ์แบบฟอร์ม กรอกชื่อของท่าน เซ็น แล้วอัปโหลดด้านล่างครับ</p>`}`;
  const head = `<h2>${d.state === "NONE" ? "ยื่นคำขอส่วนลด" : "ยื่นคำขอใหม่"}</h2>${tabs}`;
  const terms = `<label style="margin-top:14px">เงื่อนไข (ข้อตกลงในแบบฟอร์ม)</label>
    <div class="terms">${DISC_TERMS.map((t, i) => `<p><b>${i + 1}.</b> ${esc(t)}</p>`).join("")}<p class="muted">ระเบียบข้อ 4–6: ห้ามยึดถือ/ครอบครองพื้นที่ส่วนกลาง · ห้ามก่อสร้างหรือวางสิ่งของบนพื้นที่ส่วนกลาง · จอดรถภายในรั้วบ้าน ไม่จอดกีดขวางทางเข้า-ออกบ้านผู้อื่น</p></div>`;
  if (discMode === "upload")
    return `${status}<div class="card">
    ${hero("sign", "ชอบแบบกระดาษ? <b>พิมพ์ฟอร์ม</b> กรอกและเซ็นให้ครบ แล้ว<b>ถ่ายรูปหรือสแกน</b>ส่งมาได้เลยครับ")}
    ${head}
    <p><b>1.</b> ดาวน์โหลดแบบฟอร์มไปพิมพ์ หรือรับแบบฟอร์มได้ที่สำนักงานนิติฯ</p>
    <button class="ghost" id="btnPrintForm">ดาวน์โหลดแบบฟอร์ม (PDF)</button>
    <p class="muted">เปิดแล้วกด "บันทึก/แชร์" เพื่อส่งไปพิมพ์ หรือเก็บไว้ในเครื่อง</p>
    <p style="margin-top:12px"><b>2.</b> กรอกข้อมูลและเซ็นชื่อในแบบฟอร์มให้ครบ</p>
    <p style="margin-top:12px"><b>3.</b> ถ่ายรูปทุกหน้า หรือแนบไฟล์สแกน (PDF) ที่เซ็นแล้ว</p>
    <input type="file" id="dfiles" accept="image/*,application/pdf" multiple class="filepick-input" />
    <label for="dfiles" class="filepick-btn"><img src="${MASCOT("attach")}" alt="" />เลือกรูป / ไฟล์ PDF</label>
    <div id="dfileList" class="muted" style="margin-top:6px">ยังไม่ได้เลือกไฟล์ (เลือกได้หลายรูป สูงสุด 4 รูป หรือ PDF 1 ไฟล์)</div>
    ${terms}
    <div class="check" style="margin-top:10px"><input type="checkbox" id="dok" /><label for="dok" style="margin:0">ข้าพเจ้ายืนยันว่าเอกสารที่แนบเป็นแบบฟอร์มที่ข้าพเจ้ากรอกและลงนามเอง และยอมรับเงื่อนไขทั้งหมด</label></div>
    <button id="btnDiscUp">ส่งแบบฟอร์มที่เซ็นแล้ว</button>
  </div>`;
  if (!ready)
    return `${status}<div class="card">
      ${head}
      ${hero("profile", waitName ? "การเปลี่ยนชื่อในโปรไฟล์ <b>รอนิติฯ ยืนยัน</b> อยู่ครับ ยืนยันแล้วกลับมาเซ็นออนไลน์ได้เลย (หรือใช้แบบพิมพ์ฟอร์ม/อัปโหลดก็ได้)" : "เซ็นออนไลน์ต้อง<b>กรอกโปรไฟล์</b> (คำนำหน้า ชื่อ นามสกุล) ก่อนนะครับ น้องจะกรอกแบบฟอร์มให้อัตโนมัติ")}
      ${waitName ? "" : `<button onclick="window.__openProfileForm=true;location.hash='#profile'">แก้ไขโปรไฟล์</button>`}
    </div>`;
  const f = formValues();
  return `${status}<div class="card">
    ${hero("sign", "น้องกรอกแบบฟอร์มให้แล้วครับ <b>เปิดอ่านแบบฟอร์ม PDF ให้ครบทุกหน้า</b>ก่อน แล้วค่อยเซ็นชื่อนะครับ")}
    ${head}
    <div class="row" style="border:0"><div class="muted">ชื่อผู้ยื่น</div><div><b>${esc(f.name)}</b></div></div>
    <div class="row" style="border:0"><div class="muted">บ้านเลขที่</div><div><b>${esc(house().house_no)}</b></div></div>
    <div class="row" style="border:0"><div class="muted">วันที่</div><div><b>${esc(f.date)}</b></div></div>
    <p class="muted">ข้อมูลไม่ถูกต้อง? แก้ได้ที่หน้าโปรไฟล์</p>
    <div class="read-first">
      <b>⚠️ กรุณาอ่านแบบฟอร์มให้ครบถ้วนก่อนเซ็น</b>
      <div>ลายเซ็นของท่านจะถูกใส่ลงในแบบฟอร์มนี้ และมีผลเท่ากับการเซ็นบนกระดาษ กดปุ่มด้านล่างเพื่อเปิดอ่านแบบฟอร์ม (PDF) ทุกหน้าก่อนนะครับ</div>
      <button id="btnPreview">📄 เปิดอ่านแบบฟอร์ม (PDF) ก่อนเซ็น</button>
      <div class="muted" id="readState">ยังไม่ได้เปิดอ่านแบบฟอร์ม</div>
    </div>
    ${terms}
    <div class="check" style="margin-top:10px"><input type="checkbox" id="dok" /><label for="dok" style="margin:0">ข้าพเจ้าได้<b>อ่านแบบฟอร์ม (PDF) ครบถ้วนแล้ว</b> ยอมรับเงื่อนไขทั้งหมด และยืนยันว่าจะปฏิบัติตามตลอดระยะเวลาที่ได้รับสิทธิ</label></div>
    <label>ลายเซ็น (เซ็นในกรอบด้วยนิ้ว)</label>
    <canvas id="sig" class="sigpad"></canvas>
    <button class="ghost" id="btnSigClear" style="margin-top:6px">ล้างลายเซ็น</button>
    <button id="btnDisc">ยื่นคำขอส่วนลด</button>
  </div>`;
}
let discMode = null;
const DISC_TERMS = [
  "ชำระค่าส่วนกลางภายในระยะเวลาที่นิติบุคคลกำหนด และปฏิบัติตามข้อ 4, 5 และ 6 ของระเบียบนิติบุคคลฯ ตลอดระยะเวลาที่ได้สิทธิ หากผิดข้อตกลง ยินยอมให้คณะกรรมการยกเลิกสิทธิ์และคืนส่วนลดที่ได้รับตั้งแต่เดือนที่ผิดข้อตกลง",
  "ยินยอมให้นิติบุคคลประกาศหรือเปิดเผยรายชื่อ/เลขที่บ้าน/ภาพถ่าย เพื่อให้สมาชิกร่วมกันตรวจสอบการปฏิบัติตามระเบียบ",
  "หากจะยกเลิกสิทธิ์ จะแจ้งคณะกรรมการทันที และยินยอมคืนส่วนลดที่ได้รับตั้งแต่เดือนที่ขอยกเลิก",
  "ยินยอมปฏิบัติตามประกาศ/ข้อตกลง/มติคณะกรรมการ ทั้งที่มีอยู่และที่จะประกาศในภายหน้า และยอมรับคำวินิจฉัยของคณะกรรมการในกรณีมีข้อโต้แย้ง",
];
const TH_MONTH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
function formValues() {
  const o = ownerView() ?? {};
  const name = joinName(o) || o.name || "";
  const d = new Date(Date.now() + 7 * 3600e3);
  const date = `${d.getUTCDate()} ${TH_MONTH_FULL[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`;
  const hn = String(house()?.house_no || "");
  return { name, date, house: hn.includes("/") ? hn.slice(hn.indexOf("/") + 1) : hn, houseFull: hn };
}
async function openDoc(id, btn) {
  btn.disabled = true;
  try {
    const r = await api("doc", { doc_id: id });
    await showFile(r.base64, r.mime, r.name);
  } catch (err) {
    alert(err.message);
  }
  btn.disabled = false;
}

// ───── ตัวแสดงไฟล์ในหน้า LIFF ─────
// LINE in-app browser (iOS/Android) ไม่รองรับการดาวน์โหลดไฟล์ผ่านลิงก์ blob → แสดงไฟล์ในหน้าเอง
// PDF แสดงด้วย pdf.js (โหลดเมื่อใช้ครั้งแรก) · รูปแสดงด้วย <img> · มีปุ่มบันทึก/แชร์ไฟล์
// pdf.js 3.11.174 (legacy build) วางไว้ในโฟลเดอร์ LIFF เดียวกัน — ไม่พึ่ง CDN
const PDFJS = new URL("./", location.href).href;
let pdfjsReady = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  pdfjsReady ??= new Promise((res, rej) => {
    const sc = document.createElement("script");
    sc.src = PDFJS + "pdfjs.min.js";
    sc.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdfjs.worker.min.js";
      res(window.pdfjsLib);
    };
    sc.onerror = () => {
      pdfjsReady = null;
      rej(new Error("โหลดตัวแสดง PDF ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่"));
    };
    document.head.appendChild(sc);
  });
  return pdfjsReady;
}
function viewerStyle() {
  if (document.getElementById("fvStyle")) return;
  const st = document.createElement("style");
  st.id = "fvStyle";
  st.textContent = `.fv{position:fixed;inset:0;z-index:9999;background:#1b2b3a;display:flex;flex-direction:column}
.fv-h{display:flex;gap:8px;align-items:center;padding:10px 12px;padding-top:max(10px,env(safe-area-inset-top));background:#0f1f2e;color:#fff}
.fv-h .t{flex:1;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fv-h button{width:auto;margin:0;padding:6px 14px;font-size:14px}
.fv-b{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:10px;text-align:center}
.fv-b canvas,.fv-b img{display:block;max-width:100%;height:auto;margin:0 auto 10px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.fv-b .m{color:#cfd8e1;font-size:14px;padding:30px 10px}`;
  document.head.appendChild(st);
}
async function showFile(base64, mime, name) {
  viewerStyle();
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const type = mime || (/\.pdf$/i.test(name) ? "application/pdf" : "image/jpeg");
  const ov = document.createElement("div");
  ov.className = "fv";
  ov.innerHTML = `<div class="fv-h"><div class="t">${esc(name)}</div><button class="ghost" id="fvSave">บันทึก/แชร์</button><button id="fvClose">ปิด</button></div><div class="fv-b" id="fvBody"><div class="m">กำลังเปิดไฟล์…</div></div>`;
  document.body.appendChild(ov);
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  let url = null;
  const close = () => {
    ov.remove();
    document.body.style.overflow = prevOverflow;
    if (url) URL.revokeObjectURL(url);
  };
  ov.querySelector("#fvClose").onclick = close;
  ov.querySelector("#fvSave").onclick = async () => {
    try {
      const file = new File([bytes], name, { type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
        return;
      }
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
    url ??= URL.createObjectURL(new Blob([bytes], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
  };
  const body = ov.querySelector("#fvBody");
  try {
    if (type.startsWith("image/")) {
      url = URL.createObjectURL(new Blob([bytes], { type }));
      body.innerHTML = `<img alt="${esc(name)}" src="${url}" />`;
      return;
    }
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
    body.innerHTML = "";
    const width = Math.min(body.clientWidth - 20, 900);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (let i = 1; i <= pdf.numPages; i++) {
      if (!ov.isConnected) return;
      const page = await pdf.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: (width / vp1.width) * dpr });
      const c = document.createElement("canvas");
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      c.style.width = `${Math.floor(vp.width / dpr)}px`;
      body.appendChild(c);
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    }
  } catch (err) {
    body.innerHTML = `<div class="m">${esc(err.message || "เปิดไฟล์ไม่สำเร็จ")}<br><br>กด “บันทึก/แชร์” เพื่อเปิดด้วยแอปอื่น</div>`;
  }
}

function setupSigPad(c) {
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const ctx = c.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#0b2a6f";
  let drawing = false, last = null;
  const pt = (e) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  c.onpointerdown = (e) => { drawing = true; last = pt(e); c.setPointerCapture(e.pointerId); e.preventDefault(); };
  c.onpointermove = (e) => {
    if (!drawing) return;
    const p = pt(e);
    ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    if (Math.abs(p.x - last.x) + Math.abs(p.y - last.y) > 0) sigDirty = true;
    last = p; e.preventDefault();
  };
  c.onpointerup = c.onpointercancel = () => { drawing = false; };
  return () => { ctx.clearRect(0, 0, w, h); sigDirty = false; };
}
/** ภาพประทับ: ลายเซ็น (ตัดขอบ) + ชื่อ บ้านเลขที่ วันเวลา — วาดด้วย canvas เพื่อให้ตัวอักษรไทยถูกต้อง */
function stampImage(sig, name, houseNo) {
  const src = sig.getContext("2d").getImageData(0, 0, sig.width, sig.height);
  let x0 = sig.width, y0 = sig.height, x1 = 0, y1 = 0;
  for (let y = 0; y < sig.height; y++) for (let x = 0; x < sig.width; x++) if (src.data[(y * sig.width + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const out = document.createElement("canvas");
  out.width = 900; out.height = 400;
  const o = out.getContext("2d");
  const sw = Math.max(1, x1 - x0), sh = Math.max(1, y1 - y0);
  const k = Math.min(840 / sw, 230 / sh);
  o.drawImage(sig, x0, y0, sw, sh, (900 - sw * k) / 2, 10 + (230 - sh * k) / 2, sw * k, sh * k);
  o.fillStyle = "#111"; o.textAlign = "center";
  o.font = "600 44px Sarabun, sans-serif"; o.fillText(`(${name})`, 450, 290);
  const d = new Date();
  o.font = "34px Sarabun, sans-serif";
  o.fillText(`บ้านเลขที่ ${houseNo} · ${thDate(d.toISOString())} ${d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })} น.`, 450, 340);
  o.fillStyle = "#666"; o.font = "26px Sarabun, sans-serif"; o.fillText("ลงนามอิเล็กทรอนิกส์ผ่าน LINE", 450, 382);
  return out.toDataURL("image/png");
}
async function loadPdfLib() {
  if (window.PDFLib) return;
  await new Promise((ok, bad) => {
    const sc = document.createElement("script");
    sc.src = "pdf-lib.min.js";
    sc.onload = ok;
    sc.onerror = () => bad(new Error("โหลดตัวสร้าง PDF ไม่สำเร็จ กรุณาลองใหม่"));
    document.head.appendChild(sc);
  });
}
/** ข้อความภาษาไทยเป็นรูป (ตัดปัญหาสระ/วรรณยุกต์ใน PDF) */
const FORM_FONT = `Sarabun, "Noto Sans Thai", "Leelawadee UI", Thonburi, Tahoma, sans-serif`;
/**
 * ข้อความ → PNG สำหรับวางบน PDF · วัดความกว้างจากพิกเซลที่วาดจริง (มือถือแต่ละรุ่นใช้ฟอนต์ไทยต่างกัน
 * และ measureText ของบางเครื่องคืนค่าน้อยกว่าจริง → ข้อความถูกตัด) แล้วย่อทั้งภาพให้พอดีช่อง
 * คืน { png, w, h, s } หน่วย pt · s = อัตราย่อ (1 = ขนาดเต็ม)
 */
async function textPng(text, size, width) {
  try { await document.fonts.load(`600 ${size * 4}px Sarabun`); } catch { /* ใช้ฟอนต์สำรอง */ }
  const k = 4, px = size * k, H = Math.ceil(size * 1.6 * k);
  const font = `600 ${px}px ${FORM_FONT}`;
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = font;
  const pad = px;
  const c = document.createElement("canvas");
  // กว้างพอเสมอ: ไม่น้อยกว่า 1 em ต่อตัวอักษร (ไทยกว้างจริงราว 0.5–0.6 em) ไม่ว่า measureText จะคืนค่าเท่าไร
  c.width = Math.ceil(Math.max(probe.measureText(text).width * 2, [...text].length * px) + pad * 2);
  c.height = H;
  const g = c.getContext("2d");
  g.font = font;
  g.fillStyle = "#1a2a6c";
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  g.fillText(text, pad, size * 1.2 * k);
  // หาขอบซ้าย/ขวาของหมึกจริง
  const d = g.getImageData(0, 0, c.width, H).data;
  let x0 = c.width, x1 = -1;
  for (let x = 0; x < c.width; x++) {
    for (let y = 0; y < H; y++) if (d[(y * c.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; x1 = x; break; }
  }
  if (x1 < 0) { x0 = 0; x1 = 1; }
  x0 = Math.max(0, x0 - 2); x1 = Math.min(c.width - 1, x1 + 2);
  const o = document.createElement("canvas");
  o.width = x1 - x0 + 1; o.height = H;
  o.getContext("2d").drawImage(c, x0, 0, o.width, H, 0, 0, o.width, H);
  const natural = o.width / k;
  const sc = Math.min(1, width / natural);
  return { png: o.toDataURL("image/png"), w: natural * sc, h: size * 1.6 * sc, s: sc };
}
/** แบบฟอร์มที่กรอกชื่อ/บ้านเลขที่/วันที่ (+ ลายเซ็นถ้ามี) — ตำแหน่งช่องจาก me.village.discount_fields */
async function filledPdf(sig) {
  await loadPdfLib();
  const res = await fetch(FORM_URL(), { cache: "no-cache" });
  if (!res.ok) throw new Error("โหลดแบบคำขอไม่สำเร็จ");
  const doc = await window.PDFLib.PDFDocument.load(await res.arrayBuffer());
  const pages = doc.getPages();
  const f = formValues();
  const F = me.village?.discount_fields;
  if (F) {
    const pg = pages[Math.min(Math.max(F.page || 1, 1), pages.length) - 1];
    for (const h of F.hide ?? []) pg.drawRectangle({ x: h.x, y: h.y, width: h.w, height: h.h, color: { type: "RGB", red: 1, green: 1, blue: 1 } });
    const put = async (box, text, align) => {
      if (!box || !text) return;
      const size = box.size || 13;
      const t = await textPng(text, size, box.w);
      const img = await doc.embedPng(t.png);
      const x = (align || box.align) === "center" ? box.x + (box.w - t.w) / 2 : box.x;
      pg.drawImage(img, { x, y: box.y - size * 0.4 * t.s, width: t.w, height: t.h });
    };
    await put(F.date, f.date);
    await put(F.name, f.name);
    await put(F.house, f.house);
    await put(F.name2, f.name, "center");
    if (sig && F.sig) {
      const png = await doc.embedPng(trimSig(sig));
      const k = Math.min(F.sig.w / png.width, F.sig.h / png.height);
      pg.drawImage(png, { x: F.sig.x + (F.sig.w - png.width * k) / 2, y: F.sig.y, width: png.width * k, height: png.height * k });
      const st = await textPng(`ลงนามอิเล็กทรอนิกส์ผ่าน LINE · ${f.date} ${new Date().toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })} น.`, 7, 240);
      const stamp = await doc.embedPng(st.png);
      const cx = F.name2 ? F.name2.x + F.name2.w / 2 : F.sig.x + F.sig.w / 2;
      pg.drawImage(stamp, { x: cx - st.w / 2, y: (F.name2?.y ?? F.sig.y) - 16, width: st.w, height: st.h });
    }
  } else if (sig) {
    // แบบฟอร์มชั่วคราว: ประทับลายเซ็น + ชื่อ + บ้านเลขที่ในกรอบ
    const pos = me.village?.discount_sig ?? { page: 0, x: 330, y: 90, w: 180 };
    const idx = pos.page > 0 ? Math.min(pos.page, pages.length) - 1 : Math.max(0, pages.length - 1 + pos.page);
    const png = await doc.embedPng(stampImage(sig, f.name, f.houseFull));
    pages[idx].drawImage(png, { x: pos.x, y: pos.y, width: pos.w, height: (pos.w * png.height) / png.width });
  }
  doc.setSubject(`คำขอส่วนลดทำตามระเบียบ บ้าน ${f.houseFull}`);
  doc.setKeywords([`house:${f.houseFull}`, `signed:${new Date().toISOString()}`, "LINE e-sign"]);
  doc.setModificationDate(new Date());
  return doc.save();
}
function trimSig(sig) {
  const src = sig.getContext("2d").getImageData(0, 0, sig.width, sig.height);
  let x0 = sig.width, y0 = sig.height, x1 = 0, y1 = 0;
  for (let y = 0; y < sig.height; y++) for (let x = 0; x < sig.width; x++) if (src.data[(y * sig.width + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const w = Math.max(1, x1 - x0 + 8), h = Math.max(1, y1 - y0 + 8);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").drawImage(sig, x0 - 4, y0 - 4, w, h, 0, 0, w, h);
  return c.toDataURL("image/png");
}
const toB64 = (bytes) => {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
function bindDiscount() {
  bindHouseSelect();
  document.querySelectorAll("button.doc").forEach((b) => (b.onclick = () => openDoc(b.dataset.id, b)));
  document.querySelectorAll("[data-dmode]").forEach((b) => (b.onclick = () => {
    if (b.dataset.dmode === "sign" && !isOwnerLine()) return setFlash("err", "เมนูนี้สำหรับผู้ติดต่อหลักหรือเจ้าของบ้านเท่านั้น"), render();
    discMode = b.dataset.dmode;
    render();
  }));
  const detailText = () => {
    const f = formValues();
    const o = ownerView() ?? {};
    if (!isOwnerLine()) return `ยื่นโดยผู้ติดต่อของบ้าน (LINE: ${me.user?.name || "-"}) · บ้าน ${f.houseFull} · ชื่อผู้ยื่นตามแบบฟอร์มที่แนบ`;
    return `${f.name ? `ชื่อ ${f.name} · ` : ""}บ้าน ${f.houseFull}${o.mobile ? ` · โทร ${o.mobile}` : ""}`;
  };
  const submit = async (btn, sign_mode, makeFile) => {
    btn.disabled = true;
    btn.textContent = "กำลังส่ง…";
    try {
      const file_base64 = toB64(await makeFile());
      await api("request", { house_id: houseId, kind: "DISCOUNT", detail: detailText() + (sign_mode === "UPLOAD" ? " · แบบฟอร์มกระดาษ (อัปโหลด)" : ""), sign_mode, file_base64 });
      setFlash("ok", "ยื่นคำขอส่วนลดแล้ว นิติฯ จะแจ้งผลทาง LINE");
      discMode = null;
      await load();
      location.hash = "#notices";
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
  // ── พิมพ์ฟอร์ม / อัปโหลด ──
  const pf = document.getElementById("btnPrintForm");
  if (pf) {
    pf.onclick = async (e) => {
      e.target.disabled = true;
      try {
        // แบบพิมพ์/อัปโหลด = แบบฟอร์มเปล่าเสมอ (ไม่เติมชื่อ บ้านเลขที่ วันที่) — รองรับผู้เช่ายื่นแทนเจ้าของบ้าน
        const res = await fetch(FORM_URL(), { cache: "no-cache" });
        if (!res.ok) throw new Error("โหลดแบบฟอร์มไม่สำเร็จ");
        const bytes = new Uint8Array(await res.arrayBuffer());
        await showFile(toB64(bytes), "application/pdf", `แบบฟอร์มขอส่วนลด-${house().house_no.replace(/\//g, "-")}.pdf`);
      } catch (err) {
        alert(err.message);
      }
      e.target.disabled = false;
    };
    const inp = document.getElementById("dfiles");
    inp.onchange = () => {
      const fs = [...(inp.files ?? [])];
      document.getElementById("dfileList").textContent = fs.length ? fs.map((x) => x.name).join(", ") : "ยังไม่ได้เลือกไฟล์";
    };
    document.getElementById("btnDiscUp").onclick = async (e) => {
      const fs = [...(inp.files ?? [])];
      if (!fs.length) return alert("กรุณาแนบรูปหรือไฟล์แบบฟอร์มที่เซ็นแล้ว");
      const pdfs = fs.filter((x) => x.type === "application/pdf" || /\.pdf$/i.test(x.name));
      const imgs = fs.filter((x) => x.type.startsWith("image/"));
      if (pdfs.length && fs.length > 1) return alert("แนบ PDF ได้ 1 ไฟล์ หรือแนบเป็นรูป (สูงสุด 4 รูป)");
      if (!pdfs.length && (imgs.length !== fs.length || imgs.length > 4)) return alert("แนบเป็นรูปได้สูงสุด 4 รูป (JPG/PNG)");
      if (pdfs.length && pdfs[0].size > 8 * 1024 * 1024) return alert("ไฟล์ PDF ใหญ่เกิน 8 MB");
      if (!document.getElementById("dok").checked) return alert("กรุณาติ๊กยืนยันและยอมรับเงื่อนไข");
      await submit(e.target, "UPLOAD", async () => (pdfs.length ? new Uint8Array(await pdfs[0].arrayBuffer()) : await imagesToPdf(imgs)));
    };
    return;
  }
  // ── เซ็นออนไลน์ ──
  const pv = document.getElementById("btnPreview");
  if (!pv) return;
  let readPdf = false;
  pv.onclick = async (e) => {
    e.target.disabled = true;
    try {
      await showFile(toB64(await filledPdf(null)), "application/pdf", "แบบฟอร์มขอส่วนลด.pdf");
      readPdf = true;
      const st = document.getElementById("readState");
      if (st) {
        st.textContent = "✓ เปิดอ่านแบบฟอร์มแล้ว";
        st.classList.add("ok");
      }
    } catch (err) {
      alert(err.message);
    }
    e.target.disabled = false;
  };
  sigDirty = false;
  const clear = setupSigPad(document.getElementById("sig"));
  document.getElementById("btnSigClear").onclick = clear;
  document.getElementById("btnDisc").onclick = async (e) => {
    if (!readPdf) return alert("กรุณากด \"เปิดอ่านแบบฟอร์ม (PDF) ก่อนเซ็น\" และอ่านให้ครบทุกหน้าก่อนยื่นคำขอครับ");
    if (!document.getElementById("dok").checked) return alert("กรุณาติ๊กยืนยันว่าอ่านแบบฟอร์มครบถ้วนและยอมรับเงื่อนไข");
    if (!sigDirty) return alert("กรุณาเซ็นชื่อในกรอบ");
    await submit(e.target, "SIGNED", () => filledPdf(document.getElementById("sig")));
  };
}
/** รวมรูปถ่ายแบบฟอร์ม (หลายหน้า) เป็น PDF ไฟล์เดียว — ย่อรูปให้ขนาดพอดีส่งได้ */
async function imagesToPdf(files) {
  await loadPdfLib();
  const doc = await window.PDFLib.PDFDocument.create();
  for (const f of files) {
    const { dataUrl } = await resizeImage(f);
    const jpg = await doc.embedJpg(Uint8Array.from(atob(dataUrl.split(",")[1]), (c) => c.charCodeAt(0)));
    const w = 595.28, h = 841.89; // A4
    const sc = Math.min(w / jpg.width, h / jpg.height);
    const page = doc.addPage([w, h]);
    page.drawImage(jpg, { x: (w - jpg.width * sc) / 2, y: (h - jpg.height * sc) / 2, width: jpg.width * sc, height: jpg.height * sc });
  }
  return await doc.save();
}

// ───────────── หน้าใหม่: หน้าแรก · ติดต่อนิติฯ · ติดต่อแอดมิน · ดาวสะสม ─────────────
const FOOT = `<footer>Developed by © 2026 !'m A12m</footer>`;
/** หัวหน้า: หัวข้อใหญ่ + น้องบ้านจังทางขวา บนพื้นพาสเทล (pose = null → ไม่แสดงรูป ใช้กับหน้าที่มีน้องบ้านจังพูดอยู่แล้ว) */
const pageHead = (title, sub, pose, grad = "mint", back = "") =>
  `<div class="ph g-${grad}"${pose ? "" : ` style="min-height:0;padding-bottom:12px"`}>${back ? `<a class="back" href="${back}">‹ กลับ</a>` : ""}<h1${pose ? "" : ` style="width:100%"`}>${title}</h1>${sub ? `<p${pose ? "" : ` style="width:100%"`}>${sub}</p>` : ""}${pose ? `<img src="${MASCOT(pose)}" alt="" />` : ""}</div>`;
const mImg = (pose, cls = "") => `<img src="${MASCOT(pose)}" alt=""${cls ? ` class="${cls}"` : ""} />`;
const linkOf = (b) => (b.link === "VIEW" && b.view ? `#${b.view}` : b.link === "DETAIL" ? `#news-${b.id}` : "");

// เมนูการเงิน (ยอดคงค้าง/แจ้งชำระ/ใบเสร็จ) เริ่มใช้งานตามวันที่นิติฯ ตั้ง — ก่อนหน้านั้นแสดงประกาศแทน
// ยกเว้น LINE แอดมินระบบ (ตั้งในโปรแกรม) ใช้ทดสอบได้ก่อน
const financeLocked = () => !me?.tester && !!me?.village?.finance_start && todayBkk() < me.village.finance_start;
function viewFinanceSoon() {
  const d = me.village.finance_start;
  return `${msg()}${hero("notices", `เมนู <b>ยอดค้างชำระ · แจ้งชำระ · ใบเสร็จ</b><br>เริ่มใช้งาน <b>${esc(thDate(d))}</b> ครับ`)}
  <div class="card"><h2>ตอนนี้ใช้งานได้แล้ว</h2>
    <p class="muted">ระหว่างนี้ชำระค่าส่วนกลางตามช่องทางเดิมของนิติฯ ได้ตามปกติ</p>
    <a class="bigcard" href="#discount">${mImg("discount")}<div><b>ส่วนลดค่าส่วนกลาง</b><span>ยื่นคำขอส่วนลดทำตามระเบียบ</span></div><span class="ar">›</span></a>
    <a class="bigcard" href="#profile">${mImg("profile")}<div><b>โปรไฟล์ของฉัน</b><span>ข้อมูลเจ้าของบ้านสำหรับใบเสร็จ</span></div><span class="ar">›</span></a>
  </div>`;
}
const testerNote = () => (me.tester && me.village?.finance_start && todayBkk() < me.village.finance_start ? `<div class="alert info">โหมดทดสอบ (LINE แอดมินระบบ) — ลูกบ้านคนอื่นจะใช้เมนูการเงินได้ตั้งแต่ ${esc(thDate(me.village.finance_start))}</div>` : "");

// ── หน้าแรก ──
let carouselTimer = null;
/** คำทักทายตามเวลา (เวลาไทย) + ท่าน้องบ้านจัง */
function greeting() {
  const h = new Date(Date.now() + 7 * 3600e3).getUTCHours();
  if (h >= 5 && h < 12) return ["สวัสดียามเช้าครับ", "wave"];
  if (h >= 12 && h < 16) return ["สวัสดีตอนบ่ายครับ", "wave"];
  if (h >= 16 && h < 19) return ["สวัสดีตอนเย็นครับ", "wave"];
  if (h >= 19) return ["สวัสดีตอนค่ำครับ", "sleepy"];
  return ["สวัสดีครับ<br>ยังไม่นอนอีกหรอ?", "sleepy"];
}
function viewHome() {
  const h = house();
  const d = h?.data;
  const banners = me.banners ?? [];
  const lock = financeLocked();
  const owe = Number(d?.outstanding) || 0;
  const st = d?.stars;
  const disc = discOf();
  // ก่อนวันเปิดเมนูการเงิน: ทุกส่วนที่เกี่ยวกับการเงินบนหน้าแรกบอกวันที่ใช้งานได้
  const soon = lock ? `<span class="soon">ใช้งานได้ ${esc(thDate(me.village.finance_start))}</span>` : "";
  const [hello, pose] = greeting();
  return `${pageHead(hello, me.houses.length > 1 ? houseSelect() : `บ้าน ${esc(h?.house_no)}`, pose, "mint")}${msg()}
  ${banners.length ? `<div class="carousel" id="car"><div class="slides" id="slides">${banners
    .map((b) => {
      const href = linkOf(b);
      const inner = b.image ? `<img class="full" src="${esc(b.image)}" alt="${esc(b.title)}" />` : `<div class="bt">${esc(b.title)}</div>${b.subtitle ? `<div class="bs">${esc(b.subtitle)}</div>` : ""}${b.button ? `<span class="go">${esc(b.button)} ›</span>` : ""}${mImg(b.pose || "wave", "bm")}`;
      return b.link === "URL" && b.url ? `<a class="slide c-${esc(b.color)}" href="#" data-url="${esc(b.url)}">${inner}</a>` : `<a class="slide c-${esc(b.color)}" ${href ? `href="${href}"` : ""}>${inner}</a>`;
    })
    .join("")}</div></div><div class="dots" id="dots">${banners.length > 1 ? banners.map((_, i) => `<i class="${i ? "" : "on"}"></i>`).join("") : ""}</div>` : ""}
  ${lock
    ? `<a class="owe lock" href="#balance">${mImg("notices")}<div><div class="l">เมนูการเงิน (ยอดค้าง · แจ้งชำระ · ใบเสร็จ)</div><div class="a" style="font-size:17px">ใช้งานได้ ${esc(thDate(me.village.finance_start))}</div></div><span class="b">ดูรายละเอียด ›</span></a>`
    : `<a class="owe" href="#balance">${mImg(owe > 0 ? "balance" : "success")}<div><div class="l">ยอดค้างชำระรวม</div><div class="a">${d ? baht(d.outstanding) : "-"} ฿</div></div><span class="b">${owe > 0 ? "แจ้งชำระ ›" : "ดูยอด ›"}</span></a>`}
  <div class="tiles">
    <a class="tile" href="#receipts">${mImg("receipts")}<div><b>ใบเสร็จ</b>${soon || "<span>ย้อนหลัง 1 ปี</span>"}</div></a>
    <a class="tile" href="#forms">${mImg("sign")}<div><b>แบบฟอร์ม</b><span>ส่วนลด · แจ้งก่อสร้าง</span></div></a>
    <a class="tile" href="#phones">${mImg("phone")}<div><b>เบอร์ติดต่อ</b><span>นิติฯ · รปภ. · ช่าง</span></div></a>
    <a class="tile" href="#request">${mImg("request")}<div><b>ส่งคำขอ<br>ถึงนิติฯ</b><span>แก้ข้อมูล · เรื่องอื่น ๆ</span></div></a>
  </div>
  <a class="bigcard" href="#stars">${mImg(`lv${st?.level ?? 0}`)}<div><b>ดาวสะสมปี ${starYear(st) + 543}: ${st?.count ?? 0} ดวง</b><span>${lock ? `ชำระตรงเวลา รับดาวเดือนละ 1 ดวง · ${soon}` : `${esc(st?.level_name ?? "เริ่มสะสมดาว")} · ชำระตรงเวลา รับดาวเดือนละ 1 ดวง`}</span></div><span class="ar">›</span></a>`;
}
function bindHome() {
  bindHouseSelect();
  celebrateStars();
  const car = document.getElementById("car");
  if (!car) return;
  car.querySelectorAll("a[data-url]").forEach((a) =>
    (a.onclick = (e) => {
      e.preventDefault();
      const url = a.dataset.url;
      if (liff.isInClient()) liff.openWindow({ url, external: true });
      else window.open(url, "_blank");
    }),
  );
  const slides = document.getElementById("slides");
  const dots = [...document.querySelectorAll("#dots i")];
  const n = slides.children.length;
  if (n < 2) return;
  let i = 0;
  const go = (k) => {
    i = (k + n) % n;
    slides.style.transform = `translateX(-${i * 100}%)`;
    dots.forEach((d, j) => d.classList.toggle("on", j === i));
  };
  const restart = () => {
    clearInterval(carouselTimer);
    // สลับแบนเนอร์ตามเวลาที่นิติฯ ตั้งในโปรแกรม (5–120 วินาที · ค่าเริ่มต้น 30)
    const sec = Number(me.village?.banner_seconds);
    carouselTimer = setInterval(() => go(i + 1), (sec >= 5 && sec <= 120 ? sec : 30) * 1000);
  };
  let x0 = null;
  car.addEventListener("touchstart", (e) => (x0 = e.touches[0].clientX), { passive: true });
  car.addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 40) {
      go(i + (dx < 0 ? 1 : -1));
      restart();
    }
  });
  restart();
}
function viewNews(id) {
  const b = (me.banners ?? []).find((x) => String(x.id) === String(id));
  if (!b) return `${pageHead("ประกาศนี้หมดเวลาแล้ว", "", "info", "sky", "#home")}<div class="card">${emptyBox("ไม่พบประกาศ หรือพ้นช่วงเวลาที่แสดงแล้ว")}</div>`;
  const grad = { mint: "mint", pink: "pink", peach: "peach", sky: "sky", lavender: "lav", butter: "butter" }[b.color] ?? "mint";
  return `${pageHead(esc(b.detail_title || b.title), esc(b.subtitle || ""), b.pose || "wave", grad, "#home")}
  ${b.image ? `<img src="${esc(b.image)}" alt="" style="width:100%;border-radius:20px;margin-bottom:12px" />` : ""}
  <div class="card"><div class="detail">${esc(b.detail || "")}</div></div>`;
}

// ── ติดต่อนิติฯ ──
function viewContact() {
  const v = me.village ?? {};
  return `${pageHead("ติดต่อนิติฯ", "ส่งคำขอ คุยกับเจ้าหน้าที่ หรือดูว่านิติฯ มีใครบ้าง", "contact", "sky")}${msg()}
  <a class="bigcard" href="#request">${mImg("request")}<div><b>ส่งคำขอถึงนิติฯ</b><span>แก้ข้อมูล แจ้งเรื่อง แนบรูป และติดตามผลได้</span></div><span class="ar">›</span></a>
  <a class="bigcard" href="#forms">${mImg("sign")}<div><b>แบบฟอร์ม</b><span>ขอส่วนลดค่าส่วนกลาง · แจ้งก่อสร้าง / ต่อเติม</span></div><span class="ar">›</span></a>
  <button class="bigcard" id="btnChat">${mImg("chat")}<div><b>แชตกับนิติฯ</b><span>กลับไปที่แชต LINE OA แล้วพิมพ์คุยกับเจ้าหน้าที่ได้เลย</span></div><span class="ar">›</span></button>
  <a class="bigcard" href="#info">${mImg("info")}<div><b>ข้อมูลนิติฯ หมู่บ้าน</b><span>คณะกรรมการและช่องทางติดต่อ<br><span style="color:#d04a66;display:inline">อัปเดตเร็วๆ นี้ โปรดติดตาม</span></span></div><span class="ar">›</span></a>
  <a class="bigcard" href="#phones">${mImg("phone")}<div><b>เบอร์ติดต่อในหมู่บ้าน</b><span>นิติฯ · รปภ. · ช่าง · หน่วยงานต่างๆ</span></div><span class="ar">›</span></a>
  ${v.phone || v.contact_url ? `<div class="card"><h2>สำนักงานนิติฯ</h2><div class="muted">${esc(v.name)}${v.address ? `<br>${esc(v.address)}` : ""}</div>
    ${v.phone ? `<a href="tel:${esc(String(v.phone).replace(/[^0-9+]/g, ""))}"><button class="ghost">โทร ${esc(v.phone)}</button></a>` : ""}
    ${v.contact_url ? `<button id="btnContact">${esc(v.contact_label || "ติดต่อนิติฯ")}</button>` : ""}</div>` : ""}`;
}
function bindContact() {
  document.getElementById("btnChat").onclick = () => {
    // แชตกับนิติฯ = แชตของ LINE OA เอง → ปิดหน้านี้กลับไปที่ห้องแชต
    if (liff.isInClient()) liff.closeWindow();
    else alert("เปิดแชตกับ LINE ของนิติฯ ในแอป LINE ได้เลยครับ");
  };
  const bc = document.getElementById("btnContact");
  if (bc) bc.onclick = () => {
    const url = me.village.contact_url;
    if (url.startsWith("https://")) liff.openWindow({ url, external: false });
    else location.href = url;
  };
}
function viewInfo() {
  return `${pageHead("ข้อมูลนิติฯ หมู่บ้าน", "คณะกรรมการ และช่องทางติดต่อของแต่ละท่าน", "info", "sky", "#contact")}
  <div class="card" style="text-align:center">${mImg("sleepy")}<h2 style="margin-top:6px">อัปเดตเร็วๆ นี้ โปรดติดตาม</h2>
    <p class="muted">น้องบ้านจังกำลังรวบรวมรายชื่อคณะกรรมการนิติฯ และช่องทางติดต่อส่วนตัวของแต่ละท่านให้อยู่นะครับ</p></div>`;
}
function viewPhones() {
  const v = me.village ?? {};
  return `${pageHead("เบอร์ติดต่อ", "มีเรื่องด่วน โทรหาได้เลยครับ", "phone", "sky", "#home")}
  ${v.phone ? `<div class="card"><div class="row" style="border:0"><div><b>สำนักงานนิติฯ</b><div class="muted">${esc(v.phone)}</div></div><a class="callbtn" href="tel:${esc(tel(v.phone))}"><img src="${MASCOT("phone")}" alt="" />โทร</a></div></div>` : ""}
  ${contactsCard() || `<div class="card">${emptyBox("นิติฯ ยังไม่ได้เผยแพร่เบอร์ติดต่อ")}</div>`}
  <div class="card"><h2>รู้จักช่างหรือร้านดีๆ?</h2><p class="muted">แนะนำเบอร์ให้นิติฯ เพิ่มในสมุดเบอร์ของหมู่บ้านได้ครับ</p>
    <button onclick="window.__preKind='PHONE';location.hash='#request'">เพิ่มเบอร์ติดต่อ</button></div>`;
}
/** ซอยที่เป็นเลข (5, 12A) → "ซอย 5" · ชื่ออื่น (ถนนเมน) แสดงตามที่ตั้งไว้ — ตรงกับ soiLabel ในโปรแกรม */
function soiLabel(v) {
  const x = String(v ?? "").trim();
  if (!x) return "-";
  return /^\d+[A-Za-zก-ฮ]?$/.test(x) ? `ซอย ${x}` : x;
}
const REQ_KINDS = ["CONTACT", "OWNER", "AREA", "SOI", "PHONE", "OTHER"];
const HINT = {
  CONTACT: "ระบุเบอร์โทร อีเมล ชื่อ-นามสกุล ที่อยู่ หรือเลขประจำตัวผู้เสียภาษีที่ถูกต้อง นิติฯ จะแก้ไขให้",
  OWNER: "แนบเอกสารกับนิติฯ โดยตรง — เมื่อเปลี่ยนเจ้าของ การผูก LINE เดิมจะถูกยกเลิก",
  AREA: "ระบุพื้นที่ตามโฉนด นิติฯ จะตรวจสอบและขออนุมัติ",
  SOI: "เลือกซอยหรือถนนที่ถูกต้อง (บ้านริมถนนเมนเลือก \"ถนนเมน\") นิติฯ จะตรวจสอบและแก้ไขให้ครับ",
  PHONE: "ระบุชื่อ/ประเภท (เช่น ช่างแอร์ ร้านน้ำดื่ม) เบอร์โทร และเวลาทำการ — นิติฯ จะตรวจสอบก่อนเพิ่มในสมุดเบอร์ของหมู่บ้าน",
  OTHER: "",
};
function viewRequest() {
  const mine = (me.requests ?? []).filter((r) => !["PROFILE", "DISCOUNT", "UNLINK", "SUPPORT", "CONSTRUCTION"].includes(r.kind)).slice(0, 10);
  return `${pageHead("ส่งคำขอถึงนิติฯ", "นิติฯ จะแจ้งผลทาง LINE", "request", "sky", "#contact")}${msg()}
  <div class="card">${houseSelect()}
    <label>เรื่อง</label>
    <select id="kind">${REQ_KINDS.map((k) => `<option value="${k}">${KIND_TH[k]}</option>`).join("")}</select>
    <p class="muted" id="kindHint"></p>
    <div id="soiBox" class="hidden">
      <label>ซอย / ถนนที่ถูกต้อง</label>
      <select id="soiSel"><option value="">— เลือกซอย / ถนน —</option>${(me.village?.soi_list ?? []).map((x) => `<option value="${esc(x)}">${esc(soiLabel(x))}</option>`).join("")}</select>
      <p class="muted">ปัจจุบันในระบบ: ${house()?.data?.soi ? esc(soiLabel(house().data.soi)) : "ยังไม่ระบุ"}</p>
    </div>
    <label id="detailLbl">รายละเอียด</label><textarea id="detail" rows="4"></textarea>
    <label>รูปภาพประกอบ (ไม่บังคับ)</label>
    ${filePick("reqImg", "image/*", "เลือกรูปภาพ")}
    <img id="reqPrev" class="preview hidden" alt="รูปแนบ" />
    <button id="btnReq">ส่งคำขอ</button>
  </div>
  <div class="card"><h2>คำขอของฉัน</h2>
    ${mine.length ? mine.map((r) => `<div class="row"><div>${esc(KIND_TH[r.kind] ?? r.kind)}: ${esc(r.detail)}<div class="muted">${thDateTime(r.created_at)}${r.note ? ` · ${esc(r.note)}` : ""}</div></div><div>${badge(r.status)}</div></div>`).join("") : emptyBox("ยังไม่มีคำขอ")}
  </div>`;
}
async function imageField(inputId, prevId) {
  let data = null;
  document.getElementById(inputId).onchange = async (ev) => {
    const f = ev.target.files[0];
    const prev = document.getElementById(prevId);
    if (!f) {
      data = null;
      prev.classList.add("hidden");
      return;
    }
    const { dataUrl } = await resizeImage(f);
    data = dataUrl.split(",")[1];
    prev.src = dataUrl;
    prev.classList.remove("hidden");
  };
  return () => data;
}
async function bindRequest() {
  bindHouseSelect();
  const k = document.getElementById("kind");
  const det = document.getElementById("detail");
  if (window.__preKind && REQ_KINDS.includes(window.__preKind)) k.value = window.__preKind;
  if (window.__preDetail && !det.value) det.value = window.__preDetail;
  window.__preKind = window.__preDetail = null;
  const soiSel = document.getElementById("soiSel");
  const hint = () => {
    document.getElementById("kindHint").textContent = HINT[k.value] ?? "";
    const isSoi = k.value === "SOI";
    document.getElementById("soiBox").classList.toggle("hidden", !isSoi);
    document.getElementById("detailLbl").textContent = isSoi ? "หมายเหตุ (ไม่บังคับ)" : "รายละเอียด";
  };
  k.onchange = hint;
  hint();
  const img = await imageField("reqImg", "reqPrev");
  document.getElementById("btnReq").onclick = async (e) => {
    e.target.disabled = true;
    try {
      let detail = det.value;
      let payload;
      if (k.value === "SOI") {
        if (!soiSel.value) throw new Error("เลือกซอยหรือถนนที่ถูกต้องก่อนครับ");
        payload = { soi: soiSel.value };
        detail = `ขอแก้ไขเป็น ${soiLabel(soiSel.value)}${det.value.trim() ? ` · ${det.value.trim()}` : ""}`;
      }
      await api("request", { house_id: houseId, kind: k.value, detail, payload, image_base64: img() || undefined });
      setFlash("ok", "ส่งคำขอแล้ว นิติฯ จะแจ้งผลทาง LINE");
      await load();
      render();
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
}

// ── ติดต่อแอดมิน (ปัญหาการใช้งานระบบ LINE) ──
const SUPPORT_CATS = [
  ["broken", "ใช้งานไม่ได้"],
  ["wrong", "ระบบทำงานไม่ถูกต้อง"],
  ["stale", "ข้อมูลไม่อัปเดต"],
  ["idea", "อยากให้ปรับปรุง"],
  ["other", "เรื่องอื่นๆ"],
];
function viewSupport() {
  const mine = (me.requests ?? []).filter((r) => r.kind === "SUPPORT").slice(0, 10);
  return `${pageHead("ติดต่อแอดมิน", "แจ้งปัญหาการใช้งาน ระบบทำงานไม่ถูกต้อง หรือข้อมูลไม่อัปเดต", "admin", "lav")}${msg()}
  <div class="card"><h2>เรื่องอะไร</h2>
    <div class="chips">${SUPPORT_CATS.map(([k, t], i) => `<button class="chip${i ? "" : " on"}" data-k="${k}" type="button">${mImg(k)}${t}</button>`).join("")}</div>
    <label>เล่าให้แอดมินฟังหน่อย</label><textarea id="supDetail" rows="4" maxlength="900" placeholder="เกิดอะไรขึ้น ที่หน้าไหน ประมาณกี่โมง"></textarea>
    <label>รูปหน้าจอ (ไม่บังคับ)</label>
    ${filePick("supImg", "image/*", "แนบรูปหน้าจอ")}
    <img id="supPrev" class="preview hidden" alt="รูปแนบ" />
    <button id="btnSup">ส่งถึงแอดมิน</button>
    <p class="muted">แอดมินไม่เคยขอรหัสผ่าน OTP หรือเลขบัตรใดๆ</p>
  </div>
  <div class="card"><h2>เรื่องที่เคยแจ้ง</h2>
    ${mine.length ? mine.map((r) => `<div class="row"><div>${esc(r.detail)}<div class="muted">${thDateTime(r.created_at)}${r.note ? ` · ${esc(r.note)}` : ""}</div></div><div>${badge(r.status)}</div></div>`).join("") : emptyBox("ยังไม่เคยแจ้งปัญหา")}
  </div>`;
}
async function bindSupport() {
  let cat = SUPPORT_CATS[0];
  document.querySelectorAll(".chip").forEach(
    (c) =>
      (c.onclick = () => {
        document.querySelectorAll(".chip").forEach((x) => x.classList.toggle("on", x === c));
        cat = SUPPORT_CATS.find(([k]) => k === c.dataset.k);
      }),
  );
  const img = await imageField("supImg", "supPrev");
  document.getElementById("btnSup").onclick = async (e) => {
    const text = document.getElementById("supDetail").value.trim();
    if (text.length < 3) return alert("เล่ารายละเอียดสั้นๆ ให้แอดมินหน่อยนะครับ");
    e.target.disabled = true;
    try {
      await api("request", { house_id: houseId, kind: "SUPPORT", detail: `[${cat[1]}] ${text}`.slice(0, 1000), image_base64: img() || undefined });
      setFlash("ok", "ส่งถึงแอดมินแล้ว ขอบคุณที่ช่วยแจ้งนะครับ");
      await load();
      render();
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
}

// ── ดาวสะสม (ชำระตรงเวลา เดือนละ 1 ดาว · นับใหม่ทุกปี) ──
const LEVELS = [
  [0, "เริ่มสะสมดาว"],
  [1, "ต้นกล้า"],
  [4, "บ้านอบอุ่น"],
  [8, "บ้านขยัน"],
  [12, "บ้านดีเด่น"],
];
const starSvg = (on) =>
  `<svg viewBox="0 0 24 24"><path d="M12 2.6l2.85 6.05 6.6.8-4.86 4.57 1.26 6.55L12 17.3l-5.85 3.27 1.26-6.55L2.55 9.45l6.6-.8z" fill="${on ? "#f6c945" : "#e8eee9"}" stroke="${on ? "#e0a800" : "#d6dfd9"}" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
/** ปีของดาวสะสม: ก่อนวันเปิดเมนูการเงิน = ปีที่เริ่มสะสม (เช่น 2570) · หลังจากนั้น = ปีปัจจุบันตามข้อมูลจากโปรแกรม */
const starYear = (st) => {
  const fs = me?.village?.finance_start;
  if (fs && todayBkk() < fs) return Number(fs.slice(0, 4));
  return st?.year ?? Number(todayBkk().slice(0, 4));
};
const ST_TH = { STAR: "ได้ดาว", MISS: "ไม่ทัน", WAIT: "รอชำระ", NONE: "-" };
function starsCard() {
  const st = house()?.data?.stars ?? { year: starYear(null), count: 0, months: Array(12).fill("NONE"), streak: 0, saved: "0.00", level: 0, level_name: "เริ่มสะสมดาว" };
  const next = LEVELS.find(([min]) => min > st.count);
  return `<div class="card" id="stars"><h2>ดาวสะสม ปี ${starYear(st) + 543}</h2>
    <div class="lvl">${mImg(`lv${st.level}`)}<div><div class="n">${st.count} ดวง · ${esc(st.level_name)}</div>
      <div class="muted">${next ? `อีก ${next[0] - st.count} ดวง ขึ้นระดับ “${next[1]}”` : "ระดับสูงสุดแล้ว เก่งมากครับ!"}${st.streak > 1 ? `<br>ชำระตรงเวลาติดต่อกัน ${st.streak} เดือน` : ""}</div></div></div>
    <div class="stars">${st.months.map((m, i) => `<div class="st">${starSvg(m === "STAR")}${TH_M[i]}<br><span style="font-size:10.5px">${ST_TH[m] ?? ""}</span></div>`).join("")}</div>
    <div class="saved">${Number(st.saved) > 0 ? `ปีนี้บ้านคุณประหยัดไปแล้ว <b>${baht(st.saved)}</b> บาท จากการชำระตรงเวลา` : "ชำระครบภายในวันครบกำหนด รับดาวเดือนละ 1 ดวง และได้ส่วนลดค่าส่วนกลางตามระเบียบ"}</div>
    <div class="ladder">${LEVELS.map(([min, name], i) => `<div class="${st.level >= i ? "on" : ""}">${mImg(`lv${i}`)}<br>${name}<br>${min} ดวง</div>`).join("")}</div>
    ${financeLocked() ? `<div class="alert info" style="margin-top:10px">เริ่มสะสมดาว ${esc(thDate(me.village.finance_start))} พร้อมวันเปิดเมนูการเงินครับ</div>` : ""}
    <p class="muted" style="margin-top:8px">ดาวนับตามปีปฏิทิน เริ่มนับใหม่ทุก 1 ม.ค. · จ่ายล่วงหน้า 6 เดือน/รายปีทันกำหนด ได้ดาวครบทุกเดือนในงวด</p>
  </div>`;
}
/** ได้ดาวดวงใหม่ (เทียบกับครั้งก่อนที่เปิดดูในเครื่องนี้) → ฉลองกับน้องบ้านจัง */
function celebrateStars() {
  const st = house()?.data?.stars;
  if (!st || !st.count) return;
  const key = `vo_star_${houseId}_${st.year}`;
  let prev = 0;
  try {
    prev = Number(localStorage.getItem(key) || 0);
    localStorage.setItem(key, String(st.count));
  } catch {
    return;
  }
  if (st.count <= prev) return;
  const colors = ["#f6c945", "#ff7d96", "#7cc9a3", "#a9c9ef", "#c9b8f0"];
  for (let i = 0; i < 36; i++) {
    const c = document.createElement("i");
    c.className = "confetti";
    c.style.left = `${Math.random() * 100}vw`;
    c.style.background = colors[i % colors.length];
    c.style.animationDelay = `${Math.random() * 0.8}s`;
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 3600);
  }
  const box = document.createElement("div");
  box.className = "celebrate";
  box.innerHTML = `<div class="box">${mImg(st.count >= 12 ? "crown" : "stars")}<h2>ได้ดาวเพิ่ม ${st.count - prev} ดวง!</h2><div>ปีนี้สะสมแล้ว <b>${st.count}</b> ดวง · ${esc(st.level_name)}</div>${Number(st.saved) > 0 ? `<div class="muted" style="margin-top:4px">ประหยัดไปแล้ว ${baht(st.saved)} บาท</div>` : ""}<button id="btnYay">เย้!</button></div>`;
  document.body.appendChild(box);
  box.querySelector("#btnYay").onclick = () => box.remove();
}

// ── แจ้งเตือน (กระดิ่งมุมขวาบน) ──
const SEEN_KEY = "vo_seen_notice";
function updateBell() {
  const bell = document.getElementById("bell");
  const cnt = document.getElementById("bellCount");
  if (!bell || !me) return;
  bell.classList.toggle("hidden", !me.houses.length);
  let seen = 0;
  try {
    seen = Number(localStorage.getItem(SEEN_KEY) || 0);
  } catch {
    /* ไม่มี storage */
  }
  const n = (me.notices ?? []).filter((x) => Number(x.id) > seen).length;
  cnt.textContent = n > 9 ? "9+" : String(n);
  cnt.classList.toggle("hidden", n === 0);
}
function markNoticesSeen() {
  const max = Math.max(0, ...(me.notices ?? []).map((x) => Number(x.id) || 0));
  try {
    localStorage.setItem(SEEN_KEY, String(max));
  } catch {
    /* ไม่มี storage */
  }
  updateBell();
}

// ───────────── router ─────────────
const PAY_TABS = { balance: [viewBalance, bindBalance], pay: [viewPay, bindPay], receipts: [viewReceipts, bindReceipts] };
function viewPayHub(tab) {
  const tabs = `<div class="tabs">${[
    ["balance", "ยอดค้างชำระ"],
    ["pay", "แจ้งชำระ"],
    ["receipts", "ใบเสร็จ"],
  ]
    .map(([k, t]) => `<a class="tab${k === tab ? " on" : ""}" href="#${k}">${t}</a>`)
    .join("")}</div>`;
  return `${pageHead("แจ้งชำระ", "ดูยอด โอนแล้วแนบสลิป และดูใบเสร็จ", null, "peach")}${tabs}${financeLocked() ? viewFinanceSoon() : testerNote() + (payNeedsProfile(tab) ? viewPayNeedProfile() : PAY_TABS[tab][0]())}`;
}
/** เจ้าของบ้าน (ผู้ติดต่อหลัก) ต้องกรอกโปรไฟล์ก่อนแจ้งชำระ — ดูยอด/ใบเสร็จได้ตามปกติ */
const payNeedsProfile = (tab) => tab === "pay" && !!house()?.is_primary && !ownerView();
function viewPayNeedProfile() {
  return `${msg()}<div class="card" id="needProfile"><h2>กรอกโปรไฟล์ก่อนแจ้งชำระ</h2>
    ${hero("profile", "ก่อนแจ้งชำระ กรอก<b>ข้อมูลเจ้าของบ้าน</b>ในโปรไฟล์ก่อนนะครับ ใช้ออกใบเสร็จให้ถูกต้อง ใช้เวลาไม่ถึง 1 นาที")}
    <button onclick="window.__openProfileForm=true;location.hash='#profile'">แก้ไขโปรไฟล์</button>
  </div>`;
}
// ───── แบบฟอร์ม (เมนูรวม): ขอส่วนลดค่าส่วนกลาง · แจ้งการก่อสร้าง/ตกแต่ง/ต่อเติม ─────
const CONSTR_FORM_URL = () => new URL("construction-form.pdf", location.href).href;
const myConstruction = () => (me.requests ?? []).filter((r) => r.kind === "CONSTRUCTION" && r.house_no === house()?.house_no);
function viewForms() {
  const d = discOf();
  const c = myConstruction()[0];
  return `${pageHead("แบบฟอร์ม", "ยื่นแบบฟอร์มถึงนิติฯ ผ่าน LINE ได้เลยครับ", "sign", "butter", "#contact")}${msg()}
  <a class="bigcard" href="#discount">${mImg("discount")}<div><b>ขอสิทธิ์ส่วนลดค่าส่วนกลาง</b><span>ปฏิบัติตามระเบียบ รับส่วนลดทุกเดือน${d?.state ? ` · ${esc(DSTATE[d.state]?.[0] ?? "")}` : ""}${discountClosed() ? ` · <b style="color:var(--danger)">ปิดรับคำขอแล้ว</b>` : me.village?.discount_apply_until ? ` · ยื่นได้ถึง ${esc(thDate(me.village.discount_apply_until))}` : ""}</span></div><span class="ar">›</span></a>
  <a class="bigcard" href="#construction">${mImg("request")}<div><b>แจ้งการก่อสร้าง / ตกแต่ง / ต่อเติม</b><span>กรณีใช้เวลาดำเนินการเกิน 5 วัน · พิมพ์เซ็นแล้วอัปโหลด${c ? ` · ล่าสุด: ${esc(STATUS[c.status]?.[0] ?? c.status)}` : ""}</span></div><span class="ar">›</span></a>`;
}
function viewConstruction() {
  const mine = myConstruction().slice(0, 10);
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  return `${pageHead("แจ้งการก่อสร้าง / ต่อเติม", "กรณีใช้เวลาดำเนินการเกินกว่า 5 วัน", null, "butter", "#forms")}${msg()}
  <div class="card">${houseSelect()}
    ${hero("sign", "พิมพ์แบบฟอร์ม <b>กรอกและเซ็นให้ครบ</b> ทั้งผู้ขอและผู้รับเหมา แล้ว<b>ถ่ายรูปหรือสแกน</b>ส่งมาได้เลยครับ")}
    <p><b>1.</b> ดาวน์โหลดแบบฟอร์มไปพิมพ์ หรือรับแบบฟอร์มได้ที่สำนักงานนิติฯ</p>
    <button class="ghost" id="btnConstrForm">ดาวน์โหลดแบบฟอร์ม (PDF)</button>
    <p class="muted">เปิดแล้วกด "บันทึก/แชร์" เพื่อส่งไปพิมพ์ หรือเก็บไว้ในเครื่อง</p>
    <p style="margin-top:12px"><b>2.</b> กรอกข้อมูลและเซ็นชื่อในแบบฟอร์มให้ครบ (ผู้ขอ และผู้รับเหมา)</p>
    <p style="margin-top:12px"><b>3.</b> ระบุช่วงเวลาก่อสร้าง</p>
    <div class="grid2">
      <div><label>วันเริ่ม</label><input type="date" id="cStart" min="${today}" /></div>
      <div><label>วันเสร็จ (โดยประมาณ)</label><input type="date" id="cEnd" min="${today}" /></div>
    </div>
    <label>หมายเหตุ (ไม่บังคับ)</label><textarea id="cNote" rows="2" maxlength="500" placeholder="เช่น ต่อเติมห้องครัว / ทาสีภายนอก"></textarea>
    <p style="margin-top:12px"><b>4.</b> ถ่ายรูปทุกหน้า หรือแนบไฟล์สแกน (PDF) ที่เซ็นแล้ว</p>
    <input type="file" id="cfiles" accept="image/*,application/pdf" multiple class="filepick-input" />
    <label for="cfiles" class="filepick-btn"><img src="${MASCOT("attach")}" alt="" />เลือกรูป / ไฟล์ PDF</label>
    <div id="cfileList" class="muted" style="margin-top:6px">ยังไม่ได้เลือกไฟล์ (เลือกได้หลายรูป สูงสุด 4 รูป หรือ PDF 1 ไฟล์)</div>
    <div class="check" style="margin-top:10px"><input type="checkbox" id="cok" /><label for="cok" style="margin:0">ข้าพเจ้ายืนยันว่าแบบฟอร์มที่แนบกรอกและลงนามครบถ้วน และจะปฏิบัติตามข้อตกลงและระเบียบของนิติบุคคล</label></div>
    <button id="btnConstr">ส่งแบบฟอร์มแจ้งก่อสร้าง</button>
  </div>
  <div class="card"><h2>รายการที่เคยแจ้ง</h2>
    ${mine.length ? mine.map((r) => `<div class="row"><div>${esc(r.detail)}<div class="muted">${thDateTime(r.created_at)}${r.note ? ` · ${esc(r.note)}` : ""}</div></div><div>${badge(r.status)}</div></div>`).join("") : emptyBox("ยังไม่เคยแจ้ง")}
  </div>`;
}
function bindConstruction() {
  bindHouseSelect();
  document.getElementById("btnConstrForm").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const res = await fetch(CONSTR_FORM_URL(), { cache: "no-cache" });
      if (!res.ok) throw new Error("โหลดแบบฟอร์มไม่สำเร็จ");
      await showFile(toB64(new Uint8Array(await res.arrayBuffer())), "application/pdf", "แบบฟอร์มแจ้งก่อสร้าง-ต่อเติม.pdf");
    } catch (err) {
      alert(err.message);
    }
    e.target.disabled = false;
  };
  const inp = document.getElementById("cfiles");
  inp.onchange = () => {
    const fs = [...(inp.files ?? [])];
    document.getElementById("cfileList").textContent = fs.length ? fs.map((x) => x.name).join(", ") : "ยังไม่ได้เลือกไฟล์";
  };
  document.getElementById("btnConstr").onclick = async (e) => {
    const start = document.getElementById("cStart").value;
    const end = document.getElementById("cEnd").value;
    const note = document.getElementById("cNote").value.trim();
    if (!start || !end) return alert("กรุณาระบุวันเริ่มและวันเสร็จ");
    if (end < start) return alert("วันเสร็จต้องไม่ก่อนวันเริ่ม");
    const fs = [...(inp.files ?? [])];
    if (!fs.length) return alert("กรุณาแนบรูปหรือไฟล์แบบฟอร์มที่เซ็นแล้ว");
    const pdfs = fs.filter((x) => x.type === "application/pdf" || /\.pdf$/i.test(x.name));
    const imgs = fs.filter((x) => x.type.startsWith("image/"));
    if (pdfs.length && fs.length > 1) return alert("แนบ PDF ได้ 1 ไฟล์ หรือแนบเป็นรูป (สูงสุด 4 รูป)");
    if (!pdfs.length && (imgs.length !== fs.length || imgs.length > 4)) return alert("แนบเป็นรูปได้สูงสุด 4 รูป (JPG/PNG)");
    if (pdfs.length && pdfs[0].size > 8 * 1024 * 1024) return alert("ไฟล์ PDF ใหญ่เกิน 8 MB");
    if (!document.getElementById("cok").checked) return alert("กรุณาติ๊กยืนยัน");
    const btn = e.target;
    btn.disabled = true;
    btn.textContent = "กำลังส่ง…";
    try {
      const bytes = pdfs.length ? new Uint8Array(await pdfs[0].arrayBuffer()) : await imagesToPdf(imgs);
      const detail = `แจ้งก่อสร้าง/ต่อเติม บ้าน ${house().house_no} · ${thDate(start)} – ${thDate(end)}${note ? ` · ${note}` : ""}`;
      await api("request", { house_id: houseId, kind: "CONSTRUCTION", detail, payload: { start, end, note }, file_base64: toB64(bytes) });
      setFlash("ok", "ส่งแบบฟอร์มแจ้งก่อสร้างแล้ว นิติฯ จะแจ้งผลทาง LINE");
      await load();
      render();
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
}

const VIEWS = {
  home: [viewHome, bindHome, "home"],
  contact: [viewContact, bindContact, "contact"],
  request: [viewRequest, bindRequest, "contact"],
  info: [viewInfo, () => {}, "contact"],
  forms: [viewForms, () => {}, "contact"],
  construction: [viewConstruction, bindConstruction, "contact"],
  phones: [viewPhones, () => {}, "home"],
  support: [viewSupport, bindSupport, "support"],
  profile: [viewProfile, bindProfile, "profile"],
  discount: [() => pageHead("ส่วนลดค่าส่วนกลาง", "ปฏิบัติตามระเบียบหมู่บ้าน รับส่วนลดทุกเดือน", null, "butter", "#forms") + viewDiscount(), bindDiscount, "home"],
  notices: [() => pageHead("แจ้งเตือน", "ข่าวจากนิติฯ ประวัติการแจ้งชำระ และคำขอ", null, "pink") + viewNotices(), markNoticesSeen, ""],
  directory: [viewDirectory, bindDirectory, ""],
};
function render() {
  clearInterval(carouselTimer);
  const nav = document.getElementById("nav");
  let v = (location.hash || "#home").slice(1);
  if (v === "stars") {
    window.__scrollStars = true;
    v = "profile";
  }
  if (STAFF_VIEWS[v] && me.staff) {
    nav.classList.toggle("hidden", !me.houses.length);
    if (v === "staff-approvals" && !document.getElementById("saBox")) apprData = null; // เปิดใหม่ → โหลดคิวล่าสุด
    if (v === "staff-inbox" && !document.getElementById("siBox")) inboxData = null;
    $app.innerHTML = STAFF_VIEWS[v][0]() + FOOT;
    STAFF_VIEWS[v][1]();
    nav.querySelectorAll("a").forEach((a) => a.classList.remove("on"));
  } else if (!me.houses.length || v === "link") {
    nav.classList.toggle("hidden", !me.houses.length);
    $app.innerHTML = viewLink(me.houses.length > 0) + FOOT;
    bindLink();
  } else {
    nav.classList.remove("hidden");
    let navKey;
    if (PAY_TABS[v]) {
      $app.innerHTML = viewPayHub(v) + FOOT;
      if (!financeLocked() && !payNeedsProfile(v)) PAY_TABS[v][1]();
      navKey = "pay";
    } else if (v.startsWith("news-")) {
      $app.innerHTML = viewNews(v.slice(5)) + FOOT;
      navKey = "home";
    } else {
      const [view, bind, key] = VIEWS[v] ?? VIEWS.home;
      $app.innerHTML = view() + FOOT;
      bind();
      navKey = key;
    }
    nav.querySelectorAll("a").forEach((a) => a.classList.toggle("on", a.dataset.v === navKey));
  }
  updateBell();
  flash = null;
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", () => me && render());

(async function main() {
  try {
    await liff.init({ liffId: CFG.LIFF_ID });
    // เปิดจากลิงก์ธรรมดาในแอป LINE (in-app browser ที่ไม่ใช่ LIFF) → ส่งต่อไปเปิดแบบ LIFF ใน LINE เพื่อไม่ต้อง login ซ้ำ
    if (!liff.isInClient() && /\bLine\//i.test(navigator.userAgent) && !sessionStorage.getItem("vo_liff_redirect")) {
      sessionStorage.setItem("vo_liff_redirect", "1");
      const v = new URLSearchParams(location.search).get("v") || (location.hash ? location.hash.slice(1) : "");
      const cd = new URLSearchParams(location.search).get("code");
      location.replace(`https://liff.line.me/${CFG.LIFF_ID}${v ? `?v=${encodeURIComponent(v)}${cd ? `&code=${encodeURIComponent(cd)}` : ""}` : ""}`);
      return;
    }
    if (!liff.isLoggedIn()) return liff.login({ redirectUri: location.href });
    idToken = liff.getIDToken();
    // Rich menu เปิดด้วย https://liff.line.me/<LIFF_ID>?v=home|pay|balance|receipts|notices|profile|plan|contact|contacts|discount|support|stars
    const v = new URLSearchParams(location.search).get("v");
    // ลิงก์จากการ์ดโค้ดผูกบัญชีในแชต (?v=link&code=XXXX-XXXX) → กรอกโค้ดให้อัตโนมัติ
    const pc = new URLSearchParams(location.search).get("code");
    if (pc && /^[A-Za-z0-9-]{4,12}$/.test(pc)) window.__prefillCode = pc.toUpperCase();
    // ปุ่ม "แผนชำระ" ใน Rich menu → หน้าแจ้งชำระ (เลือกแผนตอนจ่าย)
    if (v && !location.hash) location.hash = "#" + (v === "plan" || v === "pay" ? "balance" : v === "paynow" ? "pay" : v === "contacts" ? "phones" : v); // paynow = ปุ่ม "แจ้งชำระ" ใน Rich menu 8 ช่อง → แท็บแจ้งชำระโดยตรง // เมนูแจ้งชำระเริ่มที่แท็บ "ยอดค้างชำระ"
    await load();
    render();
  } catch (err) {
    $app.innerHTML = `${hero("error", `ขอโทษครับ เปิดข้อมูลไม่สำเร็จ<br><span class="muted">${esc(err.message || err)}</span>`)}<div class="card muted">กรุณาปิดแล้วเปิดใหม่จากเมนูใน LINE ของนิติฯ</div>`;
  }
})();

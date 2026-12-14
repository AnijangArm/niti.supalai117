import { parseSlipText, parseSlipQr, mergeSlip } from "./slip-parse.js";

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
  NEW: ["รอนิติฯ รับเรื่อง (sync ทุก 1 ชม.)", ""],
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
  `<div class="filepick"><input type="file" id="${id}" accept="${accept}" class="filepick-input" /><label for="${id}" class="filepick-btn">📎 ${esc(label)}</label><span class="filepick-name" data-for="${id}">ยังไม่ได้เลือกไฟล์</span></div>`;
document.addEventListener("change", (e) => {
  const t = e.target;
  if (!(t instanceof HTMLInputElement) || t.type !== "file") return;
  const sp = document.querySelector(`.filepick-name[data-for="${t.id}"]`);
  if (sp) {
    sp.textContent = t.files?.[0]?.name || "ยังไม่ได้เลือกไฟล์";
    sp.classList.toggle("has", !!t.files?.length);
  }
});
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
  document.getElementById("asof").textContent = me.as_of ? `ข้อมูล ณ ${thDateTime(me.as_of)} (อัปเดตทุก 1 ชม. เมื่อนิติฯ เปิดระบบ)` : "ยังไม่มีข้อมูลจากนิติฯ";
  if (!houseId || !me.houses.some((h) => h.house_id === houseId)) houseId = me.houses[0]?.house_id ?? null;
}

const house = () => me.houses.find((h) => h.house_id === houseId);
const msg = () => (flash ? `<div class="alert ${flash[0]}">${esc(flash[1])}</div>` : "");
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

// ───────────── views ─────────────
function viewLink(extra = false) {
  return `${msg()}
  <div class="card">
    <h2>${extra ? "ผูกบ้านเพิ่ม" : "ผูกบัญชี LINE กับบ้าน"}</h2>
    <p class="muted">กรอก "โค้ดผูกบัญชี" 8 ตัวที่ได้รับจากนิติฯ (โค้ดมีอายุ 7 วัน)</p>
    <label>โค้ดผูกบัญชี</label>
    <input id="code" autocomplete="one-time-code" placeholder="เช่น ABCD-EFGH" maxlength="12" style="text-transform:uppercase;letter-spacing:2px;font-size:20px" />
    <div class="check" style="margin-top:12px"><input type="checkbox" id="consent" /><label for="consent" style="margin:0">
      ยินยอมให้นิติบุคคลเก็บ LINE user ID และชื่อที่แสดงใน LINE เพื่อแจ้งยอด รับแจ้งชำระ และส่งใบเสร็จ
      ข้อมูลสลิปเก็บไม่เกิน 2 ปี (ยกเว้นกรณีมีข้อพิพาท) ยกเลิกการผูกได้ทุกเมื่อที่เมนูโปรไฟล์</label></div>
    <button id="btnLink">ผูกบัญชี</button>
    ${extra ? `<button class="ghost" onclick="location.hash='#profile'">กลับ</button>` : ""}
  </div>`;
}
function bindLink() {
  document.getElementById("btnLink").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const r = await api("link", { code: document.getElementById("code").value, consent: document.getElementById("consent").checked });
      setFlash("ok", r.already ? `บัญชีนี้ผูกกับบ้าน ${r.house_no} อยู่แล้ว` : `ผูกกับบ้าน ${r.house_no} แล้ว (นิติฯ จะยืนยันในรอบ sync ถัดไป)`);
      await load();
      location.hash = "#balance";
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
  return `${msg()}
  <div class="card">${houseSelect()}
    ${h.provisional ? `<div class="alert info" style="margin-top:8px">รอนิติฯ ยืนยันการผูกบัญชีในรอบ sync ถัดไป</div>` : ""}
    <div class="muted" style="margin-top:8px">ยอดค้างชำระรวม</div>
    <div class="big" style="color:${Number(d?.outstanding) > 0 ? "var(--danger)" : "var(--teal)"}">${d ? baht(d.outstanding) : "-"} บาท</div>
    ${Number(d?.credit) > 0 ? `<div class="muted">เครดิตคงเหลือ ${baht(d.credit)} บาท (หักจากยอดที่ต้องชำระให้อัตโนมัติ)</div>` : ""}
    <button onclick="location.hash='#pay'">แจ้งชำระเงิน</button>
  </div>
  <div class="card"><h2>รายการค้างชำระ</h2>
    ${open.length ? open.map((o) => `<div class="row"><div>${esc(o.billing_no)}<div class="muted">${o.period_start ? `${thDate(o.period_start)} – ${thDate(o.period_end)}` : o.kind === "OPENING" ? "ยอดยกมา" : esc(o.kind)} · ครบกำหนด ${thDate(o.due_date)}</div>${Number(o.credit_used) > 0 ? `<div class="muted">หักเครดิตแล้ว ${baht(o.credit_used)} บาท</div>` : ""}</div><div><b>${baht(o.outstanding)}</b></div></div>`).join("") : `<div class="muted">ไม่มียอดค้าง</div>`}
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
function viewPay() {
  const methods = me.methods ?? [];
  const m6 = openBlocks("M6").length > 0, m12 = openBlocks("M12").length > 0;
  return `${msg()}
  <div class="card">${houseSelect()}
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
      ${m6 || m12 ? "" : `<div class="muted">ราย 6 เดือน / รายปี เลือกได้ช่วง ${esc(me.village?.plan_window_text || "25 ธ.ค.–15 ม.ค. และ 25 มิ.ย.–15 ก.ค.")}</div>`}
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
  if (!list.length) {
    box.innerHTML = `<div class="muted">ไม่มีรายการที่ต้องชำระ</div>`;
  } else {
    box.innerHTML = list.map((it, i) => `<label class="pick" for="pi${i}"><input type="checkbox" class="pitem round" id="pi${i}" data-i="${i}" ${i === 0 ? "checked" : i > 1 ? "disabled" : ""} />
      <span class="ptext">${esc(it.label)}${it.isBlock ? `<span class="muted"> · ลด ${Number(it.discount_pct)}%</span>` : ""}${it.compliance ? ` <span class="tag">ส่วนลดระเบียบ</span>` : ""}${Number(it.credit_used) > 0 ? `<br><span class="muted">หักเครดิตแล้ว ${baht(it.credit_used)} บาท</span>` : ""}</span><b>${baht(it.amount)}</b></label>`).join("") +
      (list.length > 1 ? `<button class="ghost" id="btnAll" style="margin-top:6px">เลือกทั้งหมด</button>` : "");
    const boxes = [...box.querySelectorAll(".pitem")];
    boxes.forEach((c, i) => (c.onchange = () => {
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

async function readSlip(file) {
  const st = document.getElementById("ocrState");
  st.textContent = "กำลังอ่านสลิป…";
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
    let ocr = null;
    if (window.Tesseract) {
      const r = await window.Tesseract.recognize(canvas, "tha+eng", {
        logger: (m) => m.status === "recognizing text" && (st.textContent = `กำลังอ่านสลิป ${Math.round(m.progress * 100)}%`),
      });
      ocr = parseSlipText(r.data.text);
    }
    const v = mergeSlip(ocr, qr);
    slip.ocr = { ...v, qr: !!qr };
    slip.engine = `${ocr ? "tesseract.js" : ""}${qr ? "+qr" : ""}`;
    const amt = document.getElementById("amount");
    if (v.amount && !amt.readOnly) amt.value = v.amount;
    else if (v.amount && amt.value && Math.abs(Number(v.amount) - Number(amt.value)) > 0.004)
      setTimeout(() => (document.getElementById("ocrState").textContent = `ยอดในสลิป ${baht(v.amount)} บาท ไม่ตรงกับยอดที่ต้องชำระ ${baht(amt.value)} บาท — กรุณาตรวจสอบ`), 0);
    if (v.paid_date) document.getElementById("pdate").value = v.paid_date;
    if (v.paid_time) document.getElementById("ptime").value = v.paid_time;
    if (v.bank_name) document.getElementById("pbank").value = v.bank_name;
    if (v.reference_no) document.getElementById("pref").value = v.reference_no;
    st.textContent = v.amount || v.reference_no ? "อ่านสลิปแล้ว — กรุณาตรวจค่าด้านล่าง" : "อ่านสลิปไม่ได้ กรุณากรอกเอง";
  } catch (err) {
    st.textContent = "อ่านสลิปไม่ได้ กรุณากรอกเอง";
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
  if (cat === "COMMON" && !items.length) return alert("กรุณาเลือกรายการที่จะชำระ");
  if (cat === "COMMON" && netOf(items).total === 0) return alert("เครดิตคงเหลือครอบคลุมยอดที่เลือกแล้ว ไม่ต้องชำระเพิ่ม — ระบบจะหักให้อัตโนมัติเมื่อออกบิล");
  const periods = items.map((x) => x.label).join(", ");
  const body = { house_id: houseId, pay_category: cat, pay_detail: cat === "OTHER" ? detail : "", method_code: m.code, amount: document.getElementById("amount").value, period_note: periods };
  if (cat === "COMMON") Object.assign(body, { pay_plan: payPlan(), pay_items: items.map((x) => x.key) });
  if (!m.is_cash) {
    if (!slip) return alert("กรุณาแนบรูปสลิป");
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
  // ย้อนหลังสูงสุด 6 เดือน (ใบเก่ากว่านั้นขอได้ที่นิติฯ)
  const since = new Date();
  since.setMonth(since.getMonth() - 6);
  const rs = (me.receipts ?? []).filter((r) => Number(r.house_id) === houseId && new Date(r.issued_at) >= since).sort((a, b) => (a.issued_at < b.issued_at ? 1 : -1));
  return `${msg()}<div class="card">${houseSelect()}<h2 style="margin-top:10px">ใบเสร็จรับเงิน</h2>
    <div class="muted">ย้อนหลัง 6 เดือน (ตั้งแต่ ${thDate(since.toISOString())}) · ใบที่เก่ากว่านี้ติดต่อขอได้ที่นิติฯ</div>
    ${rs.length ? rs.map((r) => `<div class="row"><div>${esc(r.receipt_no)}<div class="muted">${thDate(r.issued_at)} · ${baht(r.amount)} บาท ${r.status === "VOIDED" ? "· ยกเลิกแล้ว" : ""}</div></div><div><button class="ghost dl" data-no="${esc(r.receipt_no)}" style="margin:0;padding:8px 12px;width:auto">PDF</button></div></div>`).join("") : `<div class="muted">ยังไม่มีใบเสร็จ (ออกให้หลังนิติฯ อนุมัติ)</div>`}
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
          const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
          const a = document.createElement("a");
          a.href = url;
          a.download = r.name;
          a.click();
        } catch (err) {
          alert(err.message);
        }
        b.disabled = false;
      }),
  );
}

function viewNotices() {
  return `${msg()}
  <div class="card"><h2>แจ้งเตือน</h2>
    ${(me.notices ?? []).length ? me.notices.map((n) => `<div class="row"><div>${esc(n.body)}<div class="muted">${thDateTime(n.created_at)}</div></div></div>`).join("") : `<div class="muted">ยังไม่มี</div>`}
  </div>
  <div class="card"><h2>ประวัติการแจ้งชำระ</h2>
    ${(me.submissions ?? []).length ? me.submissions.map((s) => `<div class="row"><div>บ้าน ${esc(s.house_no)} · ${s.pay_category === "OTHER" ? `อื่นๆ: ${esc(s.pay_detail)}` : "ค่าส่วนกลาง"} · ${baht(s.amount)} บาท<div class="muted">${thDateTime(s.created_at)} ${s.method_code === "CASH" ? "· เงินสด" : ""}${s.note ? ` · ${esc(s.note)}` : ""}</div></div><div>${badge(s.status)}</div></div>`).join("") : `<div class="muted">ยังไม่มี</div>`}
  </div>
  <div class="card"><h2>คำขอ</h2>
    ${(me.requests ?? []).length ? me.requests.map((r) => `<div class="row"><div>${esc(KIND_TH[r.kind] ?? r.kind)}: ${esc(r.detail)}<div class="muted">${thDateTime(r.created_at)}${r.note ? ` · ${esc(r.note)}` : ""}</div></div><div>${badge(r.status)}</div></div>`).join("") : `<div class="muted">ยังไม่มี</div>`}
  </div>`;
}

const KIND_TH = { CONTACT: "แก้เบอร์โทร/อีเมล", OWNER: "เปลี่ยนเจ้าของบ้าน", AREA: "แก้ไขพื้นที่", PLAN: "เปลี่ยนแผนชำระ", DISCOUNT: "ขอส่วนลดตามระเบียบ", UNLINK: "ยกเลิกการผูก", OTHER: "อื่น ๆ / ติดต่อนิติฯ" };
function viewProfile() {
  const h = house();
  return `${msg()}
  <div class="card"><h2>บ้านที่ผูกกับ LINE นี้</h2>
    ${me.houses.map((x) => `<div class="row"><div>บ้าน ${esc(x.house_no)}${x.is_primary ? ` <span class="badge b-ok">ผู้ติดต่อหลัก</span>` : ""}${x.provisional ? ` <span class="badge b-warn">รอยืนยัน</span>` : ""}</div></div>`).join("")}
    <button class="ghost" onclick="location.hash='#link'">ผูกบ้านเพิ่ม</button>
  </div>
  <div class="card"><h2>ส่วนลดค่าส่วนกลาง (ปฏิบัติตามระเบียบ)</h2>
    <div class="row" style="border:0"><div class="muted">สถานะ</div><div>${dBadge(discOf().state)}</div></div>
    <button class="ghost" onclick="location.hash='#discount'">${discOf().state === "NONE" ? "ยื่นคำขอส่วนลด" : "ดูสถานะ / เอกสาร"}</button>
  </div>
  <div class="card">${houseSelect()}
    <h2 style="margin-top:10px">ส่งคำขอถึงนิติฯ</h2>
    <label>เรื่อง</label>
    <select id="kind">${["CONTACT", "OWNER", "AREA", "OTHER"].map((k) => `<option value="${k}">${KIND_TH[k]}</option>`).join("")}</select>
    <p class="muted" id="kindHint"></p>
    <label>รายละเอียด</label><textarea id="detail" rows="3"></textarea>
    <label>รูปภาพประกอบ (ไม่บังคับ)</label>
    ${filePick("reqImg", "image/*", "เลือกรูปภาพ")}
    <img id="reqPrev" class="preview hidden" alt="รูปแนบ" />
    <button id="btnReq">ส่งคำขอ</button>
  </div>
  <div class="card" id="contact"><h2>ติดต่อนิติฯ</h2><div class="muted">${esc(me.village?.name)}<br>${esc(me.village?.address)}</div>
    ${me.village?.phone ? `<a href="tel:${esc(String(me.village.phone).replace(/[^0-9+]/g, ""))}"><button class="ghost">โทร ${esc(me.village.phone)}</button></a>` : ""}
    ${me.village?.contact_url ? `<button id="btnContact">${esc(me.village.contact_label || "ติดต่อนิติฯ")}</button>` : ""}
  </div>
  ${contactsCard()}
  <div class="card"><h2>ยกเลิกการผูกบ้าน ${esc(h?.house_no)}</h2>
    <p class="muted">LINE นี้จะไม่เห็นข้อมูลและไม่ได้รับแจ้งเตือนของบ้านนี้อีก</p>
    <button class="danger" id="btnUnlink">ยกเลิกการผูก</button>
  </div>`;
}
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
      ${c.phone || c.phone2 ? `<a class="callbtn" href="tel:${esc(tel(c.phone || c.phone2))}">โทร</a>` : ""}</div>`).join("")}`).join("")}
  </div>`;
}
const HINT = {
  CONTACT: "ระบุเบอร์โทรหรืออีเมลใหม่ นิติฯ จะแก้ไขให้",
  OWNER: "แนบเอกสารกับนิติฯ โดยตรง — เมื่อเปลี่ยนเจ้าของ การผูก LINE เดิมจะถูกยกเลิก",
  AREA: "ระบุพื้นที่ตามโฉนด นิติฯ จะตรวจสอบและขออนุมัติ",
  OTHER: "",
};
function bindProfile() {
  bindHouseSelect();
  const k = document.getElementById("kind");
  if (window.__preKind === "DISCOUNT") {
    window.__preKind = null;
    location.hash = "#discount";
    return;
  }
  if (window.__preKind) {
    k.value = window.__preKind;
    window.__preKind = null;
  }
  const hint = () => (document.getElementById("kindHint").textContent = HINT[k.value] ?? "");
  k.onchange = hint;
  hint();
  let reqImage = null;
  document.getElementById("reqImg").onchange = async (ev) => {
    const f = ev.target.files[0];
    const prev = document.getElementById("reqPrev");
    if (!f) {
      reqImage = null;
      prev.classList.add("hidden");
      return;
    }
    const { dataUrl } = await resizeImage(f);
    reqImage = dataUrl.split(",")[1];
    prev.src = dataUrl;
    prev.classList.remove("hidden");
  };
  const bc = document.getElementById("btnContact");
  if (bc) bc.onclick = () => {
    const url = me.village.contact_url;
    if (url.startsWith("https://")) liff.openWindow({ url, external: false });
    else location.href = url;
  };
  if (window.__scrollContact) {
    const target = window.__scrollContact === "contacts" ? "contacts" : "contact";
    window.__scrollContact = false;
    setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth" }), 50);
  }
  document.getElementById("btnReq").onclick = async (e) => {
    e.target.disabled = true;
    try {
      await api("request", { house_id: houseId, kind: k.value, detail: document.getElementById("detail").value, image_base64: reqImage || undefined });
      setFlash("ok", "ส่งคำขอแล้ว นิติฯ จะแจ้งผลทาง LINE");
      await load();
      location.hash = "#notices";
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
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
const discOf = () => {
  const d = house()?.data?.discount ?? null;
  // คำขอที่เพิ่งยื่นแต่นิติฯ ยังไม่ซิงก์ → ถือว่ารอพิจารณา
  if (pendingDiscount() && (!d || !["APPROVED", "APPROVED_FUTURE", "PENDING", "RETURNED"].includes(d.state)))
    return { ...(d ?? { docs: [], history: [] }), state: "PENDING", note: "นิติฯ จะรับเรื่องในรอบซิงก์ถัดไป" };
  return d ?? { state: house()?.data?.compliance ? "APPROVED" : "NONE", docs: [], history: [], from: house()?.data?.compliance?.from, to: house()?.data?.compliance?.to };
};
const dBadge = (st) => `<span class="badge ${DSTATE[st]?.[1] ?? ""}">${esc(DSTATE[st]?.[0] ?? st)}</span>`;
function viewDiscount() {
  const d = discOf();
  const canApply = ["NONE", "REJECTED", "REVOKED", "EXPIRED"].includes(d.state);
  const period = d.from ? `ตั้งแต่ ${thDate(d.from)}${d.to ? ` ถึง ${thDate(d.to)}` : " (ไม่มีกำหนดสิ้นสุด)"}` : "";
  const status = `${msg()}<div class="card">${houseSelect()}<h2 style="margin-top:10px">ส่วนลดค่าส่วนกลาง (ปฏิบัติตามระเบียบ)</h2>
    <div class="row" style="border:0"><div>สถานะ</div><div>${dBadge(d.state)}</div></div>
    ${period ? `<div class="muted">${["PENDING", "RETURNED"].includes(d.state) ? "ช่วงที่ขอ" : "ช่วงที่มีผล"}: ${esc(period)}</div>` : ""}
    ${d.note ? `<div class="alert ${["REJECTED", "REVOKED"].includes(d.state) ? "err" : "info"}" style="margin-top:8px">${["REJECTED", "REVOKED"].includes(d.state) ? "เหตุผล: " : ""}${esc(d.note)}</div>` : ""}
    ${["APPROVED", "APPROVED_FUTURE"].includes(d.state) ? `<div class="muted" style="margin-top:6px">ระบบหักส่วนลดให้อัตโนมัติในหน้าแจ้งชำระ</div>` : ""}
  </div>
  <div class="card"><h2>เอกสารของฉัน</h2>
    ${(d.docs ?? []).length ? d.docs.map((x) => `<div class="row"><div>${esc(x.label)}<div class="muted">${esc(x.name)} · ${thDateTime(x.at)}</div></div><button class="ghost doc" data-id="${x.id}" style="width:auto;margin:0;padding:6px 14px">เปิดดู</button></div>`).join("") : `<div class="muted">ยังไม่มีเอกสาร${d.state === "PENDING" ? " (เอกสารจะแสดงหลังนิติฯ ซิงก์ข้อมูล)" : ""}</div>`}
  </div>
  ${(d.history ?? []).length ? `<div class="card"><h2>ประวัติ</h2>${d.history.map((h) => `<div class="row"><div>${esc(h.text)}${h.note ? `<div class="muted">${esc(h.note)}</div>` : ""}</div><div class="muted" style="white-space:nowrap">${h.at ? thDate(h.at) : ""}</div></div>`).join("")}</div>` : ""}`;
  if (!canApply) return status;
  return `${status}<div class="card">
    <h2>${d.state === "NONE" ? "ยื่นคำขอส่วนลด" : "ยื่นคำขอใหม่"}</h2>
    <p class="muted">ยื่นแบบคำขอ แล้วรอนิติฯ อนุมัติ — เมื่ออนุมัติแล้ว ส่วนลดจะแสดงและหักให้อัตโนมัติตอนแจ้งชำระ</p>
    <button class="ghost" id="btnForm">อ่าน / ดาวน์โหลดแบบคำขอ (PDF)</button>
    <label>ชื่อ–นามสกุลผู้ยื่น <span class="req">*</span></label><input id="dname" value="${esc(me.user?.name ?? "")}" maxlength="80" />
    <label>เบอร์โทรศัพท์ <span class="req">*</span></label><input id="dphone" inputmode="tel" maxlength="20" />
    <label>วิธียื่นแบบคำขอ</label>
    <div class="radios">
      <label class="radio"><input type="radio" name="dmode" value="SIGNED" checked /> เซ็นบนหน้าจอ</label>
      <label class="radio"><input type="radio" name="dmode" value="UPLOAD" /> พิมพ์เซ็นแล้วอัปโหลด</label>
    </div>
    <div id="mSigned">
      <label>ลายเซ็น (เซ็นในกรอบด้วยนิ้ว)</label>
      <canvas id="sig" class="sigpad"></canvas>
      <button class="ghost" id="btnSigClear" style="margin-top:6px">ล้างลายเซ็น</button>
    </div>
    <div id="mUpload" class="hidden">
      <p class="muted">ดาวน์โหลดแบบคำขอ พิมพ์ กรอก เซ็น แล้วถ่ายรูปหรือสแกนเป็น PDF อัปโหลดกลับมา</p>
      <label>ไฟล์แบบคำขอที่เซ็นแล้ว (รูป หรือ PDF ไม่เกิน 8 MB) <span class="req">*</span></label>
      ${filePick("dfile", "image/*,application/pdf", "เลือกไฟล์แบบคำขอ")}
      <img id="dprev" class="preview hidden" alt="แบบคำขอ" />
    </div>
    <div class="check" style="margin-top:12px"><input type="checkbox" id="dok" /><label for="dok" style="margin:0">ข้าพเจ้าอ่านแบบคำขอแล้ว รับรองว่าข้อมูลเป็นความจริง และยินยอมให้นิติฯ เก็บเอกสารนี้เพื่อพิจารณาส่วนลด</label></div>
    <button id="btnDisc">ยื่นคำขอส่วนลด</button>
  </div>`;
}
async function openDoc(id, btn) {
  btn.disabled = true;
  try {
    const r = await api("doc", { doc_id: id });
    const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: r.mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = r.name;
    a.target = "_blank";
    a.click();
  } catch (err) {
    alert(err.message);
  }
  btn.disabled = false;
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
async function signedPdf(sig, name, houseNo) {
  if (!window.PDFLib)
    await new Promise((ok, bad) => {
      const sc = document.createElement("script");
      sc.src = "pdf-lib.min.js";
      sc.onload = ok;
      sc.onerror = () => bad(new Error("โหลดตัวสร้าง PDF ไม่สำเร็จ กรุณาลองใหม่"));
      document.head.appendChild(sc);
    });
  const res = await fetch(FORM_URL(), { cache: "no-cache" });
  if (!res.ok) throw new Error("โหลดแบบคำขอไม่สำเร็จ");
  const doc = await window.PDFLib.PDFDocument.load(await res.arrayBuffer());
  const pages = doc.getPages();
  const pos = me.village?.discount_sig ?? { page: 0, x: 330, y: 90, w: 180 };
  const idx = pos.page > 0 ? Math.min(pos.page, pages.length) - 1 : Math.max(0, pages.length - 1 + pos.page);
  const png = await doc.embedPng(stampImage(sig, name, houseNo));
  const hgt = (pos.w * png.height) / png.width;
  pages[idx].drawImage(png, { x: pos.x, y: pos.y, width: pos.w, height: hgt });
  doc.setSubject(`คำขอส่วนลดทำตามระเบียบ บ้าน ${houseNo}`);
  doc.setKeywords([`house:${houseNo}`, `signed:${new Date().toISOString()}`, "LINE e-sign"]);
  doc.setModificationDate(new Date());
  const bytes = await doc.save();
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function bindDiscount() {
  bindHouseSelect();
  document.querySelectorAll("button.doc").forEach((b) => (b.onclick = () => openDoc(b.dataset.id, b)));
  const bf = document.getElementById("btnForm");
  if (!bf) return;
  bf.onclick = () => liff.openWindow({ url: FORM_URL(), external: true });
  sigDirty = false;
  discFile = null;
  const clear = setupSigPad(document.getElementById("sig"));
  document.getElementById("btnSigClear").onclick = clear;
  const mode = () => document.querySelector("input[name=dmode]:checked").value;
  document.querySelectorAll("input[name=dmode]").forEach((r) => (r.onchange = () => {
    document.getElementById("mSigned").classList.toggle("hidden", mode() !== "SIGNED");
    document.getElementById("mUpload").classList.toggle("hidden", mode() !== "UPLOAD");
  }));
  document.getElementById("dfile").onchange = async (ev) => {
    const f = ev.target.files[0];
    const prev = document.getElementById("dprev");
    discFile = null;
    prev.classList.add("hidden");
    if (!f) return;
    if (f.type === "application/pdf") {
      if (f.size > 8 * 1024 * 1024) return alert("ไฟล์ใหญ่เกิน 8 MB");
      const buf = new Uint8Array(await f.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      discFile = { base64: btoa(bin), mime: "application/pdf" };
    } else {
      const { dataUrl } = await resizeImage(f);
      discFile = { base64: dataUrl.split(",")[1], mime: "image/jpeg" };
      prev.src = dataUrl;
      prev.classList.remove("hidden");
    }
  };
  document.getElementById("btnDisc").onclick = async (e) => {
    const name = document.getElementById("dname").value.trim();
    const phone = document.getElementById("dphone").value.trim();
    if (name.length < 3) return alert("กรอกชื่อ–นามสกุล");
    if (!/^[0-9+\-\s()]{9,20}$/.test(phone)) return alert("กรอกเบอร์โทรศัพท์");
    if (!document.getElementById("dok").checked) return alert("กรุณายืนยันข้อความรับรอง");
    const m = mode();
    if (m === "SIGNED" && !sigDirty) return alert("กรุณาเซ็นชื่อในกรอบ");
    if (m === "UPLOAD" && !discFile) return alert("แนบไฟล์แบบคำขอที่เซ็นแล้ว");
    e.target.disabled = true;
    e.target.textContent = "กำลังส่ง…";
    try {
      const file_base64 = m === "SIGNED" ? await signedPdf(document.getElementById("sig"), name, house().house_no) : discFile.base64;
      await api("request", { house_id: houseId, kind: "DISCOUNT", detail: `ชื่อ ${name} · โทร ${phone}`, sign_mode: m, file_base64 });
      setFlash("ok", "ยื่นคำขอส่วนลดแล้ว นิติฯ จะแจ้งผลทาง LINE");
      await load();
      location.hash = "#notices";
    } catch (err) {
      setFlash("err", err.message);
      render();
    }
  };
}

// ───────────── router ─────────────
const VIEWS = {
  balance: [viewBalance, bindHouseSelect],
  pay: [viewPay, bindPay],
  receipts: [viewReceipts, bindReceipts],
  notices: [viewNotices, () => {}],
  profile: [viewProfile, bindProfile],
  discount: [viewDiscount, bindDiscount],
};
function render() {
  const nav = document.getElementById("nav");
  const v = (location.hash || "#balance").slice(1);
  if (!me.houses.length || v === "link") {
    nav.classList.toggle("hidden", !me.houses.length);
    $app.innerHTML = viewLink(me.houses.length > 0);
    bindLink();
  } else {
    nav.classList.remove("hidden");
    const [view, bind] = VIEWS[v] ?? VIEWS.balance;
    $app.innerHTML = view();
    bind();
    nav.querySelectorAll("a").forEach((a) => a.classList.toggle("on", a.dataset.v === v));
  }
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
      location.replace(`https://liff.line.me/${CFG.LIFF_ID}${v ? `?v=${encodeURIComponent(v)}` : ""}`);
      return;
    }
    if (!liff.isLoggedIn()) return liff.login({ redirectUri: location.href });
    idToken = liff.getIDToken();
    // Rich menu เปิดด้วย https://liff.line.me/<LIFF_ID>?v=pay|balance|receipts|notices|profile|plan|contact|contacts|discount
    const v = new URLSearchParams(location.search).get("v");
    // ปุ่ม "แผนชำระ" ใน Rich menu → หน้าแจ้งชำระ (เลือกแผนตอนจ่าย)
    if (v && !location.hash) location.hash = "#" + (v === "plan" ? "pay" : v === "contact" || v === "contacts" ? "profile" : v);
    if (v === "contact") window.__scrollContact = true;
    if (v === "contacts") window.__scrollContact = "contacts";
    await load();
    render();
  } catch (err) {
    $app.innerHTML = `<div class="alert err">${esc(err.message || err)}</div><div class="card muted">กรุณาเปิดจากเมนูใน LINE ของนิติฯ</div>`;
  }
})();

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
    ${Number(d?.credit) > 0 ? `<div class="muted">เครดิตคงเหลือ ${baht(d.credit)} บาท (หักงวดถัดไปอัตโนมัติ)</div>` : ""}
    <div class="muted">แผนชำระ: ${esc(PLAN_TH[d?.plan_code] ?? "-")}</div>
    <button onclick="location.hash='#pay'">แจ้งชำระเงิน</button>
  </div>
  <div class="card"><h2>รายการค้างชำระ</h2>
    ${open.length ? open.map((o) => `<div class="row"><div>${esc(o.billing_no)}<div class="muted">${o.period_start ? `${thDate(o.period_start)} – ${thDate(o.period_end)}` : o.kind === "OPENING" ? "ยอดยกมา" : esc(o.kind)} · ครบกำหนด ${thDate(o.due_date)}</div></div><div><b>${baht(o.outstanding)}</b></div></div>`).join("") : `<div class="muted">ไม่มียอดค้าง</div>`}
  </div>
  <div class="card"><h2>สถานะรายเดือน ปี ${new Date().getFullYear() + 543}</h2>
    <div class="months">${[...(d?.months ?? [])].sort((a, b) => a.month.localeCompare(b.month)).map((m) => `<div class="m ${m.status}">${TH_M[Number(m.month.slice(5, 7)) - 1]}<br>${MONTH_TH[m.status] ?? ""}</div>`).join("") || `<div class="muted" style="grid-column:1/-1">ยังไม่มียอดเรียกเก็บปีนี้</div>`}</div>
  </div>`;
}

let slip = null; // { base64, dataUrl, ocr, engine }
function viewPay() {
  const h = house();
  const open = h.data?.open ?? [];
  const methods = me.methods ?? [];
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
    <label>ช่องทาง</label>
    <select id="method">${methods.map((m) => `<option value="${esc(m.code)}">${esc(m.name_th)}</option>`).join("")}</select>
    ${!methods.some((m) => !m.is_cash) && !(me.banks ?? []).length ? `<div class="muted" style="margin-top:6px">ขณะนี้แจ้งชำระผ่าน LINE ได้เฉพาะเงินสด — ช่องทางโอนเงินจะเปิดเมื่อนิติฯ ตั้งค่าบัญชีรับโอนเรียบร้อย</div>` : ""}
    <div id="periodBox"><label>งวดที่ชำระ</label>
    ${open.length ? open.map((o, i) => `<div class="check"><input type="checkbox" class="per" data-amt="${o.outstanding}" data-label="${esc(o.billing_no)}" ${i === 0 ? "checked" : ""} id="per${i}" /><label for="per${i}" style="margin:0">${esc(o.billing_no)} — ${baht(o.outstanding)} บาท</label></div>`).join("") : `<div class="muted">ไม่มียอดค้าง (ชำระล่วงหน้าได้ — ยอดเกินเก็บเป็นเครดิต)</div>`}
    </div>
    <div id="transfer">
      <div id="banks" class="muted" style="margin-top:10px">${(me.banks ?? []).map((b) => `โอนเข้า: <b>${esc(b.bank_name)}</b> ${esc(b.account_no)} (${esc(b.account_name)})`).join("<br>")}</div>
      ${(me.banks ?? []).length > 1 ? `<label>บัญชีที่โอนเข้า</label><select id="bankacc">${me.banks.map((b) => `<option value="${b.id}">${esc(b.bank_name)} ${esc(b.account_no)}</option>`).join("")}</select>` : ""}
      <label>รูปสลิป</label>
      <input type="file" id="slip" accept="image/*" />
      <div id="ocrState" class="muted"></div>
      <img id="prev" class="preview hidden" alt="สลิป" />
    </div>
    <label>ยอดเงิน (บาท)</label><input id="amount" inputmode="decimal" />
    <div id="tfields">
      <label>วันที่โอน</label><input id="pdate" type="date" />
      <label>เวลาโอน</label><input id="ptime" type="time" />
      <label>ธนาคารผู้โอน</label><input id="pbank" />
      <label>เลขอ้างอิง</label><input id="pref" />
      <p class="muted">ระบบอ่านค่าจากสลิปให้อัตโนมัติ กรุณาตรวจให้ถูกต้องก่อนส่ง (ค่าที่อ่านได้ไม่ใช่การยืนยันว่าเงินเข้าแล้ว)</p>
    </div>
    <button id="btnPay">ยืนยันแจ้งชำระ</button>
  </div>`;
}
const payCat = () => document.querySelector('input[name="paycat"]:checked')?.value || "COMMON";
function sumPeriods() {
  if (payCat() !== "COMMON") return;
  const ch = [...document.querySelectorAll(".per:checked")];
  const total = ch.reduce((a, c) => a + Number(c.dataset.amt), 0);
  if (ch.length) document.getElementById("amount").value = total.toFixed(2);
}
function bindPay() {
  bindHouseSelect();
  const method = document.getElementById("method");
  const syncMethod = () => {
    const m = me.methods.find((x) => x.code === method.value);
    document.getElementById("transfer").classList.toggle("hidden", !!m?.is_cash);
    document.getElementById("tfields").classList.toggle("hidden", !!m?.is_cash);
  };
  method.onchange = syncMethod;
  syncMethod();
  document.querySelectorAll(".per").forEach((c) => (c.onchange = sumPeriods));
  const syncCat = () => {
    const other = payCat() === "OTHER";
    document.getElementById("otherBox").classList.toggle("hidden", !other);
    document.getElementById("periodBox").classList.toggle("hidden", other);
    if (other) {
      document.getElementById("amount").value = "";
      document.getElementById("paydetail").focus();
    } else sumPeriods();
  };
  document.querySelectorAll('input[name="paycat"]').forEach((r) => (r.onchange = syncCat));
  sumPeriods();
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
    if (v.amount) document.getElementById("amount").value = v.amount;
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
  const periods = cat === "COMMON" ? [...document.querySelectorAll(".per:checked")].map((c) => c.dataset.label).join(", ") : "";
  const body = { house_id: houseId, pay_category: cat, pay_detail: cat === "OTHER" ? detail : "", method_code: m.code, amount: document.getElementById("amount").value, period_note: periods };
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
  if (!confirm(`ยืนยันแจ้งชำระ${cat === "OTHER" ? ` ค่า${detail.replace(/^ค่า/, "")}` : "ค่าส่วนกลาง"} ${baht(body.amount)} บาท ?`)) return;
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
  const rs = (me.receipts ?? []).filter((r) => Number(r.house_id) === houseId);
  return `${msg()}<div class="card">${houseSelect()}<h2 style="margin-top:10px">ใบเสร็จรับเงิน</h2>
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
  <div class="card">${houseSelect()}
    <h2 style="margin-top:10px">ส่งคำขอถึงนิติฯ</h2>
    <label>เรื่อง</label>
    <select id="kind">${["CONTACT", "PLAN", "DISCOUNT", "OWNER", "AREA", "OTHER"].map((k) => `<option value="${k}">${KIND_TH[k]}</option>`).join("")}</select>
    <p class="muted" id="kindHint"></p>
    <label>รายละเอียด</label><textarea id="detail" rows="3"></textarea>
    <label>รูปภาพประกอบ (ไม่บังคับ)</label>
    <input type="file" id="reqImg" accept="image/*" />
    <img id="reqPrev" class="preview hidden" alt="รูปแนบ" />
    <button id="btnReq">ส่งคำขอ</button>
  </div>
  <div class="card" id="contact"><h2>ติดต่อนิติฯ</h2><div class="muted">${esc(me.village?.name)}<br>${esc(me.village?.address)}</div>
    ${me.village?.phone ? `<a href="tel:${esc(String(me.village.phone).replace(/[^0-9+]/g, ""))}"><button class="ghost">โทร ${esc(me.village.phone)}</button></a>` : ""}
    ${me.village?.contact_url ? `<button id="btnContact">${esc(me.village.contact_label || "ติดต่อนิติฯ")}</button>` : ""}
  </div>
  <div class="card"><h2>ยกเลิกการผูกบ้าน ${esc(h?.house_no)}</h2>
    <p class="muted">LINE นี้จะไม่เห็นข้อมูลและไม่ได้รับแจ้งเตือนของบ้านนี้อีก</p>
    <button class="danger" id="btnUnlink">ยกเลิกการผูก</button>
  </div>`;
}
const HINT = {
  PLAN: "เปลี่ยนแผนได้เฉพาะเดือน มิ.ย. และ ธ.ค. มีผล 1 ก.ค. / 1 ม.ค. — ระบุแผนที่ต้องการ (รายเดือน / 6 เดือน / รายปี)",
  DISCOUNT: "ส่วนลดตามระเบียบต้องผ่านการอนุมัติก่อน ส่วนลดชำระ 6 เดือน/รายปีได้อัตโนมัติจากแผน",
  CONTACT: "ระบุเบอร์โทรหรืออีเมลใหม่ นิติฯ จะแก้ไขให้",
  OWNER: "แนบเอกสารกับนิติฯ โดยตรง — เมื่อเปลี่ยนเจ้าของ การผูก LINE เดิมจะถูกยกเลิก",
  AREA: "ระบุพื้นที่ตามโฉนด นิติฯ จะตรวจสอบและขออนุมัติ",
  OTHER: "",
};
function bindProfile() {
  bindHouseSelect();
  const k = document.getElementById("kind");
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
    window.__scrollContact = false;
    setTimeout(() => document.getElementById("contact")?.scrollIntoView({ behavior: "smooth" }), 50);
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

// ───────────── router ─────────────
const VIEWS = {
  balance: [viewBalance, bindHouseSelect],
  pay: [viewPay, bindPay],
  receipts: [viewReceipts, bindReceipts],
  notices: [viewNotices, () => {}],
  profile: [viewProfile, bindProfile],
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
    // Rich menu เปิดด้วย https://liff.line.me/<LIFF_ID>?v=pay|balance|receipts|notices|profile|plan|contact
    const v = new URLSearchParams(location.search).get("v");
    if (v && !location.hash) location.hash = "#" + (v === "plan" || v === "contact" ? "profile" : v);
    if (v === "plan") window.__preKind = "PLAN";
    if (v === "contact") window.__scrollContact = true;
    await load();
    render();
  } catch (err) {
    $app.innerHTML = `<div class="alert err">${esc(err.message || err)}</div><div class="card muted">กรุณาเปิดจากเมนูใน LINE ของนิติฯ</div>`;
  }
})();

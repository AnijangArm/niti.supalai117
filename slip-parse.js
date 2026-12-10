/**
 * อ่านข้อมูลจากสลิปโอนเงินไทย (ฟังก์ชันล้วน — ใช้ในหน้า LIFF และทดสอบด้วย vitest)
 * ผลลัพธ์เป็น "ค่าแนะนำ" ให้ลูกบ้านตรวจและแก้ก่อนยืนยันเสมอ — OCR/QR ไม่ใช่หลักฐานว่าเงินเข้าแล้ว (P2-FR-004)
 */

const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";
const MONTHS = [
  ["ม.ค.", "มกราคม", "jan"],
  ["ก.พ.", "กุมภาพันธ์", "feb"],
  ["มี.ค.", "มีนาคม", "mar"],
  ["เม.ย.", "เมษายน", "apr"],
  ["พ.ค.", "พฤษภาคม", "may"],
  ["มิ.ย.", "มิถุนายน", "jun"],
  ["ก.ค.", "กรกฎาคม", "jul"],
  ["ส.ค.", "สิงหาคม", "aug"],
  ["ก.ย.", "กันยายน", "sep"],
  ["ต.ค.", "ตุลาคม", "oct"],
  ["พ.ย.", "พฤศจิกายน", "nov"],
  ["ธ.ค.", "ธันวาคม", "dec"],
];
const BANKS = [
  [/กสิกร|kbank|k\s?plus|kasikorn/i, "กสิกรไทย"],
  [/ไทยพาณิชย์|\bscb\b|siam commercial/i, "ไทยพาณิชย์"],
  [/กรุงเทพ|bangkok bank|\bbbl\b|bualuang/i, "กรุงเทพ"],
  [/กรุงไทย|krungthai|\bktb\b|เป๋าตัง/i, "กรุงไทย"],
  [/กรุงศรี|krungsri|\bbay\b/i, "กรุงศรีอยุธยา"],
  [/ทหารไทย|ธนชาต|\bttb\b/i, "ทหารไทยธนชาต"],
  [/ออมสิน|\bgsb\b|mymo/i, "ออมสิน"],
  [/ธ\.ก\.ส|\bbaac\b/i, "ธ.ก.ส."],
  [/ยูโอบี|\buob\b/i, "ยูโอบี"],
  [/ซีไอเอ็มบี|\bcimb\b/i, "ซีไอเอ็มบี ไทย"],
];
export const BANK_CODES = {
  "002": "กรุงเทพ",
  "004": "กสิกรไทย",
  "006": "กรุงไทย",
  "011": "ทหารไทยธนชาต",
  "014": "ไทยพาณิชย์",
  "022": "ซีไอเอ็มบี ไทย",
  "024": "ยูโอบี",
  "025": "กรุงศรีอยุธยา",
  "030": "ออมสิน",
  "034": "ธ.ก.ส.",
  "069": "เกียรตินาคินภัทร",
  "073": "แลนด์ แอนด์ เฮ้าส์",
};

export function toArabic(s) {
  return String(s || "").replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)));
}

const pad = (n) => String(n).padStart(2, "0");

/** ปีจากสลิป: 2 หลัก/4 หลัก, พ.ศ./ค.ศ. → ค.ศ. */
export function normalizeYear(y, nowYear = new Date().getFullYear()) {
  let n = Number(y);
  if (!Number.isFinite(n)) return null;
  if (n < 100) {
    // 2 หลัก: ถ้าใกล้ พ.ศ. ปัจจุบัน (เช่น 69) ถือเป็น พ.ศ.
    const be2 = (nowYear + 543) % 100;
    n = Math.abs(n - be2) <= 2 ? 2500 + n : 2000 + n;
  }
  if (n > 2400) n -= 543;
  return n;
}

function findDate(t, nowYear) {
  // 9 ธ.ค. 69 / 9 ธันวาคม 2569 / 09 Dec 2026
  for (let i = 0; i < 12; i++) {
    for (const name of MONTHS[i]) {
      const esc = name.replace(/\./g, "\\.?\\s?");
      const re = new RegExp(`(\\d{1,2})\\s*${esc}\\s*(\\d{2,4})`, "i");
      const m = t.match(re);
      if (m) {
        const y = normalizeYear(m[2], nowYear);
        const d = Number(m[1]);
        if (y && d >= 1 && d <= 31) return `${y}-${pad(i + 1)}-${pad(d)}`;
      }
    }
  }
  // 09/12/2569 หรือ 09-12-26
  const m = t.match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = normalizeYear(m[3], nowYear);
    if (y && d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  return null;
}

function findAmount(t) {
  const money = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{2})?|\\d+\\.\\d{2}|\\d+)";
  const near = [new RegExp(`(?:จำนวน(?:เงิน)?|amount|ยอดเงิน|ยอดโอน)[^\\d]{0,12}${money}`, "i"), new RegExp(`${money}\\s*(?:บาท|thb|฿)`, "i")];
  for (const re of near) {
    const m = t.match(re);
    if (m) {
      const v = Number(m[1].replace(/,/g, ""));
      if (v > 0) return v.toFixed(2);
    }
  }
  const all = [...t.matchAll(/\d{1,3}(?:,\d{3})*\.\d{2}/g)].map((m) => Number(m[0].replace(/,/g, "")));
  if (all.length) return Math.max(...all).toFixed(2);
  return null;
}

function findRef(t) {
  const m = t.match(/(?:รหัสอ้างอิง|เลขที่รายการ|เลขอ้างอิง|หมายเลขอ้างอิง|ref(?:erence)?(?:\s*no\.?)?|transaction\s*(?:id|no\.?)|trans(?:action)?\s*ref)\s*[:：]?\s*([A-Za-z0-9]{6,40})/i);
  return m ? m[1] : null;
}

function findTime(t) {
  // 14:05 / 14:05:33 หรือ 14.05 น. (จุดต้องตามด้วย "น." เพื่อไม่สับสนกับวันที่ 09.12.69)
  const m = t.match(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?/) || t.match(/(?:^|[^\d.])([01]?\d|2[0-3])\.([0-5]\d)\s*น/);
  return m ? `${pad(Number(m[1]))}:${m[2]}` : null;
}

function findBank(t) {
  for (const [re, name] of BANKS) if (re.test(t)) return name;
  return null;
}

/** ข้อความ OCR → { amount, paid_date, paid_time, reference_no, bank_name } (ค่าที่หาไม่เจอ = null) */
export function parseSlipText(text, nowYear) {
  const t = toArabic(text).replace(/[ \t]+/g, " ");
  return {
    amount: findAmount(t),
    paid_date: findDate(t, nowYear),
    paid_time: findTime(t),
    reference_no: findRef(t),
    bank_name: findBank(t),
  };
}

/** แยก TLV แบบ EMVCo (แท็ก 2 หลัก + ความยาว 2 หลัก) */
export function parseTlv(s) {
  const out = {};
  let i = 0;
  while (i + 4 <= s.length) {
    const tag = s.slice(i, i + 2);
    const len = Number(s.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(tag) || !Number.isInteger(len) || i + 4 + len > s.length) return null;
    out[tag] = s.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return i === s.length ? out : null;
}

/**
 * QR บนสลิปธนาคารไทย (Mini QR สำหรับตรวจสลิป): แท็ก 00 = { 00: API ID, 01: รหัสธนาคารผู้โอน, 02: เลขอ้างอิงรายการ }
 * อ่านได้เฉพาะรหัสธนาคาร + เลขอ้างอิง (ไม่มียอดเงิน) — ใช้เพื่อกันสลิปซ้ำ ไม่ใช่ยืนยันเงินเข้า
 */
export function parseSlipQr(data) {
  const top = parseTlv(String(data || "").trim());
  if (!top || !top["00"]) return null;
  const inner = parseTlv(top["00"]);
  if (!inner || !inner["02"]) return null;
  return { bank_code: inner["01"] || null, bank_name: BANK_CODES[inner["01"]] || null, reference_no: inner["02"] };
}

/** รวมผล OCR + QR (QR แม่นกว่าสำหรับเลขอ้างอิง/ธนาคาร) */
export function mergeSlip(ocr, qr) {
  const r = { ...(ocr || {}) };
  if (qr) {
    if (qr.reference_no) r.reference_no = qr.reference_no;
    if (qr.bank_name) r.bank_name = qr.bank_name;
  }
  return r;
}

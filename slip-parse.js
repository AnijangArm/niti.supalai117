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

// ───── ตรวจบัญชีปลายทาง (ผู้รับเงิน) ─────
// สลิปแต่ละธนาคารแสดงเลขบัญชีผู้รับแบบปิดบังบางส่วน (xxx-x-x1234-x) และชื่อผู้รับที่อาจถูกตัด
// ผล 3 ระดับ: MATCH (ตรง) · UNSURE (อ่านไม่ชัด → เจ้าหน้าที่ตรวจด้วยตา) · MISMATCH (ดูเหมือนโอนเข้าบัญชีอื่น)
// ไม่ใช่หลักฐานว่าเงินเข้า — เป็นด่านเตือนเท่านั้น
const MASK_CH = "xX*•●✕×";
const GENERIC_NAME = ["นิติบุคคล", "หมู่บ้านจัดสรร", "หมู่บ้าน", "อาคารชุด", "บริษัท", "จำกัด", "มหาชน", "บจก", "หจก"];
const THAI_MARKS = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g; // สระบน/ล่าง วรรณยุกต์ (OCR มักอ่านพลาด)

function normName(s) {
  return toArabic(String(s ?? "")).normalize("NFC").toLowerCase().replace(/[\s.\-_,'"()/:]/g, "");
}
function nameCore(s) {
  let x = normName(s);
  for (const g of GENERIC_NAME) x = x.split(g).join("");
  return x;
}
const skel = (s) => s.replace(THAI_MARKS, "");

/** เลขบัญชีในข้อความสลิป (เต็มหรือปิดบัง) → รูปแบบ "xxxx1234x" (x = ตัวที่ถูกปิด) */
export function accountCandidates(text) {
  const t = toArabic(String(text ?? ""));
  const out = [];
  const re = new RegExp(`[0-9${MASK_CH}](?:[ \\-]?[0-9${MASK_CH}]){7,13}`, "g");
  for (const m of t.matchAll(re)) {
    if (!/[ \-]/.test(m[0])) continue; // เลขบัญชีบนสลิปมีขีด/เว้นวรรคแบ่งกลุ่มเสมอ
    const s = m[0].replace(/[ \-]/g, "");
    if (s.length !== 10 && s.length !== 12) continue;
    const digits = (s.match(/\d/g) || []).length;
    if (digits < 3) continue;
    // เลขเต็ม (ไม่ปิดบัง) ต้องจัดกลุ่มแบบเลขบัญชี เช่น 012-3-45678-9 / 012-345-6789 — กันวันที่/เวลา/เบอร์โทร
    if (digits === s.length && !/^\d{3}[ \-]\d{1,3}[ \-]\d{4,5}(?:[ \-]\d{1,3})?$/.test(m[0].trim())) continue;
    out.push(s.replace(/[^0-9]/g, "x"));
  }
  return [...new Set(out)];
}

/** เทียบเลขที่มองเห็นกับเลขบัญชีจริง → { same, diff } (ความยาวต่างกัน = ชิดขวา) */
function acctCompare(cand, acct) {
  const a = acct.replace(/\D/g, "");
  const n = Math.min(cand.length, a.length);
  let same = 0, diff = 0;
  for (let i = 1; i <= n; i++) {
    const c = cand[cand.length - i];
    if (c === "x") continue;
    if (c === a[a.length - i]) same++;
    else diff++;
  }
  return { same, diff };
}

/**
 * ตรวจว่าสลิปโอนเข้าบัญชีของนิติฯ หรือไม่
 * targets = { accounts: ["0123456789", …], names: ["นิติบุคคลหมู่บ้านจัดสรรศุภาลัยวิลล์ รามอินทรา 117", ชื่อเรียกอื่น…] }
 */
/** คำขึ้นต้นชื่อผู้รับที่นิติฯ ตั้ง (เช่น "นิติบุคคลหมู่บ้าน", "Supalai%") → regex เทียบต้นบรรทัด (% = อะไรก็ได้ · ท้ายคำถือว่ามี % เสมอ) */
const RECV_LEAD = /^(?:ไปยัง|ถึง|ผู้รับ(?:เงิน)?|รับเงิน|เข้าบัญชี|โอนไป(?:ยัง)?|ชื่อบัญชี|บัญชีปลายทาง|ปลายทาง|to|receiver|payee|recipient|accountname)/;
function prefixRegex(p, mark) {
  const parts = String(p ?? "").split("%").map((x) => (mark ? skel(normName(x)) : normName(x)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!parts.join("")) return null;
  return new RegExp("^" + parts.join(".*"));
}
/** จำนวนตัวอักษรที่ยอมให้ OCR อ่านผิดได้: ~1 ตัวต่อ 10 ตัว (คำสั้นกว่า 10 ตัวต้องตรงทุกตัว) */
const tolerance = (len) => Math.floor(len / 10);
/** ระยะแก้ไขน้อยสุดระหว่าง pat กับ "ส่วนต้น" ของ s (ตัวแทน/เพิ่ม/ลบ 1 ตัว = 1) */
function prefixDistance(pat, s) {
  const m = pat.length;
  let prev = Array.from({ length: m + 1 }, (_, i) => i);
  let best = prev[m];
  for (let j = 1; j <= Math.min(s.length, m + tolerance(m) + 2); j++) {
    const cur = [j];
    for (let i = 1; i <= m; i++) cur[i] = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + (pat[i - 1] === s[j - 1] ? 0 : 1));
    prev = cur;
    best = Math.min(best, cur[m]);
  }
  return best;
}
/** มี pat อยู่ที่ใดก็ได้ใน s โดยอ่านผิดได้ไม่เกิน k ตัว (Sellers) */
function approxIncludes(s, pat, k) {
  if (!pat) return false;
  if (k <= 0) return s.includes(pat);
  const m = pat.length;
  let prev = Array.from({ length: m + 1 }, (_, i) => i);
  for (let j = 1; j <= s.length; j++) {
    const cur = [0];
    for (let i = 1; i <= m; i++) cur[i] = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + (pat[i - 1] === s[j - 1] ? 0 : 1));
    if (cur[m] <= k) return true;
    prev = cur;
  }
  return false;
}
/** บรรทัดในสลิปที่ขึ้นต้นด้วยคำที่ตั้งไว้ (ตัดไอคอน/สัญลักษณ์ และคำนำ เช่น "ไปยัง" ออกก่อน · เทียบแบบตัดสระ/วรรณยุกต์ด้วย)
 *  คำที่ไม่มี % ตรงกลาง: ยอมให้ OCR อ่านผิดได้ ~1 ตัวต่อ 10 ตัว (เช่น "จัดสรร" อ่านเป็น "จัดสธร")
 *  คำขึ้นต้นภาษาไทย: ตัดตัวอังกฤษ/ตัวเลขที่ OCR อ่านจากโลโก้ธนาคารหน้าชื่อออกก่อน (เช่น "Wa (9 นิติบุคคล…") */
export function receiverPrefixHit(text, prefixes) {
  const pats = (prefixes ?? []).map((p) => String(p ?? "").trim()).filter(Boolean);
  if (!pats.length) return null;
  const lines = String(text ?? "").split(/\r?\n/);
  for (const line of lines) {
    let n = normName(line).replace(/^[^a-z\u0E01-\u0E4E]+/, "");
    for (let i = 0; i < 2; i++) n = n.replace(RECV_LEAD, "").replace(/^[^a-z\u0E01-\u0E4E]+/, "");
    if (n.length < 2) continue;
    const nThai = n.replace(/^[^\u0E01-\u0E4E]{1,8}(?=[\u0E01-\u0E4E])/, "");
    for (const p of pats) {
      const thaiFirst = /^[\u0E01-\u0E4E]/.test(normName(p));
      const subject = thaiFirst ? nThai : n;
      const r1 = prefixRegex(p, false);
      const r2 = prefixRegex(p, true);
      if ((r1 && r1.test(subject)) || (r2 && r2.test(skel(subject)))) return p;
      // ยอมอ่านผิดเล็กน้อย (เฉพาะคำที่ไม่มี % ตรงกลาง)
      const core = normName(p.replace(/%+$/, ""));
      if (!core.includes("%") && core.length >= 10) {
        // 3 ตัวแรกต้องตรง (กัน "นาย นิติบุคคล…" = มีคำอื่นนำหน้า ถือว่าไม่ได้ขึ้นต้นด้วยคำนี้)
        if (subject.startsWith(core.slice(0, 3)) && prefixDistance(core, subject) <= tolerance(core.length)) return p;
        const sk = skel(core), ss = skel(subject);
        if (sk.length >= 10 && ss.startsWith(sk.slice(0, 3)) && prefixDistance(sk, ss) <= tolerance(sk.length)) return p;
      }
    }
  }
  return null;
}
/** เลขบัญชีแบบสั้นที่เห็นเฉพาะตัวท้าย เช่น "x-0354", "xx0354", "***0354" (SCB/บางธนาคาร) → ["0354"] */
export function accountTails(text) {
  const t = toArabic(String(text ?? ""));
  const out = [];
  const re = new RegExp(`(?:^|[^0-9A-Za-z${MASK_CH}])[${MASK_CH}]{1,8}[ \\-]?(\\d{4,6})(?![0-9\\-])`, "g");
  for (const m of t.matchAll(re)) out.push(m[1]);
  return [...new Set(out)];
}

export function checkReceiver(text, targets) {
  // คำขึ้นต้นชื่อผู้รับที่นิติฯ ตั้งไว้ (ธนาคารบางแห่งแสดงชื่อปลายทางไม่ครบ) → ถือว่าผ่าน
  const pre = receiverPrefixHit(text, targets?.prefixes);
  if (pre) return { status: "MATCH", account: null, name: pre, by: "prefix" };
  const accts = (targets?.accounts ?? []).map((a) => String(a ?? "").replace(/\D/g, "")).filter((a) => a.length >= 6);
  const names = (targets?.names ?? []).map((x) => String(x ?? "").trim()).filter(Boolean);
  const cands = accountCandidates(text);
  // เลขบัญชีตรง: ตัวที่มองเห็นตรงทั้งหมด อย่างน้อย 3 ตัว
  let acctHit = cands.find((c) => accts.some((a) => {
    const r = acctCompare(c, a);
    return r.diff === 0 && r.same >= 3;
  }));
  // เลขบัญชีแบบสั้น (เห็นเฉพาะ 4–6 ตัวท้าย เช่น "x-0354") ตรงกับตัวท้ายของบัญชีนิติฯ
  if (!acctHit) {
    const tail = accountTails(text).find((d) => accts.some((a) => a.endsWith(d)));
    if (tail) acctHit = "x" + tail;
  }
  // ชื่อตรง: ส่วนที่ไม่ใช่คำทั่วไป (เช่น "ศุภาลัยวิลล์…") อย่างน้อย 6 ตัวแรก หรือชื่อเรียกอื่นที่นิติฯ ตั้ง · เทียบแบบตัดสระ/วรรณยุกต์ด้วย
  const nt = normName(text);
  const ns = skel(nt);
  let nameHit = null;
  for (const n of names) {
    const core = nameCore(n);
    const key = core.length >= 4 ? core.slice(0, Math.min(core.length, 8)) : normName(n);
    if (key.length < 4) continue;
    // ยอมอ่านผิด 1 ตัวเมื่อคำหลักยาวพอ (เช่น "วิลล์" อ่านเป็น "ริลล์")
    const kk = key.length >= 8 ? 1 : 0;
    if (nt.includes(key) || (skel(key).length >= 4 && ns.includes(skel(key))) || approxIncludes(nt, key, kk) || (skel(key).length >= 6 && approxIncludes(ns, skel(key), kk))) {
      nameHit = n;
      break;
    }
  }
  if (acctHit || nameHit) return { status: "MATCH", account: acctHit ?? null, name: nameHit };
  // อ่านเลขบัญชีได้อย่างน้อย 2 บัญชี (ผู้โอน + ผู้รับ) และไม่มีบัญชีไหนใกล้เคียงบัญชีนิติฯ เลย → ดูเหมือนโอนเข้าบัญชีอื่น
  const far = cands.filter((c) => accts.every((a) => acctCompare(c, a).diff >= 2));
  if (accts.length && cands.length >= 2 && far.length === cands.length) return { status: "MISMATCH", account: cands.join(","), name: null };
  return { status: "UNSURE", account: cands.join(",") || null, name: null };
}

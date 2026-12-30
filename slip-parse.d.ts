export interface SlipFields { amount: string | null; paid_date: string | null; paid_time: string | null; reference_no: string | null; bank_name: string | null }
export interface SlipQr { bank_code: string | null; bank_name: string | null; reference_no: string }
export const BANK_CODES: Record<string, string>;
export function toArabic(s: string): string;
export function normalizeYear(y: string | number, nowYear?: number): number | null;
export function parseSlipText(text: string, nowYear?: number): SlipFields;
export function parseTlv(s: string): Record<string, string> | null;
export function parseSlipQr(data: string): SlipQr | null;
export function mergeSlip(ocr: Partial<SlipFields> | null, qr: SlipQr | null): Partial<SlipFields>;
export interface ReceiverCheck { status: "MATCH" | "UNSURE" | "MISMATCH"; account: string | null; name: string | null }
export function accountCandidates(text: string): string[];
export function checkReceiver(text: string, targets: { accounts?: string[]; names?: string[]; prefixes?: string[] }): ReceiverCheck;
export function receiverPrefixHit(text: string, prefixes?: string[]): string | null;

import type { ReactNode } from "react";
import { formatDateTime } from "@/utils/format";
import { assetUrl } from "@/utils/assetUrl";
import { amountInWords } from "@/utils/amountInWords";
import { useOptionalHospitalAuth } from "@/providers/HospitalAuthContext";
import { INK, RULE, FONT, billAmount, billNum } from "@/components/billing/billStyle";

/**
 * The single, standard layout of every printed bill and receipt (Dec 2026,
 * from the hospital's reference bill): A4, black and white only - no colour, no
 * shaded bands - so it prints and photocopies cleanly anywhere.
 *
 *   header      logo, name, address and phone left; legal numbers right; a rule
 *   title       the document's name in a bordered box
 *   details     two columns of "Label : value"
 *   lines       the document's own table (children)
 *   totals      before tax, discount, GST, grand total, rounded, paid, balance
 *   words       the total in words
 *   footer      "computer generated" line; every printed page carries
 *               "Printed By", the time and "Page X of Y"
 *
 * Plain elements with INLINE styles, not MUI `sx`: printing copies this DOM's
 * `innerHTML` into a bare iframe, where emotion class styles would be lost.
 */

/**
 * Mirrors HOSPITAL_DOCUMENT_IDENTITY on the server - the one select every
 * document endpoint uses, with a branch's own details already laid over the
 * hospital's.
 */
export interface BillHospital {
  hospitalName?: string | null;
  legalBusinessName?: string | null;
  registrationNumber?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  landmark?: string | null;
  city?: string | null;
  postalCode?: string | null;
  officialPhone?: string | null;
  officialEmail?: string | null;
  gstNumber?: string | null;
  panNumber?: string | null;
  cinNumber?: string | null;
  drugLicenceNumber?: string | null;
  pharmacistName?: string | null;
  pharmacistRegNo?: string | null;
  logoUrl?: string | null;
  /** The branch the document was made at - sent only when the hospital has more than one. */
  branchName?: string | null;
}

export interface BillMetaItem {
  label: string;
  value?: ReactNode;
}

export interface BillTotals {
  subtotal?: number; // gross, before tax
  discount?: number; // before GST
  /** Under the discount: what came off a medicine's MRP and the GST in it. */
  discountNote?: string;
  tax?: number;      // combined tax (fallback when cgst/sgst not supplied)
  taxLabel?: string;
  cgst?: number;
  sgst?: number;
  igst?: number;
  /** Paise that land a refund-reduced bill on its exact total; printed only when non-zero. */
  roundOff?: number;
  total: number; // net payable
  paid?: number;
  refunded?: number;
  balance?: number;
  /** Why the balance is outstanding, when a refund is the reason. */
  balanceNote?: string;
}

interface Props {
  /** "receipt" prints the hospital header; "letterhead" leaves a blank top gap
   *  for pre-printed stationery. */
  variant?: "receipt" | "letterhead";
  hospital?: BillHospital | null;
  /** The document's name, printed in the box: "Bill cum Receipt", "Tax Invoice"... */
  title: string;
  /** The document's own reference beside the box (number, date, status). */
  titleRight?: ReactNode;
  metaLeft?: BillMetaItem[];
  metaRight?: BillMetaItem[];
  /** The line-item table (build it with billTable / billTh / billTd). */
  children: ReactNode;
  totals: BillTotals;
  /** Payments, dispensed batches and other notes under the totals. */
  afterTotals?: ReactNode;
  /** Overrides the standard "computer generated" line. */
  footer?: ReactNode;
  /** Kept for callers; the standard bill carries no PAID stamp (the balance says it). */
  paidWatermark?: boolean;
  /** A voided bill, stamped so a reprint cannot pass for a live one. */
  cancelledWatermark?: boolean;
  /** Write the total out in words (default on). */
  inWords?: boolean;
}

export default function BillDocument({
  variant = "receipt", hospital, title, titleRight, metaLeft = [], metaRight = [],
  children, totals, afterTotals, footer, cancelledWatermark, inWords = true,
}: Props) {
  const showBreakup = !!(totals.cgst || totals.sgst || totals.igst);
  return (
    <div style={{ fontFamily: FONT, color: INK, position: "relative", fontSize: 11 }}>
      <BillLetterhead hospital={hospital} variant={variant} />
      <BillTitleBar title={title} right={titleRight} />
      <BillInfo left={metaLeft} right={metaRight} />

      {children}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, marginTop: 10, breakInside: "avoid" }}>
        <div>{showBreakup && <TaxBreakup cgst={totals.cgst} sgst={totals.sgst} igst={totals.igst} />}</div>
        <div style={{ width: 300 }}>
          {totals.subtotal != null && <TotalLine label="Amount Before Tax" value={billAmount(totals.subtotal)} />}
          {totals.discount ? <TotalLine label="Less Discount" value={billAmount(totals.discount)} /> : null}
          {totals.discount && totals.discountNote ? <Note>{totals.discountNote}</Note> : null}
          {showBreakup ? (
            <TotalLine label="Total Tax Amount" value={billAmount((totals.cgst ?? 0) + (totals.sgst ?? 0) + (totals.igst ?? 0))} />
          ) : totals.tax ? (
            <TotalLine label={totals.taxLabel || "Tax"} value={billAmount(totals.tax)} />
          ) : null}
          {totals.roundOff && Math.abs(totals.roundOff) >= 0.005 ? <TotalLine label="Rounded Off" value={billAmount(totals.roundOff)} /> : null}
          <TotalLine label="Grand Total" value={billAmount(totals.total)} strong />
          {totals.paid != null && <TotalLine label="Less Payment" value={billAmount(totals.paid)} />}
          {totals.refunded ? <TotalLine label="Add Refunded" value={billAmount(totals.refunded)} /> : null}
          {totals.balance != null && (
            <TotalLine label="Balance Payable / (Refundable)" value={billAmount(totals.balance)} strong />
          )}
          {totals.balanceNote && <Note>{totals.balanceNote}</Note>}
        </div>
      </div>
      {inWords && Math.abs(totals.total) >= 0.005 && (
        <div style={{ marginTop: 8, fontSize: 10.5 }}>
          <b>Amount in words :</b> {amountInWords(Math.abs(totals.total))}
        </div>
      )}

      {afterTotals}

      {cancelledWatermark && (
        <div style={{
          position: "absolute", top: "40%", left: 0, right: 0, textAlign: "center",
          fontSize: 80, fontWeight: 900, color: "rgba(0,0,0,0.10)",
          transform: "rotate(-18deg)", pointerEvents: "none", letterSpacing: 8,
        }} aria-hidden>CANCELLED</div>
      )}

      <BillFooter>{footer}</BillFooter>
    </div>
  );
}

/**
 * Print setup for the page: A4 margins, and at the foot of EVERY printed page
 * "Printed By : name  date-time" and "Page X of Y" (as the reference bill).
 * Rendered inside the document so it travels with it into the print frame.
 */
export function BillPageCss({ printedBy }: { printedBy?: string | null }) {
  const auth = useOptionalHospitalAuth();
  const who = printedBy ?? (auth?.user ? `${auth.user.firstName ?? ""} ${auth.user.lastName ?? ""}`.trim() : "");
  const clean = (s: string) => s.replace(/["\\\n\r]/g, " ");
  const left = clean(`${who ? `Printed By : ${who}     ` : ""}${formatDateTime(new Date())}`);
  return (
    <style>{`
@page { size: A4; margin: 10mm 10mm 14mm 10mm;
  @bottom-left { content: "${left}"; font: 8.5px Arial, sans-serif; color: #000; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8.5px Arial, sans-serif; color: #000; }
}
@media print { .bill-screen-only { display: none !important; } }
`}</style>
  );
}

/**
 * The hospital's identity block - the top of every printed document. Name,
 * address and contacts left; the legal numbers a bill must carry right.
 */
export function BillLetterhead({ hospital, variant = "receipt" }: { hospital?: BillHospital | null; variant?: "receipt" | "letterhead" }) {
  /**
   * One address line, without saying anything twice: hospitals often type the
   * whole address into line 1 and fill city and PIN as well. Later parts
   * already present are dropped; parts under three characters are kept.
   */
  const addressLine = [
    hospital?.addressLine1, hospital?.addressLine2, hospital?.landmark,
    hospital?.city, hospital?.postalCode,
  ]
    .map((v) => String(v ?? "").trim())
    .filter(Boolean)
    .reduce<string[]>((parts, part) => {
      const already = parts.join(", ").toLowerCase();
      if (part.length >= 3 && already.includes(part.toLowerCase())) return parts;
      return [...parts, part];
    }, [])
    .join(", ");
  const contactLine = [
    hospital?.officialPhone ? `Tel : ${hospital.officialPhone}` : null,
    hospital?.officialEmail ? `Email : ${hospital.officialEmail}` : null,
  ].filter(Boolean).join("     ");
  const ids: [string, string | null | undefined][] = [
    ["GSTIN No.", hospital?.gstNumber],
    ["PAN No.", hospital?.panNumber],
    ["CIN", hospital?.cinNumber],
    ["Reg No.", hospital?.registrationNumber],
    ["Drug Lic. No.", hospital?.drugLicenceNumber],
  ];
  const idBlock = (
    <table style={{ borderCollapse: "collapse", fontSize: 10, marginLeft: "auto" }}>
      <tbody>
        {ids.filter(([, v]) => v && String(v).trim()).map(([k, v]) => (
          <tr key={k}>
            <td style={{ textAlign: "right", fontWeight: 700, padding: "0 4px 1px 0", whiteSpace: "nowrap", verticalAlign: "top" }}>{k} :</td>
            <td style={{ padding: "0 0 1px", maxWidth: 230 }}>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  // Pre-printed stationery already carries the identity; printing it again
  // would overlap it. Only the legal numbers are repeated.
  if (variant === "letterhead") {
    return (
      <div style={{ borderBottom: "2px solid #000", paddingBottom: 6 }}>
        <BillPageCss />
        <div style={{ height: "36mm" }} aria-hidden />
        {idBlock}
      </div>
    );
  }

  return (
    <div style={{
      display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16,
      borderBottom: "2px solid #000", paddingBottom: 8, fontFamily: FONT, color: INK,
    }}>
      {/* Page size and the per-page "Printed By ... Page X of Y" travel with the header, so every document has them. */}
      <BillPageCss />
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start", minWidth: 0 }}>
        {hospital?.logoUrl && (
          <img
            src={assetUrl(hospital.logoUrl)}
            alt=""
            /* A broken logo must not leave a torn-image icon on a bill the patient keeps. */
            onError={(e) => { e.currentTarget.style.display = "none"; }}
            style={{ height: 48, width: "auto", objectFit: "contain", filter: "grayscale(1)" }}
          />
        )}
        <div style={{ minWidth: 0, fontSize: 10.5, lineHeight: 1.45 }}>
          <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: 0.2 }}>{(hospital?.hospitalName || "Hospital").toUpperCase()}</div>
          {hospital?.branchName && <div style={{ fontWeight: 700 }}>{hospital.branchName}</div>}
          {addressLine && <div>{addressLine}</div>}
          {contactLine && <div>{contactLine}</div>}
          {hospital?.legalBusinessName && <div>{hospital.legalBusinessName}</div>}
        </div>
      </div>
      <div style={{ flexShrink: 0 }}>{idBlock}</div>
    </div>
  );
}

/**
 * The document's name in a bordered box (right), with its reference (number,
 * date, status) on the left of the same line.
 */
export function BillTitleBar({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div style={{
      display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12,
      margin: "8px 0 8px", fontFamily: FONT, color: INK,
    }}>
      <span style={{ fontSize: 10.5 }}>{right}</span>
      <span style={{ border: "1.5px solid #000", padding: "5px 22px", fontSize: 12.5, fontWeight: 700, letterSpacing: 1, whiteSpace: "nowrap" }}>
        {title.toUpperCase()}
      </span>
    </div>
  );
}

/** The patient and document details: two columns of "Label : value". */
export function BillInfo({ left = [], right = [] }: { left?: BillMetaItem[]; right?: BillMetaItem[] }) {
  if (!left.length && !right.length) return null;
  const col = (rows: BillMetaItem[]) => (
    <table style={{ borderCollapse: "collapse", fontSize: 10.5, width: "100%" }}>
      <tbody>
        {rows.map((m, i) => (
          <tr key={i}>
            <td style={{ textAlign: "right", fontWeight: 700, padding: "1px 4px 1px 0", whiteSpace: "nowrap", verticalAlign: "top", width: "1%" }}>{m.label}</td>
            <td style={{ padding: "1px 6px 1px 0", verticalAlign: "top", width: "1%" }}>:</td>
            <td style={{ padding: "1px 0", verticalAlign: "top" }}>{m.value ?? "-"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, marginBottom: 10, fontFamily: FONT, color: INK }}>
      <div>{col(left)}</div>
      <div>{col(right)}</div>
    </div>
  );
}

/** The GST split, boxed (the reference's "Tax Breakup"). */
export function TaxBreakup({ cgst, sgst, igst }: { cgst?: number; sgst?: number; igst?: number }) {
  const rows: [string, number][] = [["CGST", cgst ?? 0], ["SGST", sgst ?? 0], ["IGST", igst ?? 0]];
  const total = rows.reduce((s, [, v]) => s + v, 0);
  return (
    <div style={{ border: RULE, padding: "6px 10px", fontSize: 10.5, minWidth: 190 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>Tax Breakup</div>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}><td style={{ padding: "1px 0", fontWeight: 700 }}>{k} :</td><td style={{ ...billNum, padding: "1px 0" }}>{billAmount(v)}</td></tr>
          ))}
          <tr><td style={{ padding: "3px 0 0", fontWeight: 700, borderTop: RULE }}>Total :</td><td style={{ ...billNum, padding: "3px 0 0", borderTop: RULE, fontWeight: 700 }}>{billAmount(total)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

/**
 * The registered pharmacist's box, on any bill with medicines (the reference's
 * "Dispensing Pharmacist"). Nothing when the hospital has not named one.
 */
export function PharmacistBox({ hospital }: { hospital?: BillHospital | null }) {
  if (!hospital?.pharmacistName && !hospital?.pharmacistRegNo) return null;
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10, breakInside: "avoid", fontFamily: FONT, color: INK }}>
      <table style={{ borderCollapse: "collapse", fontSize: 10.5, border: RULE }}>
        <tbody>
          <tr>
            <td style={{ padding: "5px 10px", borderRight: RULE, minWidth: 190 }}>
              <div style={{ fontWeight: 700 }}>DISPENSING PHARMACIST</div>
              <div>{hospital.pharmacistName || "-"}</div>
              {hospital.pharmacistRegNo && <div><b>Reg No :</b> {hospital.pharmacistRegNo}</div>}
            </td>
            <td style={{ padding: "5px 10px", minWidth: 150, textAlign: "center", verticalAlign: "top" }}>
              <div style={{ fontWeight: 700 }}>SIGNATURE</div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/**
 * The closing line of every printed document. On paper each page also carries
 * "Printed By", the time and "Page X of Y" (BillPageCss); on screen the same
 * line shows here, so a reprint can be told from the original.
 */
export function BillFooter({ children, endOfStatement }: { children?: ReactNode; endOfStatement?: boolean }) {
  const auth = useOptionalHospitalAuth();
  const who = auth?.user ? `${auth.user.firstName ?? ""} ${auth.user.lastName ?? ""}`.trim() : "";
  return (
    <div style={{ marginTop: 14, fontFamily: FONT, color: INK, fontSize: 10 }}>
      {endOfStatement && <div style={{ fontWeight: 700, marginBottom: 6 }}>END OF STATEMENT</div>}
      <div style={{ borderTop: "1px solid #000", paddingTop: 5, textAlign: "center" }}>
        {children ?? "This is a computer generated bill and hence no signature required."}
      </div>
      <div className="bill-screen-only" style={{ display: "flex", justifyContent: "space-between", gap: 16, marginTop: 4, fontSize: 9.5 }}>
        <span>{who ? `Printed By : ${who}` : ""}</span>
        <span>Printed {formatDateTime(new Date())}</span>
      </div>
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 9.5, textAlign: "right", margin: "0 0 3px", lineHeight: 1.35 }}>{children}</div>;
}

function TotalLine({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div style={{
      display: "flex", justifyContent: "space-between", gap: 12, padding: strong ? "4px 0" : "2px 0",
      fontSize: strong ? 11.5 : 10.5, fontWeight: strong ? 700 : 400,
      borderTop: strong ? RULE : undefined, borderBottom: strong ? RULE : undefined, margin: strong ? "3px 0" : 0,
    }}>
      <span>{label} :</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
}

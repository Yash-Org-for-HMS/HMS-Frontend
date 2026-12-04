import { Fragment, useMemo } from "react";
import dayjs from "dayjs";
import { formatDate, formatDateTime } from "@/utils/format";
import { paidTotal, refundedTotal } from "@/utils/invoiceMoney";
import { discountNote } from "@/components/billing/priceableLines";
import { amountInWords } from "@/utils/amountInWords";
import { BillLetterhead, BillTitleBar, BillFooter, BillInfo, TaxBreakup, PharmacistBox } from "@/components/billing/BillDocument";
import { billAmount, billTable, billTh, billTd, billNum, billSubTd, INK } from "@/components/billing/billStyle";
import { ageSex, personName } from "@/components/billing/billMeta";

/**
 * The in-patient final bill, in the hospital's standard format (Dec 2026, from
 * its reference bill): A4, black and white, every charge listed - by
 * department, then by date, with a sub total under each department; pharmacy
 * lines with batch / expiry, maker and unit; doctor fees under each doctor;
 * then the grand total, the tax breakup, what was paid and the balance
 * payable or refundable. A screen-only Summary view collapses the lines to one
 * per department.
 */

const CATEGORY_ORDER = ["PACKAGE", "ADMISSION", "ROOM", "DOCTOR_VISIT", "PROCEDURE", "IMPLANT", "INVESTIGATION", "RADIOLOGY", "PHARMACY", "CONSUMABLE", "OTHER"];
const CATEGORY_LABEL: Record<string, string> = {
  PACKAGE: "Package", ADMISSION: "Admission Charges", ROOM: "Room Charges", DOCTOR_VISIT: "Doctor Charges",
  PROCEDURE: "Procedures", IMPLANT: "Implants", INVESTIGATION: "Laboratory", RADIOLOGY: "Imaging",
  PHARMACY: "Pharmacy", CONSUMABLE: "Hospital Charges", OTHER: "Other Charges",
};

// Fallback category for a legacy line with no stored `category`.
function deriveCategory(item: { category?: string | null; description?: string | null }): string {
  if (item.category && CATEGORY_LABEL[item.category]) return item.category;
  const d = String(item.description || "");
  if (d.startsWith("Bed charges") || d.startsWith("Nursing charges")) return "ROOM";
  if (d.startsWith("Pharmacy") || d.includes("qty ")) return "PHARMACY";
  if (d.startsWith("Radiology")) return "RADIOLOGY";
  if (d.startsWith("Lab")) return "INVESTIGATION";
  if (d.startsWith("Consultation") || d.startsWith("Doctor")) return "DOCTOR_VISIT";
  return "OTHER";
}

const n = (v: unknown) => Number(v || 0);
// Whole paise halves, as the server splits GST: CGST rounded, SGST the rest.
const halves = (tax: number) => {
  const paise = Math.round(tax * 100);
  const c = Math.round(paise / 2);
  return { cgst: c / 100, sgst: (paise - c) / 100 };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Line = any;
type DateGroup = { date: string; rows: Line[] };
type DoctorGroup = { doctor: string; dates: DateGroup[] };
type Group = { cat: string; doctors: DoctorGroup[]; taxable: number; tax: number; amount: number; supply: boolean };

/**
 * The in-patient final bill itself (Dec 2026 standard bill format), used by the
 * A4 print page and by the bill window, so an in-patient bill reads the same,
 * department-wise, wherever it is opened.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function IpBillDocument({ inv, mode = "detailed" }: { inv: any; mode?: "detailed" | "summary" }) {
  const items: Line[] = useMemo(() => inv?.InvoiceItem || [], [inv]);

  // Department → (doctor, for doctor charges) → date → lines.
  const groups: Group[] = useMemo(() => CATEGORY_ORDER.map((cat) => {
    const rows = items.filter((it) => deriveCategory(it) === cat);
    if (!rows.length) return null;
    const byDoctor = new Map<string, Line[]>();
    for (const r of rows) {
      const key = cat === "DOCTOR_VISIT" ? String(r.orderingDoctor || "") : "";
      (byDoctor.get(key) ?? byDoctor.set(key, []).get(key)!).push(r);
    }
    const doctors = [...byDoctor.entries()].map(([doctor, rs]) => {
      const byDate = new Map<string, Line[]>();
      for (const r of rs) {
        const key = r.itemDate ? dayjs(r.itemDate).format("YYYY-MM-DD") : "-"; // local day, not UTC
        (byDate.get(key) ?? byDate.set(key, []).get(key)!).push(r);
      }
      const dates = [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, list]) => ({ date, rows: list }));
      return { doctor, dates };
    });
    const taxable = rows.reduce((s, it) => s + n(it.totalPrice), 0);
    const tax = rows.reduce((s, it) => s + n(it.taxAmount), 0);
    // Batch, maker and unit columns only where a line carries them (medicines, supplies).
    const supply = rows.some((it) => it.batchNo || it.manufacturer || it.uom || it.expiryDate);
    return { cat, doctors, taxable, tax, amount: taxable + tax, supply };
  }).filter(Boolean) as Group[], [items]);

  const p = inv.patient, adm = inv.admission, hosp = inv.hospital || {}, dep = inv.deposits;
  const bed = adm?.bed;
  const totalPaid = paidTotal(inv);
  const totalRefunded = refundedTotal(inv);
  // What paid the bill: the advance, the insurer, and the desk.
  const pays: Array<{ paidAmount: unknown; gatewayProvider?: string | null; payerType?: string | null }> = inv.Payment ?? [];
  const sumOf = (keep: (x: (typeof pays)[number]) => boolean) => pays.filter(keep).reduce((s, x) => s + n(x.paidAmount), 0);
  const fromDeposit = sumOf((x) => x.gatewayProvider === "DEPOSIT");
  const byInsurer = sumOf((x) => x.payerType === "INSURER" || x.gatewayProvider === "CLAIM");
  const atDesk = totalPaid - fromDeposit - byInsurer;
  const claim = adm?.claim;
  const insurerName = claim?.payerName || claim?.tpaName || null;
  const balance = n(inv.netAmount) - (totalPaid - totalRefunded);
  const isCancelled = inv.invoiceStatus === "CANCELLED";
  const patientAddress = p ? [p.addressLine1, p.addressLine2, p.city, p.district, p.state, p.postalCode].filter(Boolean).join(", ") : "";
  const bedLabel = bed ? [bed.wardName, bed.roomNumber, bed.bedNumber, bed.roomClass || bed.bedType].filter(Boolean).join(" / ") : "-";
  const hasMedicines = items.some((it) => deriveCategory(it) === "PHARMACY" || it.batchNo);
  const grossBeforeTax = n(inv.grossAmount) - n(inv.discountAmount);
  const cgst = n(inv.cgstAmount), sgst = n(inv.sgstAmount), igst = n(inv.igstAmount);
  const tax = cgst + sgst + igst || n(inv.taxAmount);

  // Batch, maker and unit columns when any line carries them (medicines, supplies).
  const anySupply = groups.some((g) => g.supply);
  const cols = 10 + (anySupply ? 3 : 0); // SI, Description, HSN, Ord Doc, Qty, Amount, Taxable, CGST, SGST, Payable | Batch, MFR, UOM
  const smallTh: React.CSSProperties = { ...billTh, fontSize: 9, padding: "3px 4px", whiteSpace: "normal" };
  const smallTd: React.CSSProperties = { ...billTd, fontSize: 9.5, padding: "2px 4px" };

  return (
    <div style={{ fontFamily: "Arial, Helvetica, sans-serif", color: INK }}>
    <BillLetterhead hospital={hosp} />
    <BillTitleBar title={isCancelled ? "Cancelled Bill" : "In-Patient Final Bill"} />

    <BillInfo
      left={[
        ...(claim ? [
          { label: "Insurance Co", value: insurerName || claim.schemeType || "-" },
          ...(claim.tpaName && claim.tpaName !== insurerName ? [{ label: "TPA", value: claim.tpaName }] : []),
          { label: "Policy / Card No.", value: claim.policyOrCardNumber || "-" },
          { label: "Claim No.", value: claim.claimNumber || "-" },
        ] : [
          { label: "Payor Name", value: personName(p) },
          { label: "Payor Address", value: patientAddress || "-" },
        ]),
        { label: "Patient Name", value: personName(p) },
        { label: "UHID / MRN", value: p?.uhidNumber || "-" },
        { label: "Age / Sex", value: ageSex(p) },
        { label: "Phone", value: p?.phone || "-" },
        { label: "Admitting / Primary Doctor", value: adm?.consultantName || "-" },
      ]}
      right={[
        { label: "Bill No.", value: inv.invoiceNumber || "-" },
        { label: "Bill Date/Time", value: formatDateTime(inv.invoiceDate) },
        { label: "Cashier Name", value: inv.cashierName || "-" },
        { label: "IP No.", value: adm?.admissionNumber || "-" },
        { label: "Admit Date/Time", value: adm?.admissionDate ? formatDateTime(adm.admissionDate) : "-" },
        { label: "Discharge Date/Time", value: adm?.dischargeDate ? formatDateTime(adm.dischargeDate) : "-" },
        { label: "Ward/Room/Bed/Type", value: bedLabel },
        { label: "Charge Type", value: "InPatient" },
      ]}
    />

    {/* ── Summary: one line per department ── */}
    {mode === "summary" && (
      <table style={billTable}>
        <thead><tr>
          <th style={billTh}>Department</th>
          <th style={{ ...billTh, ...billNum }}>Taxable Value</th>
          <th style={{ ...billTh, ...billNum }}>CGST</th>
          <th style={{ ...billTh, ...billNum }}>SGST</th>
          <th style={{ ...billTh, ...billNum }}>Payable Amt</th>
        </tr></thead>
        <tbody>
          {groups.map((g) => {
            const h = halves(g.tax);
            return (
              <tr key={g.cat}>
                <td style={billTd}>{CATEGORY_LABEL[g.cat].toUpperCase()}</td>
                <td style={{ ...billTd, ...billNum }}>{billAmount(g.taxable)}</td>
                <td style={{ ...billTd, ...billNum }}>{billAmount(h.cgst)}</td>
                <td style={{ ...billTd, ...billNum }}>{billAmount(h.sgst)}</td>
                <td style={{ ...billTd, ...billNum }}>{billAmount(g.amount)}</td>
              </tr>
            );
          })}
          {groups.length === 0 && <tr><td colSpan={5} style={{ ...billTd, textAlign: "center" }}>No charges on this bill</td></tr>}
        </tbody>
      </table>
    )}

    {/* ── Detailed: every line, by department → doctor → date, with a sub total.
        One table, so the column heads repeat at the top of each printed page
        (as on the reference bill) rather than over every department. ── */}
    {mode === "detailed" && groups.length > 0 && (
      <table style={billTable}>
        <thead>
          <tr>
            <th style={{ ...smallTh, width: 18 }}>SI</th>
            <th style={smallTh}>Description</th>
            {anySupply && <th style={smallTh}>Batch / Exp Date</th>}
            <th style={smallTh}>HSN/SAC</th>
            <th style={smallTh}>Ord Doc.</th>
            {anySupply && <th style={smallTh}>MFR</th>}
            {anySupply && <th style={smallTh}>UOM</th>}
            <th style={{ ...smallTh, ...billNum }}>Qty</th>
            <th style={{ ...smallTh, ...billNum }}>Amount</th>
            <th style={{ ...smallTh, ...billNum }}>Taxable Value</th>
            <th style={{ ...smallTh, ...billNum }}>CGST Amt/Rate</th>
            <th style={{ ...smallTh, ...billNum }}>SGST Amt/Rate</th>
            <th style={{ ...smallTh, ...billNum }}>Payable Total Amt</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.cat}>
              <tr><td colSpan={cols} style={{ ...smallTd, fontWeight: 700, paddingTop: 8 }}>{CATEGORY_LABEL[g.cat].toUpperCase()}</td></tr>
              {g.doctors.map((d) => (
                <Fragment key={`${g.cat}-${d.doctor}`}>
                  {d.doctor && <tr><td colSpan={cols} style={smallTd}><b>Doctor Name :</b> {d.doctor}</td></tr>}
                  {d.dates.map((dg) => (
                    <Fragment key={`${g.cat}-${d.doctor}-${dg.date}`}>
                      <tr><td colSpan={cols} style={{ ...smallTd, fontWeight: 700 }}>{dg.date === "-" ? "Undated" : formatDate(dg.date)}</td></tr>
                      {dg.rows.map((it: Line, i: number) => {
                        const taxable = n(it.totalPrice), lineTax = n(it.taxAmount);
                        const h = halves(lineTax);
                        const rate = n(it.taxPercent);
                        const neg = n(it.quantity) < 0;
                        return (
                          <tr key={it.invoiceItemId || `${dg.date}-${i}`} style={{ breakInside: "avoid" }}>
                            <td style={smallTd}>{i + 1}</td>
                            <td style={smallTd}>{it.description}</td>
                            {anySupply && <td style={smallTd}>{[it.batchNo, it.expiryDate ? formatDate(it.expiryDate) : null].filter(Boolean).join(" - ") || ""}</td>}
                            <td style={smallTd}>{it.hsnCode || ""}</td>
                            <td style={smallTd}>{it.orderingDoctor || ""}</td>
                            {anySupply && <td style={smallTd}>{it.manufacturer || ""}</td>}
                            {anySupply && <td style={smallTd}>{it.uom || ""}</td>}
                            <td style={{ ...smallTd, ...billNum }}>{neg ? `(${Math.abs(n(it.quantity))})` : it.quantity}</td>
                            <td style={{ ...smallTd, ...billNum }}>{billAmount(n(it.grossAmount) || taxable)}</td>
                            <td style={{ ...smallTd, ...billNum }}>{billAmount(taxable)}</td>
                            <td style={{ ...smallTd, ...billNum }}>{rate > 0 ? <>{billAmount(h.cgst)}<br />@{(rate / 2).toFixed(2)}%</> : ""}</td>
                            <td style={{ ...smallTd, ...billNum }}>{rate > 0 ? <>{billAmount(h.sgst)}<br />@{(rate / 2).toFixed(2)}%</> : ""}</td>
                            <td style={{ ...smallTd, ...billNum }}>{billAmount(taxable + lineTax)}</td>
                          </tr>
                        );
                      })}
                    </Fragment>
                  ))}
                </Fragment>
              ))}
              {(() => {
                const h = halves(g.tax);
                const sub = { ...billSubTd, ...billNum, fontSize: 9.5 };
                return (
                  <tr style={{ breakInside: "avoid" }}>
                    <td colSpan={cols - 5} style={{ ...billSubTd, fontSize: 9.5, textAlign: "right" }}>Sub Total :</td>
                    <td style={sub}>{billAmount(g.taxable)}</td>
                    <td style={sub}>{billAmount(g.taxable)}</td>
                    <td style={sub}>{billAmount(h.cgst)}</td>
                    <td style={sub}>{billAmount(h.sgst)}</td>
                    <td style={sub}>{billAmount(g.amount)}</td>
                  </tr>
                );
              })()}
              {/* The pharmacy section closes with the dispensing pharmacist, as on the reference. */}
              {g.cat === "PHARMACY" && (
                <tr><td colSpan={cols} style={{ padding: 0 }}><PharmacistBox hospital={hosp} /></td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    )}

    {/* ── Grand total, tax breakup, payments and balance ── */}
    <div style={{ breakInside: "avoid", marginTop: 10 }}>
      {dep && n(dep.available) > 0.005 && (
        <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 6 }}>Deposit Available : {billAmount(dep.available)}</div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
        <div>{tax > 0.005 && <TaxBreakup cgst={cgst} sgst={sgst} igst={igst} />}</div>
        <table style={{ ...billTable, width: 320 }}>
          <tbody>
            <tr><td style={billTd}>Amount Before Tax :</td><td style={{ ...billTd, ...billNum }}>{billAmount(grossBeforeTax)}</td></tr>
            {n(inv.discountAmount) > 0 && (
              <tr><td style={billTd}>Less Discount :</td><td style={{ ...billTd, ...billNum }}>{billAmount(inv.discountAmount)}</td></tr>
            )}
            {n(inv.discountAmount) > 0 && discountNote(inv) && (
              <tr><td colSpan={2} style={{ ...billTd, fontSize: 9.5, textAlign: "right" }}>{discountNote(inv)}</td></tr>
            )}
            <tr><td style={billTd}>Total Tax Amount :</td><td style={{ ...billTd, ...billNum }}>{billAmount(tax)}</td></tr>
            {Math.abs(n(inv.roundOff)) >= 0.005 && (
              <tr><td style={billTd}>Rounded Off Value :</td><td style={{ ...billTd, ...billNum }}>{billAmount(inv.roundOff)}</td></tr>
            )}
            <tr><td style={billSubTd}>Grand Total :</td><td style={{ ...billSubTd, ...billNum }}>{billAmount(inv.netAmount)}</td></tr>
            {fromDeposit > 0.005 && <tr><td style={billTd}>LESS Advance Adjusted :</td><td style={{ ...billTd, ...billNum }}>{billAmount(fromDeposit)}</td></tr>}
            {byInsurer > 0.005 && <tr><td style={billTd}>LESS {insurerName ? `Paid by ${insurerName}` : "Insurer Payment"} :</td><td style={{ ...billTd, ...billNum }}>{billAmount(byInsurer)}</td></tr>}
            <tr><td style={billTd}>LESS Payment :</td><td style={{ ...billTd, ...billNum }}>{billAmount(atDesk)}</td></tr>
            {totalRefunded > 0 && <tr><td style={billTd}>ADD Refunded :</td><td style={{ ...billTd, ...billNum }}>{billAmount(totalRefunded)}</td></tr>}
            <tr><td style={billSubTd}>Balance Payable / (Refundable) :</td><td style={{ ...billSubTd, ...billNum }}>{billAmount(balance)}</td></tr>
          </tbody>
        </table>
      </div>
      {n(inv.netAmount) > 0.005 && (
        <div style={{ marginTop: 8, fontSize: 10.5 }}><b>Amount in words :</b> {amountInWords(n(inv.netAmount))}</div>
      )}
      {tax > 0.005 && <div style={{ marginTop: 6, fontSize: 9.5, fontStyle: "italic" }}>* CGST, SGST, IGST values include cess where applicable.</div>}
      {hasMedicines && mode === "summary" && <PharmacistBox hospital={hosp} />}

      <BillFooter endOfStatement />
    </div>
    </div>
  );
}

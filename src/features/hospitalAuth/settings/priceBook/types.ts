/** Shapes the Price Book reads (Schedule of Charges, bed tariffs, payers). */

export type Category = { chargeCategoryId: string; categoryName: string; isActive: boolean; parentId?: string | null; defaultTaxPercent?: string | number | null; _count?: { items: number } };

export type Item = {
  chargeItemId: string; itemName: string; price: number | string; taxPercent: number | string; isActive: boolean; itemType?: string;
  priceAtBilling?: boolean; ipdPrice?: number | string | null; ipdPriceAtBilling?: boolean;
  /** Group price per room class (in-patients). */
  roomPrices?: { roomClassId: string; price: number | string }[];
  /** A branch's own price; roomClassId "" = its base. */
  branchPrices?: { branchId: string; roomClassId: string; price: number | string }[];
  /** Insurer / TPA rate list prices; roomClassId "" = any room. */
  listPrices?: { rateListId: string; roomClassId: string; price: number | string }[];
};

export type Branch = { branchId: string; branchName: string; status?: string };
export type RoomClass = { roomClassId: string; name: string; isActive: boolean };
export type RateList = { rateListId: string; name: string };
export type Payer = { payerId: string; payerName: string; rateListId?: string | null };

/** What the user changed on one row of the main table (strings as typed; "" = cleared). */
export type Edit = { price?: string; ipd?: string; tax?: string };

export const ROOM_RENT_ID = "__ROOM_RENT__";

export const num = (v: unknown) => Number(v ?? 0);
/** A stored amount as the text shown in a price box ("" when none). */
export const shown = (v: unknown) => (v == null || v === "" ? "" : String(Number(v)));
/** A typed price is valid when empty (= follow the normal price) or a non-negative number. */
export const validPrice = (v: string) => v === "" || (Number.isFinite(Number(v)) && Number(v) >= 0);

/** Table heading style shared by the Price Book lists. */
export const HEAD = { fontWeight: 600, color: "text.secondary", fontSize: 12.5, textTransform: "uppercase", letterSpacing: 0.4, whiteSpace: "nowrap" } as const;

/** Price Book lists that are not Schedule of Charges categories (used in ?view= links). */
export const PRICE_BOOK_VIEW = { roomRent: ROOM_RENT_ID, doctors: "__DOCTORS__", medicines: "__MEDICINES__", vaccines: "__VACCINES__", rateCards: "__RATE_CARDS__" } as const;

/** A list's rows scroll inside the panel; the column titles stay on top (with a stickyHeader table). */
export const SCROLL_AREA = { flex: 1, minHeight: 0, overflow: "auto", border: 0, borderRadius: 0, boxShadow: "none" } as const;

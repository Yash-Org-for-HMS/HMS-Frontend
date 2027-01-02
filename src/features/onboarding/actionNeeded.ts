/**
 * Which tenants need a human to act, and how many DISTINCT ones.
 *
 * Extracted so the rule can be tested rather than eyeballed: the buckets are
 * NOT disjoint - a tenant can be suspended and have an incomplete profile, so
 * summing their lengths double-counts.
 */

export interface HospitalLike {
  hospitalId: string;
  status: string;
  /** Computed server-side from unpaid subscription invoices. */
  subscriptionState?: string;
  officialPhone?: string | null;
  addressLine1?: string | null;
  registrationNumber?: string | null;
}

export interface ActionBuckets<H extends HospitalLike> {
  suspended: H[];
  overdue: H[];
  incomplete: H[];
  /** Distinct tenants across the buckets - NOT the sum of their lengths. Zero means nothing to do. */
  total: number;
}

export function actionBuckets<H extends HospitalLike>(hospitals: H[]): ActionBuckets<H> {
  // The DB status column is flipped lazily (at the tenant admin's next login),
  // so subscriptionState is the truthful signal for a tenant already past its
  // grace window.
  const suspended = hospitals.filter((h) => h.status === "suspended" || h.subscriptionState === "suspended");
  const overdue = hospitals.filter((h) => h.subscriptionState === "overdue" && h.status !== "suspended");
  const incomplete = hospitals.filter(
    (h) => h.status === "active" && (!h.officialPhone || !h.addressLine1 || !h.registrationNumber),
  );

  // Distinct, because the buckets overlap by design.
  const total = new Set([...suspended, ...overdue, ...incomplete].map((h) => h.hospitalId)).size;
  return { suspended, overdue, incomplete, total };
}

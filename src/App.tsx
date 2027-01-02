import { lazy, Suspense, type ComponentType } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";

// ── Eager: app shell + auth entry ───────────────────────────────────────────
// Kept in the initial bundle so the login screen and the authenticated shell
// (layouts/guards) render instantly. Everything else is lazy-loaded per route.
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { HospitalProtectedRoute } from "@/components/HospitalProtectedRoute";
import { AuthProvider } from "@/providers/AuthContext";
import { HospitalAuthProvider } from "@/providers/HospitalAuthContext";
// Layouts are lazy: only one realm's shell is ever used per session, and
// deferring them keeps their deps (e.g. socket.io in DoctorLayout) out of the
// login-critical first paint. Each is rendered via el() so it gets a Suspense
// boundary + the standard PageSkeleton fallback.
const AdminLayout = lazy(() => import("@/layouts/AdminLayout"));
const HospitalLayout = lazy(() => import("@/layouts/HospitalLayout"));
const ReceptionLayout = lazy(() => import("@/layouts/ReceptionLayout"));
const NurseLayout = lazy(() => import("@/layouts/NurseLayout"));
const DoctorLayout = lazy(() => import("@/layouts/DoctorLayout"));
const LabLayout = lazy(() => import("@/layouts/LabLayout"));
const PharmacyLayout = lazy(() => import("@/layouts/PharmacyLayout"));
const HousekeepingLayout = lazy(() => import("@/layouts/HousekeepingLayout"));
const StoreLayout = lazy(() => import("@/layouts/StoreLayout"));
import AdminCommandPalette from "@/components/AdminCommandPalette";
import PageSkeleton from "@/components/PageSkeleton";
import ModuleGate from "@/components/ModuleGate";
import Login from "@/features/Login";
import HospitalLogin from "@/features/hospitalAuth/HospitalLogin";

// ── Lazy: every route page becomes its own on-demand chunk ───────────────────
// Declared at module scope (NOT inside render) so React.lazy is created once.
// Super Admin
const Dashboard = lazy(() => import("@/features/Dashboard"));
const PlansList = lazy(() => import("@/features/plans/PlansList"));
const HospitalServersPage = lazy(() => import("@/features/superAdmins/hospitalServers/HospitalServersPage"));
const PlanForm = lazy(() => import("@/features/plans/PlanForm"));
const SubscriptionBilling = lazy(() => import("@/features/subscriptionBilling/SubscriptionBilling"));
const SubscriptionInvoicePrint = lazy(() => import("@/features/subscriptionBilling/SubscriptionInvoicePrint"));
const LeadsList = lazy(() => import("@/features/leads/LeadsList"));
const LeadForm = lazy(() => import("@/features/leads/LeadForm"));
const TrialsList = lazy(() => import("@/features/trials/TrialsList"));
const TrialForm = lazy(() => import("@/features/trials/TrialForm"));
const HospitalsList = lazy(() => import("@/features/hospitals/HospitalsList"));
const HospitalForm = lazy(() => import("@/features/hospitals/HospitalForm"));
const HospitalOverview = lazy(() => import("@/features/superAdmins/HospitalOverview"));
const HospitalModules = lazy(() => import("@/features/hospitals/HospitalModules"));
const OnboardingList = lazy(() => import("@/features/onboarding/OnboardingList"));
const OnboardingForm = lazy(() => import("@/features/onboarding/OnboardingForm"));
const SuperAdminsList = lazy(() => import("@/features/superAdmins/SuperAdminsList"));
const SuperAdminForm = lazy(() => import("@/features/superAdmins/SuperAdminForm"));
const RolesList = lazy(() => import("@/features/rbac/RolesList"));
const NotFound = lazy(() => import("@/components/NotFound"));
const UsersList = lazy(() => import("@/features/rbac/UsersList"));
const UserForm = lazy(() => import("@/features/rbac/UserForm"));
const AuditLogsList = lazy(() => import("@/features/auditLogs/AuditLogsList"));
const AdminReports = lazy(() => import("@/features/reports/AdminReports"));

// Hospital Admin
const HospitalChangePassword = lazy(() => import("@/features/hospitalAuth/HospitalChangePassword"));
const HospitalDashboard = lazy(() => import("@/features/hospitalAuth/HospitalDashboard"));
const HospitalProfile = lazy(() => import("@/features/hospitalAuth/HospitalProfile"));
const HospitalSettings = lazy(() => import("@/features/hospitalAuth/HospitalSettings"));
const BranchesPage = lazy(() => import("@/features/hospitalAuth/branches/BranchesPage"));
const ModuleAccess = lazy(() => import("@/features/hospitalAuth/settings/ModuleAccess"));
const BranchSettingsPage = lazy(() => import("@/features/hospitalAuth/branches/BranchSettingsPage"));
const MySubscription = lazy(() => import("@/features/hospitalAuth/MySubscription"));
const DepartmentsList = lazy(() => import("@/features/hospitalAuth/departments/DepartmentsList"));
const DepartmentForm = lazy(() => import("@/features/hospitalAuth/departments/DepartmentForm"));
const HospitalUsersList = lazy(() => import("@/features/hospitalAuth/users/UsersList"));
const HospitalUserForm = lazy(() => import("@/features/hospitalAuth/users/UserForm"));
const StaffDirectory = lazy(() => import("@/features/hospitalAuth/staff/StaffDirectory"));
const Organogram = lazy(() => import("@/features/hospitalAuth/staff/Organogram"));
const MyTeam = lazy(() => import("@/features/hospitalAuth/staff/MyTeam"));
const SetupImport = lazy(() => import("@/features/hospitalAuth/settings/SetupImport"));
const SetupCenter = lazy(() => import("@/features/hospitalAuth/settings/setup/SetupCenter"));
const DoctorsList = lazy(() => import("@/features/hospitalAuth/doctors/DoctorsList"));
const DoctorForm = lazy(() => import("@/features/hospitalAuth/doctors/DoctorForm"));
const DoctorSchedule = lazy(() => import("@/features/hospitalAuth/doctors/DoctorSchedule"));
const DoctorLeaves = lazy(() => import("@/features/hospitalAuth/doctors/DoctorLeaves"));
const LookupManager = lazy(() => import("@/features/hospitalAuth/settings/LookupManager"));
const FacilitySetup = lazy(() => import("@/features/hospitalAuth/settings/FacilitySetup"));
const WardChartSettings = lazy(() => import("@/features/hospitalAuth/settings/WardChartSettings"));
const TreatmentChart = lazy(() => import("@/features/ipd/TreatmentChart"));
const VaccineCatalog = lazy(() => import("@/features/hospitalAuth/settings/VaccineCatalog"));
const StoreRoomPage = lazy(() => import("@/features/storeRoom/StoreRoomPage"));
const StoreRequestsPage = lazy(() => import("@/features/storeRoom/StoreRequestsPage"));
const ScheduleOfCharges = lazy(() => import("@/features/hospitalAuth/settings/ScheduleOfCharges"));
const PriceBook = lazy(() => import("@/features/hospitalAuth/settings/PriceBook"));
const FormTemplatesList = lazy(() => import("@/features/hospitalAuth/formBuilder/FormTemplatesList"));
const RefundApprovals = lazy(() => import("@/features/billing/RefundApprovals"));
const StockWriteOffApprovals = lazy(() => import("@/features/pharmacy/StockWriteOffApprovals"));
const FormBuilder = lazy(() => import("@/features/hospitalAuth/formBuilder/FormBuilder"));
const AuditLogs = lazy(() => import("@/features/hospitalAuth/settings/AuditLogs"));
const FinancialDashboard = lazy(() => import("@/features/billing/FinancialDashboard"));
const GstReport = lazy(() => import("@/features/billing/GstReport"));
const GstPage = lazy(() => import("@/features/billing/GstPage"));

// Reception
const ReceptionDashboard = lazy(() => import("@/features/reception/ReceptionDashboard"));
const PatientsList = lazy(() => import("@/features/reception/PatientsList"));
const PatientForm = lazy(() => import("@/features/reception/PatientForm"));
const PatientProfile = lazy(() => import("@/features/reception/PatientProfile"));
const AppointmentsList = lazy(() => import("@/features/reception/AppointmentsList"));
const AppointmentCalendar = lazy(() => import("@/features/reception/AppointmentCalendar"));
const AppointmentForm = lazy(() => import("@/features/reception/AppointmentForm"));
const DoctorAvailability = lazy(() => import("@/features/reception/DoctorAvailability"));
const DepartmentDirectory = lazy(() => import("@/features/reception/DepartmentDirectory"));
const ReferralsList = lazy(() => import("@/features/reception/ReferralsList"));
const Reports = lazy(() => import("@/features/reception/ReportsHub"));
const Admissions = lazy(() => import("@/features/ipd/Admissions"));
const BedBoard = lazy(() => import("@/features/ipd/BedBoard"));
const BedReservations = lazy(() => import("@/features/ipd/BedReservations"));
const TheatreBoard = lazy(() => import("@/features/ipd/TheatreBoard"));
const OtSchedule = lazy(() => import("@/features/ipd/OtSchedule"));
const OtCaseRecord = lazy(() => import("@/features/ipd/OtCaseRecord"));
const OtCaseBilling = lazy(() => import("@/features/ipd/OtCaseBilling"));
const OtBillPrint = lazy(() => import("@/features/ipd/OtBillPrint"));
const QueueDashboard = lazy(() => import("@/features/reception/QueueDashboard"));
const AbhaTokensPage = lazy(() => import("@/features/reception/abha/AbhaTokensPage"));
const Billing = lazy(() => import("@/features/billing/Billing"));
const NotificationsLog = lazy(() => import("@/features/reception/NotificationsLog"));
const Announcements = lazy(() => import("@/features/announcements/Announcements"));
const AnnouncementsAdmin = lazy(() => import("@/features/announcements/AnnouncementsAdmin"));
const PlatformMasters = lazy(() => import("@/features/platformMasters/PlatformMasters"));
const PlatformMessaging = lazy(() => import("@/features/messaging/PlatformMessaging"));
const PaymentGatewaySettings = lazy(() => import("@/features/paymentGateway/PaymentGatewaySettings"));
const ClaimsList = lazy(() => import("@/features/claims/ClaimsList"));
const InsurancePayersPage = lazy(() => import("@/features/claims/InsurancePayersPage"));
const ClaimForm = lazy(() => import("@/features/claims/ClaimForm"));
const ClaimDetail = lazy(() => import("@/features/claims/ClaimDetail"));
const ClaimReports = lazy(() => import("@/features/claims/ClaimReports"));
const FrontDeskConsole = lazy(() => import("@/features/reception/FrontDeskConsole"));

// Nurse
const NurseDashboard = lazy(() => import("@/features/nurse/NurseDashboard"));
const NurseQueue = lazy(() => import("@/features/nurse/NurseQueue"));
const NurseReports = lazy(() => import("@/features/nurse/NurseReports"));
const NurseWard = lazy(() => import("@/features/nurse/NurseWard"));
const NurseImmunisations = lazy(() => import("@/features/nurse/NurseImmunisations"));
const NursePostings = lazy(() => import("@/features/nurse/NursePostings"));
const DutyRoster = lazy(() => import("@/features/nurse/DutyRoster"));
const MyDuties = lazy(() => import("@/features/nurse/MyDuties"));
const WardIndents = lazy(() => import("@/features/wardIndents/WardIndents"));
// Medical Records' registers and the printed certificate.
const MedicalRecords = lazy(() => import("@/features/mrd/MedicalRecords"));
const PrintCertificate = lazy(() => import("@/features/mrd/PrintCertificate"));
// The home screens of the workbook's roles (backend modules/roleHome).
const DeskHome = lazy(() => import("@/features/roleHome/DeskHome"));
const WardsHome = lazy(() => import("@/features/roleHome/WardsHome"));
const WardRound = lazy(() => import("@/features/roleHome/WardRound"));
const PrintDischargeSummary = lazy(() => import("@/features/ipd/PrintDischargeSummary"));
const PrintDepositReceipt = lazy(() => import("@/features/ipd/PrintDepositReceipt"));
// A resident's notes and orders, co-signed by the consultant (backend wardRound).
const CosignPage = lazy(() => import("@/features/wardRound/CosignPage"));
const CertificatesToSign = lazy(() => import("@/features/doctor/CertificatesToSign"));

// Doctor
const DoctorDashboard = lazy(() => import("@/features/doctor/DoctorDashboard"));
const DoctorQueue = lazy(() => import("@/features/doctor/DoctorQueue"));
const DoctorMySchedule = lazy(() => import("@/features/doctor/MySchedule"));
const ConsultationWorkspace = lazy(() => import("@/features/doctor/ConsultationWorkspace"));
const DoctorPatients = lazy(() => import("@/features/doctor/DoctorPatients"));
const DoctorPatientProfile = lazy(() => import("@/features/doctor/DoctorPatientProfile"));
const DoctorResults = lazy(() => import("@/features/doctor/DoctorResults"));
const DoctorReports = lazy(() => import("@/features/doctor/DoctorReports"));
const DoctorMyLeaves = lazy(() => import("@/features/doctor/MyLeaves"));

// Lab
const LabDashboard = lazy(() => import("@/features/lab/LabDashboard"));
const LabOrdersQueue = lazy(() => import("@/features/lab/LabOrdersQueue"));
const UpdateLabOrder = lazy(() => import("@/features/lab/UpdateLabOrder"));
const RadiologyOrdersQueue = lazy(() => import("@/features/lab/RadiologyOrdersQueue"));
const LabTestCatalog = lazy(() => import("@/features/lab/LabTestCatalog"));
const PrintLabReport = lazy(() => import("@/features/lab/PrintLabReport"));
const PrintIpBill = lazy(() => import("@/features/billing/PrintIpBill"));
const PrintInterimBill = lazy(() => import("@/features/ipd/PrintInterimBill"));
const PrintConsentForm = lazy(() => import("@/features/reception/PrintConsentForm"));
const RadiologyCatalog = lazy(() => import("@/features/lab/RadiologyCatalog"));
const LabPatients = lazy(() => import("@/features/lab/LabPatients"));
const RadiologyPatients = lazy(() => import("@/features/lab/RadiologyPatients"));
const PharmacyPatients = lazy(() => import("@/features/pharmacy/PharmacyPatients"));
const LabReports = lazy(() => import("@/features/lab/LabReports"));
const LabBilling = lazy(() => import("@/features/lab/LabBilling"));

// Pharmacy
const PharmacyDashboard = lazy(() => import("@/features/pharmacy/PharmacyDashboard"));
const MedicineCatalog = lazy(() => import("@/features/pharmacy/MedicineCatalog"));
const SupplierDirectory = lazy(() => import("@/features/pharmacy/SupplierDirectory"));
const InventoryManagement = lazy(() => import("@/features/pharmacy/InventoryManagement"));
const DispensaryPOS = lazy(() => import("@/features/pharmacy/DispensaryPOS"));
const PharmacyReports = lazy(() => import("@/features/pharmacy/PharmacyReports"));
const IpdMedicationRequests = lazy(() => import("@/features/pharmacy/IpdMedicationRequests"));
// Shared between the pharmacy and nurse shells: the store issues, the ward
// holds and returns, and both need to be looking at the same numbers.
const WardStock = lazy(() => import("@/features/pharmacy/WardStock"));

// Wrap a lazy page in a Suspense boundary with the skeleton fallback. The
// boundary sits at the page-content level (inside each layout's <Outlet/>), so
// only the content area shows the skeleton while its chunk loads - the
// surrounding layout/sidebar stays rendered. `C` is a stable module-scope lazy
// component, so this only builds an element (no React.lazy re-creation).
//
// Keyed per page: React Router runs navigation as a transition, and a
// transition never swaps an already-visible boundary for its fallback. Unkeyed,
// every page shared one boundary, so on a slow network the old page just sat
// there until the next chunk arrived and sidebar clicks looked dead.
const pageKeys = new WeakMap<ComponentType<any>, string>();
let nextPageKey = 0;
const pageKey = (C: ComponentType<any>) => {
  let k = pageKeys.get(C);
  if (!k) { k = `page-${nextPageKey++}`; pageKeys.set(C, k); }
  return k;
};

const el = (C: ComponentType<any>) => (
  <Suspense key={pageKey(C)} fallback={<PageSkeleton />}>
    <C />
  </Suspense>
);

// Like el(), but passes props - used to reuse a page under a different shell
// (e.g. the admin oversight routes render reception pages with basePath="/hospital").
const elp = (C: ComponentType<any>, props: Record<string, unknown>) => (
  <Suspense key={pageKey(C)} fallback={<PageSkeleton />}>
    <C {...props} />
  </Suspense>
);

// Like el(), but shows the "upgrade to unlock" upsell when the hospital's plan
// doesn't include `module` - so plan-gated pages advertise the feature instead
// of 404ing or 403ing.
const elGated = (C: ComponentType<any>, module: string, feature?: string, props: Record<string, unknown> = {}) => (
  <ModuleGate module={module} feature={feature}>
    <Suspense key={pageKey(C)} fallback={<PageSkeleton />}>
      <C {...props} />
    </Suspense>
  </ModuleGate>
);

/**
 * Top-level paths owned by the super-admin <Routes> tree above. The two trees
 * render as siblings, so both evaluate on every navigation: the hospital tree's
 * "*" fallback matches super-admin paths too, and would render NotFound
 * underneath the real page. Anything genuinely unrouted (a typo, a dead link)
 * is in neither list and still reaches NotFound.
 */
const ADMIN_SEGMENTS = new Set([
  "login", "plans", "subscription-billing", "leads", "trials", "hospitals",
  "onboarding", "super-admins", "rbac", "reports", "audit-logs", "announcements",
  "platform-messaging", "payment-gateway", "master-data", "server-releases", "hospital-servers",
]);

function AdminOwnedFallback() {
  const { pathname } = useLocation();
  const seg = pathname.split("/")[1] ?? "";
  if (pathname === "/" || ADMIN_SEGMENTS.has(seg)) return null;
  return el(NotFound);
}

function App() {
  return (
    <>
    <AuthProvider>
      <AdminCommandPalette />
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route element={<ProtectedRoute />}>
          <Route element={el(AdminLayout)}>
            <Route path="/announcements" element={el(AnnouncementsAdmin)} />
            <Route path="/platform-messaging" element={el(PlatformMessaging)} />
            <Route path="/payment-gateway" element={el(PaymentGatewaySettings)} />
            <Route path="/" element={el(Dashboard)} />
            <Route path="/master-data" element={el(PlatformMasters)} />
            <Route path="/plans" element={el(PlansList)} />
            <Route path="/hospital-servers" element={el(HospitalServersPage)} />
            {/* The page was called Server releases at first; old links land on its Releases tab. */}
            <Route path="/server-releases" element={<Navigate to="/hospital-servers?tab=releases" replace />} />
            <Route path="/plans/new" element={el(PlanForm)} />
            <Route path="/plans/:id/edit" element={el(PlanForm)} />
            <Route path="/subscription-billing" element={el(SubscriptionBilling)} />
            {/* Feature Flags routes removed - page hidden (see AdminLayout note). */}
            <Route path="/leads" element={el(LeadsList)} />
            <Route path="/leads/new" element={el(LeadForm)} />
            <Route path="/leads/:id/edit" element={el(LeadForm)} />
            <Route path="/trials" element={el(TrialsList)} />
            <Route path="/trials/new" element={el(TrialForm)} />
            <Route path="/hospitals" element={el(HospitalsList)} />
            <Route path="/hospitals/new" element={el(HospitalForm)} />
            <Route path="/hospitals/:id/edit" element={el(HospitalForm)} />
            <Route path="/hospitals/:id/overview" element={el(HospitalOverview)} />
            <Route path="/hospitals/:id/modules" element={el(HospitalModules)} />
            <Route path="/onboarding" element={el(OnboardingList)} />
            <Route path="/onboarding/:id/edit" element={el(OnboardingForm)} />
            <Route path="/super-admins" element={el(SuperAdminsList)} />
            <Route path="/super-admins/new" element={el(SuperAdminForm)} />
            <Route path="/super-admins/:id/edit" element={el(SuperAdminForm)} />
            <Route path="/rbac/roles" element={el(RolesList)} />
            {/* Role authoring is gone. These URLs may still be bookmarked, and
                the router has no catch-all - an unmatched path renders a blank
                page - so send them to the read-only list rather than nowhere. */}
            <Route path="/rbac/roles/new" element={<Navigate to="/rbac/roles" replace />} />
            <Route path="/rbac/roles/:id/edit" element={<Navigate to="/rbac/roles" replace />} />
            <Route path="/rbac/users" element={el(UsersList)} />
            <Route path="/rbac/users/add" element={el(UserForm)} />
            <Route path="/rbac/users/edit/:id" element={el(UserForm)} />

            <Route path="/reports" element={el(AdminReports)} />
            <Route path="/audit-logs" element={el(AuditLogsList)} />
          </Route>
          {/* Full-page printable subscription invoice (no admin shell). */}
          <Route path="/subscription-billing/invoices/:id/print" element={el(SubscriptionInvoicePrint)} />
        </Route>
      </Routes>
    </AuthProvider>

    <HospitalAuthProvider>
      <Routes>
        <Route path="/hospital/login" element={<HospitalLogin />} />
        <Route path="/hospital/change-password" element={el(HospitalChangePassword)} />

        <Route element={<HospitalProtectedRoute panel="hospital" />}>
          <Route element={el(HospitalLayout)}>
            <Route path="/hospital/announcements" element={el(Announcements)} />
            <Route path="/hospital/my-team" element={el(MyTeam)} />
            <Route path="/hospital/dashboard" element={el(HospitalDashboard)} />
            <Route path="/hospital/profile" element={el(HospitalProfile)} />
            <Route path="/hospital/settings" element={el(HospitalSettings)} />
            <Route path="/hospital/branches" element={el(BranchesPage)} />
            <Route path="/hospital/branch-settings" element={el(BranchSettingsPage)} />
            <Route path="/hospital/subscription" element={el(MySubscription)} />
            <Route path="/hospital/departments" element={el(DepartmentsList)} />
            <Route path="/hospital/departments/new" element={el(DepartmentForm)} />
            <Route path="/hospital/departments/:id/edit" element={el(DepartmentForm)} />
            <Route path="/hospital/users" element={el(HospitalUsersList)} />
            <Route path="/hospital/staff" element={el(StaffDirectory)} />
            <Route path="/hospital/organogram" element={el(Organogram)} />
            {/* Role Management and the Permission Matrix are removed. Staff &
                Users is where a role is actually assigned, so it is the honest
                destination for anyone who still has these bookmarked. */}
            <Route path="/hospital/roles" element={<Navigate to="/hospital/users" replace />} />
            <Route path="/hospital/roles/new" element={<Navigate to="/hospital/users" replace />} />
            <Route path="/hospital/roles/:id/edit" element={<Navigate to="/hospital/users" replace />} />
            <Route path="/hospital/permissions-matrix" element={<Navigate to="/hospital/users" replace />} />
            {/* People are added in one place, the Staff Directory (with a login if they need one). */}
            <Route path="/hospital/users/new" element={<Navigate to="/hospital/staff?add=login" replace />} />
            <Route path="/hospital/users/:id/edit" element={el(HospitalUserForm)} />
            <Route path="/hospital/financials" element={elGated(FinancialDashboard, "Billing", "Financial Analytics")} />
            <Route path="/hospital/gst-report" element={elGated(GstReport, "Billing", "GST Report")} />
            <Route path="/hospital/refund-approvals" element={elGated(RefundApprovals, "Billing", "Refund Approvals")} />
            <Route path="/hospital/stock-write-offs" element={elGated(StockWriteOffApprovals, "IPD", "Stock write-offs")} />
            <Route path="/hospital/reports" element={el(Reports)} />
            {/* The Reports hub NOW carries both of these, as a "Nursing" and an
                "Insurance" group - the arrangement lab and pharmacy already had,
                where the panel keeps its own screen and the hub re-presents the
                same definitions. They were kept out of it originally because each
                is a self-contained page with its own navigation; the hub folds
                their items in rather than nesting their nav, which was the part
                that did not fit.

                These routes stay so existing links keep working, and because the
                nurse panel has no hub and reaches /nurse/reports directly. They
                are no longer in the admin sidebar.

                Still ungated, for the reasons that have not changed: there is no
                "Claims" module - the list is OPD, Doctor, IPD, Laboratory,
                Pharmacy, Billing - so gating on one would lock the page for good.
                And nursing reports are mostly vitals, which a hospital without
                IPD still records; the Ward & Beds group hides itself when IPD is
                off, which is the right granularity and is what the hub reuses. */}
            {/* The list, not just its reports. The admin dashboard's attention
                list points at queried and ageing claims - chasing a payer is an
                administrator's job - and until now the only claims page on this
                side was the report, so there was nowhere for those rows to go.
                Ungated for the same reason the report is. */}
            <Route path="/hospital/claims" element={el(ClaimsList)} />
            {/* `reports` before `:id`, matching the reception routes. Router
                ranking would pick the static segment either way; the order is
                for whoever reads it next. */}
            <Route path="/hospital/claims/reports" element={<Navigate to="/hospital/reports" replace />} />
            <Route path="/hospital/claims/:id" element={el(ClaimDetail)} />
            <Route path="/hospital/nurse-reports" element={<Navigate to="/hospital/reports" replace />} />
            <Route path="/hospital/module-access" element={el(ModuleAccess)} />
            <Route path="/hospital/setup-import" element={el(SetupImport)} />
            <Route path="/hospital/setup-center" element={el(SetupCenter)} />
            <Route path="/hospital/doctors" element={el(DoctorsList)} />

            {/* One place to add a person: the Staff Directory, preset as a doctor. */}
            <Route path="/hospital/doctors/new" element={<Navigate to="/hospital/staff?add=doctor" replace />} />
            <Route path="/hospital/doctors/:id/edit" element={el(DoctorForm)} />
            <Route path="/hospital/doctors/:id/schedule" element={el(DoctorSchedule)} />
            <Route path="/hospital/doctors/:id/leaves" element={el(DoctorLeaves)} />
            <Route path="/hospital/lookups" element={el(LookupManager)} />
            <Route path="/hospital/facility-setup" element={elGated(FacilitySetup, "IPD", "Ward & Bed Setup")} />
            <Route path="/hospital/theatres" element={elGated(TheatreBoard, "IPD", "Operating Theatres", { manage: true })} />
            <Route path="/hospital/ward-chart" element={elGated(WardChartSettings, "IPD", "Ward Chart Settings")} />
            <Route path="/hospital/vaccines" element={el(VaccineCatalog)} />
            <Route path="/hospital/insurance" element={el(InsurancePayersPage)} />
            <Route path="/hospital/store-room" element={el(StoreRoomPage)} />
            <Route path="/hospital/soc" element={el(ScheduleOfCharges)} />
            <Route path="/hospital/price-book" element={el(PriceBook)} />
            <Route path="/hospital/gst" element={el(GstPage)} />
            <Route path="/hospital/medicines" element={elGated(MedicineCatalog, "Pharmacy", "Medicine Catalog")} />
            <Route path="/hospital/form-builder" element={el(FormTemplatesList)} />
            <Route path="/hospital/form-builder/new" element={el(FormBuilder)} />
            <Route path="/hospital/form-builder/:id/edit" element={el(FormBuilder)} />
            <Route path="/hospital/audit-logs" element={el(AuditLogs)} />

            {/* ── Admin oversight (read-only windows into hospital-wide activity) ──
                Reuse the existing operational pages inside the admin shell. The
                backend already serves H_ADMIN org-wide data for all of these. */}
            <Route path="/hospital/patients" element={elp(PatientsList, { basePath: "/hospital", readOnly: true })} />
            <Route path="/hospital/patients/:id" element={elp(PatientProfile, { readOnly: true })} />
            <Route path="/hospital/appointments" element={elp(AppointmentsList, { readOnly: true })} />
            <Route path="/hospital/queue" element={elp(QueueDashboard, { readOnly: true })} />
            <Route path="/hospital/ipd/admissions" element={elGated(Admissions, "IPD", "Admissions", { readOnly: true })} />
            <Route path="/hospital/ipd/beds" element={elGated(BedBoard, "IPD", "Bed Board", { readOnly: true })} />
            <Route path="/hospital/ipd/ot-schedule" element={elGated(OtSchedule, "IPD", "Operating List", { readOnly: true })} />
            <Route path="/hospital/ipd/ot-cases/:id" element={elGated(OtCaseRecord, "IPD", "Operative Record")} />
            <Route path="/hospital/ipd/ot-reports" element={<Navigate to="/hospital/reports" replace />} />
            <Route path="/hospital/billing" element={elGated(Billing, "Billing", "Billing Overview", { readOnly: true })} />
            {/* Add more hospital routes here as they are built */}
          </Route>
          {/* Full-page printables, rendered outside the layout shell. */}
          <Route path="/hospital/ipd/ot-cases/:id/bill/print" element={el(OtBillPrint)} />
          <Route path="/hospital/subscription/invoices/:id/print" element={elp(SubscriptionInvoicePrint, { source: "hospital" })} />
        </Route>

        {/* ── Reception Panel Routes ─────────────────────── */}
        <Route element={<HospitalProtectedRoute panel="reception" />}>
          <Route element={el(ReceptionLayout)}>
            <Route path="/reception/announcements" element={el(Announcements)} />
            <Route path="/reception/my-team" element={el(MyTeam)} />
            <Route path="/reception/dashboard" element={el(ReceptionDashboard)} />
            <Route path="/reception/desk" element={el(DeskHome)} />
            <Route path="/reception/console" element={el(FrontDeskConsole)} />
            {/* ── Module 2: Patient Registration ── */}
            <Route path="/reception/patients" element={el(PatientsList)} />
            <Route path="/reception/patients/new" element={el(PatientForm)} />
            <Route path="/reception/patients/:id" element={el(PatientProfile)} />
            <Route path="/reception/patients/:id/edit" element={el(PatientForm)} />

            <Route path="/reception/appointments" element={el(AppointmentsList)} />
            <Route path="/reception/appointments/calendar" element={el(AppointmentCalendar)} />
            <Route path="/reception/appointments/new" element={el(AppointmentForm)} />
            <Route path="/reception/appointments/:id/edit" element={el(AppointmentForm)} />
            <Route path="/reception/doctors" element={el(DoctorAvailability)} />
            <Route path="/reception/directory" element={el(DepartmentDirectory)} />
            <Route path="/reception/referrals" element={el(ReferralsList)} />
            <Route path="/reception/reports" element={el(Reports)} />
            <Route path="/reception/ipd/admissions" element={elGated(Admissions, "IPD", "Admissions")} />
            <Route path="/reception/ipd/beds" element={elGated(BedBoard, "IPD", "Bed Board")} />
            <Route path="/reception/ipd/reservations" element={elGated(BedReservations, "IPD", "Bed reservations")} />
            <Route path="/reception/ipd/theatres" element={elGated(TheatreBoard, "IPD", "Theatre Board")} />
            <Route path="/reception/ipd/ot-schedule" element={elGated(OtSchedule, "IPD", "Operating List")} />
            {/* Reception bills a case; the clinical record and the theatre
                reports are not front-desk work (the server refuses them too). */}
            <Route path="/reception/ipd/ot-cases/:id" element={elGated(OtCaseBilling, "IPD", "Operating List")} />

            <Route path="/reception/queue" element={el(QueueDashboard)} />
            <Route path="/reception/abha-tokens" element={el(AbhaTokensPage)} />
            <Route path="/reception/billing" element={elGated(Billing, "Billing", "Billing")} />
            <Route path="/reception/claims" element={el(ClaimsList)} />
            <Route path="/reception/claims/reports" element={el(ClaimReports)} />
            <Route path="/reception/claims/new" element={el(ClaimForm)} />
            <Route path="/reception/claims/:id" element={el(ClaimDetail)} />
            <Route path="/reception/claims/:id/edit" element={el(ClaimForm)} />
            <Route path="/reception/notifications" element={el(NotificationsLog)} />
            <Route path="/reception/store-requests" element={el(StoreRequestsPage)} />
            <Route path="/reception/mrd" element={el(MedicalRecords)} />
          </Route>
          {/* Full-page printables, rendered outside the layout shell. */}
          <Route path="/reception/billing/invoices/:invoiceId/ip-bill/print" element={el(PrintIpBill)} />
          <Route path="/reception/ipd/admissions/:admissionId/interim-bill/print" element={el(PrintInterimBill)} />
          <Route path="/reception/ipd/admissions/:admissionId/discharge-summary/print" element={el(PrintDischargeSummary)} />
          <Route path="/reception/ipd/deposits/:entryId/receipt/print" element={el(PrintDepositReceipt)} />
          <Route path="/reception/ipd/ot-cases/:id/bill/print" element={el(OtBillPrint)} />
          <Route path="/reception/consent-forms/:id/print" element={el(PrintConsentForm)} />
          <Route path="/reception/mrd/certificates/:id/print" element={el(PrintCertificate)} />
        </Route>
        {/* ── Nurse Panel Routes ────────────────────────────────────── */}
        <Route element={<HospitalProtectedRoute panel="nurse" />}>
          <Route element={el(NurseLayout)}>
            <Route path="/nurse/announcements" element={el(Announcements)} />
            <Route path="/nurse/my-team" element={el(MyTeam)} />
            <Route path="/nurse/dashboard" element={el(NurseDashboard)} />
            <Route path="/nurse/queue" element={el(NurseQueue)} />
            <Route path="/nurse/ward" element={elGated(NurseWard, "IPD", "Ward")} />
            <Route path="/nurse/chart/:admissionId" element={elGated(TreatmentChart, "IPD", "Treatment Chart")} />
            {/* Theatre, from the nurse panel. Moving a patient to and from OT
                is a nursing action, and until now every one of these screens
                was reachable only from Reception. */}
            <Route path="/nurse/ipd/beds" element={elGated(BedBoard, "IPD", "Bed Board")} />
            <Route path="/nurse/ipd/theatres" element={elGated(TheatreBoard, "IPD", "Theatre Board")} />
            <Route path="/nurse/ipd/ot-schedule" element={elGated(OtSchedule, "IPD", "Operating List")} />
            <Route path="/nurse/ipd/ot-cases/:id" element={elGated(OtCaseRecord, "IPD", "Operative Record")} />
            {/* Gated on Pharmacy, not IPD: the nurse panel already implies wards, and
                what ward stock additionally needs is a central store to draw from.
                The pharmacy panel gates the same page on IPD, for the mirror reason. */}
            <Route path="/nurse/ward-stock" element={elGated(WardStock, "Pharmacy", "Ward Stock")} />
            <Route path="/nurse/immunisations" element={el(NurseImmunisations)} />
            <Route path="/nurse/reports" element={el(NurseReports)} />
            <Route path="/nurse/postings" element={el(NursePostings)} />
            <Route path="/nurse/roster" element={el(DutyRoster)} />
            <Route path="/nurse/my-duties" element={elGated(MyDuties, "IPD", "My duties")} />
            <Route path="/nurse/store-requests" element={el(StoreRequestsPage)} />
            <Route path="/nurse/indents" element={elGated(WardIndents, "Pharmacy", "Indents")} />
            <Route path="/nurse/my-wards" element={elp(WardsHome, { mode: "mine" })} />
            <Route path="/nurse/all-wards" element={elp(WardsHome, { mode: "all" })} />
            {/* Read-only view under the Nurse shell - a nurse opening a patient (e.g. via
                command-palette search) must not land inside the full Reception sidebar,
                which would expose front desk/billing/admissions navigation they don't own. */}
            <Route path="/nurse/patients/:id" element={elp(PatientProfile, { readOnly: true, canRecordVaccinations: true, canRecordConsent: true })} />
            {/* Vitals Station merged into the Patient Queue page (view toggle). */}
            <Route path="/nurse/vitals" element={<Navigate to="/nurse/queue" replace />} />
          </Route>
          <Route path="/nurse/ipd/admissions/:admissionId/discharge-summary/print" element={el(PrintDischargeSummary)} />
        </Route>

        {/* ── Doctor Panel Routes ───────────────────────────────────── */}
        <Route element={<HospitalProtectedRoute panel="doctor" />}>
          <Route element={el(DoctorLayout)}>
            <Route path="/doctor/announcements" element={el(Announcements)} />
            <Route path="/doctor/my-team" element={el(MyTeam)} />
            <Route path="/doctor/dashboard" element={el(DoctorDashboard)} />
            <Route path="/doctor/ward-round" element={el(WardRound)} />
            <Route path="/doctor/cosign" element={el(CosignPage)} />
            {/* The MO records OPD vitals from the same queue the nurses use. */}
            <Route path="/doctor/opd-vitals" element={el(NurseQueue)} />
            <Route path="/doctor/certificates" element={el(CertificatesToSign)} />
            <Route path="/doctor/queue" element={el(DoctorQueue)} />
            <Route path="/doctor/schedule" element={el(DoctorMySchedule)} />
            <Route path="/doctor/consultation/:appointmentId" element={el(ConsultationWorkspace)} />
            <Route path="/doctor/patients" element={el(DoctorPatients)} />
            <Route path="/doctor/all-patients" element={elp(DoctorPatients, { scope: "all" })} />
            <Route path="/doctor/results" element={elGated(DoctorResults, "Laboratory", "Results")} />
            <Route path="/doctor/reports" element={el(DoctorReports)} />
            <Route path="/doctor/leaves" element={el(DoctorMyLeaves)} />
            <Route path="/doctor/patients/:id" element={el(DoctorPatientProfile)} />
          </Route>
          <Route path="/doctor/ipd/admissions/:admissionId/discharge-summary/print" element={el(PrintDischargeSummary)} />
        </Route>

        {/* ── Lab Panel Routes ──────────────────────────────────────── */}
        <Route element={<HospitalProtectedRoute panel="lab" />}>
          <Route path="/lab/orders/:id/print" element={el(PrintLabReport)} />
          <Route element={el(LabLayout)}>
            <Route path="/lab/announcements" element={el(Announcements)} />
            <Route path="/lab/my-team" element={el(MyTeam)} />
            <Route path="/lab/dashboard" element={el(LabDashboard)} />
            <Route path="/lab/orders" element={el(LabOrdersQueue)} />
            <Route path="/lab/orders/:id" element={el(UpdateLabOrder)} />
            <Route path="/lab/radiology" element={el(RadiologyOrdersQueue)} />
            {/* Same screen, with one scan open over it - radiology is edited in
                a dialog, so the id addresses the dialog rather than a page. */}
            <Route path="/lab/radiology/:id" element={el(RadiologyOrdersQueue)} />
            <Route path="/lab/catalog" element={el(LabTestCatalog)} />
            <Route path="/lab/radiology-catalog" element={el(RadiologyCatalog)} />
            <Route path="/lab/patients" element={el(LabPatients)} />
            <Route path="/lab/radiology-patients" element={el(RadiologyPatients)} />
            <Route path="/lab/billing" element={elGated(LabBilling, "Billing", "Lab Billing")} />
            {/* Distinct from the queue above: that is what still needs billing,
                this is what already was. */}
            <Route path="/lab/billing-history" element={elp(Billing, { readOnly: true, basePath: "/lab/billing", department: "Lab" })} />
            <Route path="/lab/reports" element={el(LabReports)} />
            <Route path="/lab/store-requests" element={el(StoreRequestsPage)} />
          </Route>
        </Route>

        {/* ── Housekeeping (the workbook's HOUSEKEEPING role): the bed board only ── */}
        <Route element={<HospitalProtectedRoute panel="housekeeping" />}>
          <Route element={el(HousekeepingLayout)}>
            <Route path="/housekeeping/beds" element={elGated(BedBoard, "IPD", "Bed Board", { housekeeping: true })} />
            <Route path="/housekeeping/store-requests" element={el(StoreRequestsPage)} />
            <Route path="/housekeeping/announcements" element={el(Announcements)} />
            <Route path="/housekeeping/my-team" element={el(MyTeam)} />
          </Route>
        </Route>

        {/* ── Store Keeper: the store room only ── */}
        <Route element={<HospitalProtectedRoute panel="store" />}>
          <Route element={el(StoreLayout)}>
            <Route path="/store" element={el(StoreRoomPage)} />
            <Route path="/store/announcements" element={el(Announcements)} />
            <Route path="/store/my-team" element={el(MyTeam)} />
          </Route>
        </Route>

        {/* ── Pharmacy Panel Routes ─────────────────────────────────── */}
        <Route element={<HospitalProtectedRoute panel="pharmacy" />}>
          <Route element={el(PharmacyLayout)}>
            <Route path="/pharmacy/announcements" element={el(Announcements)} />
            <Route path="/pharmacy/my-team" element={el(MyTeam)} />
            <Route path="/pharmacy/dashboard" element={el(PharmacyDashboard)} />
            <Route path="/pharmacy/medicines" element={el(MedicineCatalog)} />
            <Route path="/pharmacy/patients" element={el(PharmacyPatients)} />
            <Route path="/pharmacy/suppliers" element={el(SupplierDirectory)} />
            <Route path="/pharmacy/inventory" element={el(InventoryManagement)} />
            <Route path="/pharmacy/ward-stock" element={elGated(WardStock, "IPD", "Ward Stock")} />
            {/* The same billing screen reception uses, pointed at the pharmacy's
                own read-only mount: its guard admits a pharmacist, and the server
                restricts it to bills carrying pharmacy lines. */}
            <Route path="/pharmacy/billing" element={elp(Billing, { readOnly: true, basePath: "/pharmacy/billing", department: "Pharmacy" })} />
            <Route path="/pharmacy/ipd-requests" element={elGated(IpdMedicationRequests, "IPD", "IPD Medication Requests")} />
            <Route path="/pharmacy/pos" element={el(DispensaryPOS)} />
            <Route path="/pharmacy/reports" element={el(PharmacyReports)} />
          </Route>
        </Route>

        {/* Anything the router does not recognise. Without this a typo, a stale
            bookmark, or a link to a removed page rendered a blank white screen,
            which reads as "the app is down" rather than "wrong address".
            Guarded because this is one of TWO sibling <Routes> trees - see
            AdminOwnedFallback: a bare "*" here also matches every super-admin
            path, stacking a "page doesn't exist" panel under those pages. */}
        <Route path="*" element={<AdminOwnedFallback />} />
      </Routes>
    </HospitalAuthProvider>
    </>
  );
}

export default App;

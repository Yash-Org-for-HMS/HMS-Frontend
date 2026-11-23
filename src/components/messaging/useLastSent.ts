import { useQuery } from "@tanstack/react-query";
import { axiosInstance } from "@/api/axios";
import { useEnabledModules } from "@/hooks/useEnabledModules";

export type SmsKind = "APPOINTMENT_REMINDER" | "VISIT_CONFIRMATION" | "REGISTRATION_WELCOME";
export type LastSent = Record<string, Partial<Record<SmsKind, { at: string; status: string }>>>;

/** When each patient was last sent each SMS - one request for a whole page of patients. */
export function useLastSent(patientIds: Array<string | null | undefined>) {
  const { smsEnabled } = useEnabledModules();
  const ids = [...new Set(patientIds.filter(Boolean) as string[])].sort().slice(0, 100);
  return useQuery<LastSent>({
    queryKey: ["sms-last-sent", ids.join(",")],
    queryFn: async () => (await axiosInstance.get("/reception/notifications/last-sent", { params: { patientIds: ids.join(",") } })).data.data,
    enabled: smsEnabled && ids.length > 0,
    staleTime: 60_000,
  });
}

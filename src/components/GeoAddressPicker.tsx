import { useEffect, useRef, useState } from "react";
import { Grid, TextField, MenuItem, InputAdornment, CircularProgress, Link, Autocomplete, Box, Typography, Popper, type PopperProps } from "@mui/material";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { axiosInstance } from "@/api/axios";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useLetterhead } from "@/hooks/useLetterhead";

interface GeoOption { stateId?: number; districtId?: number; name: string }
type PinInfo = { code: string; state: { stateId: number; name: string } | null; district: { districtId: number; name: string } | null; places?: string[] };
type PlaceHit = { name: string; pincode: string; state: { stateId: number; name: string } | null; district: { districtId: number; name: string } | null };
type CityOption = { name: string; hit?: PlaceHit };

/** The place list is wider than the narrow City field, so "382421 · Gandhinagar, Gujarat" fits on a line. */
function WidePopper(props: PopperProps) {
  const w = Number((props.style as { width?: number } | undefined)?.width) || 0;
  return <Popper {...props} style={{ ...props.style, width: Math.max(340, w) }} placement="bottom-start" />;
}

export interface GeoValue {
  stateId?: number | "" | null;      // id-based forms (Hospital: stateId)
  stateName?: string;                // name-based forms (Patient/User/Supplier: state)
  districtId?: number | "" | null;   // id-based forms (Hospital: cityId)
  districtName?: string;             // name-based forms: district
  city?: string;                     // free-text city / town
  pincode?: string;
}

interface Props {
  value: GeoValue;
  /** Patch carries ids AND names so both id- and name-based forms can read it. */
  onChange: (patch: GeoValue) => void;
  colSpan?: number;
  /**
   * Which address fields are mandatory. A boolean marks all of them; a list
   * marks only those named. Per-field because forms differ on this - a patient
   * must have a city but needs no state, district or pincode, and marking all
   * four required to get the asterisk onto one of them would be a lie about the
   * other three.
   */
  required?: boolean | Array<"state" | "district" | "city" | "pincode">;
  showPincode?: boolean;
  disabled?: boolean;
  /**
   * Per-field messages from the parent form's validator. Without this the
   * address fields were the only ones on a form that could fail validation
   * silently - the submit was blocked but State/City showed nothing, so the
   * user saw a form that simply refused to save.
   */
  errors?: { state?: string; district?: string; city?: string; pincode?: string };
  /** Small boxes, hints as placeholders (only errors below): for dense forms. */
  compact?: boolean;
  /** Pincode first, then city, district, state (the PIN fills the rest). */
  pinFirst?: boolean;
  /** Width per field (Grid md columns); colSpan for any not given. */
  spans?: Partial<Record<"state" | "district" | "city" | "pincode", number>>;
}

/**
 * Address helper: State → District cascading dropdowns (from /api/geo) + a
 * free-text City + Pincode that auto-fills state & district. Works for id-based
 * forms (Hospital: stateId/cityId) and name-based forms (state/district/city
 * strings) - the onChange patch always includes both ids and names.
 * Renders <Grid> items; use inside a <Grid container>.
 */
export default function GeoAddressPicker({ value, onChange, colSpan = 3, required, showPincode = true, disabled = false, errors = {}, compact = false, pinFirst = false, spans = {} }: Props) {
  const span = (f: "state" | "district" | "city" | "pincode") => spans[f] ?? colSpan;
  const size = compact ? "small" : undefined;
  const queryClient = useQueryClient();
  const isRequired = (field: "state" | "district" | "city" | "pincode") =>
    Array.isArray(required) ? required.includes(field) : !!required;
  const { data: states = [], isError: statesFailed, refetch: refetchStates } = useQuery<GeoOption[]>({
    queryKey: ["geo-states"],
    queryFn: async () => (await axiosInstance.get("/geo/states")).data.data,
    staleTime: Infinity,
  });

  const stateId = value.stateId
    ? Number(value.stateId)
    : (value.stateName ? states.find((s) => s.name === value.stateName)?.stateId ?? "" : "");

  const { data: districts = [], isError: districtsFailed, refetch: refetchDistricts } = useQuery<GeoOption[]>({
    queryKey: ["geo-districts", stateId],
    queryFn: async () => (await axiosInstance.get(`/geo/districts?stateId=${stateId}`)).data.data,
    enabled: !!stateId,
    staleTime: Infinity,
  });

  const districtId = value.districtId
    ? Number(value.districtId)
    : (value.districtName ? districts.find((d) => d.name === value.districtName)?.districtId ?? "" : "");

  const city = value.city ?? "";
  const pincode = value.pincode ?? "";
  const pinValid = /^\d{6}$/.test(pincode.trim());

  // The PIN's post office places (India Post) - the same request the autofill
  // below makes, read from the same cache, so no extra call.
  const { data: pinInfo } = useQuery<PinInfo | null>({
    queryKey: ["geo-pincode", pincode.trim()],
    queryFn: async () => (await axiosInstance.get(`/geo/pincode/${pincode.trim()}`)).data?.data ?? null,
    enabled: pinValid,
    staleTime: Infinity,
    retry: false,
  });

  // No PIN yet: a patient often knows their village but not its PIN. After 3
  // letters and a pause, places whose name starts with it - nearest the
  // hospital first. Answered from the server's memory, cached for the session.
  const typed = useDebouncedValue(city.trim(), 350);
  const searching = !pinValid && typed.length >= 3;
  const near = useLetterhead(searching)?.postalCode ?? "";
  const { data: found = [] } = useQuery<PlaceHit[]>({
    queryKey: ["geo-places", typed.toLowerCase(), near],
    queryFn: async () => (await axiosInstance.get("/geo/places", { params: { q: typed, near: near || undefined } })).data.data,
    enabled: searching,
    staleTime: Infinity,
  });
  const cityOptions: CityOption[] = pinValid
    ? [...new Set([pinInfo?.district?.name, ...(pinInfo?.places ?? [])].filter(Boolean) as string[])].map((name) => ({ name }))
    : found.map((h) => ({ name: h.name, hit: h }));

  // Pincode autofill: 6 digits → set State + District (city stays user-entered).
  const lastLookup = useRef<string>("");
  // Must be state, not a ref: the spinner is read during render, and mutating a
  // ref doesn't re-render - as a ref it could never actually appear.
  const [lookingUp, setLookingUp] = useState(false);
  useEffect(() => {
    const code = pincode.trim();
    if (!/^\d{6}$/.test(code) || code === lastLookup.current) return;
    lastLookup.current = code;
    setLookingUp(true);
    // Which state and district a pincode is in never changes, so each one is
    // asked once a session - not every time a saved address is opened.
    queryClient
      .fetchQuery({
        queryKey: ["geo-pincode", code],
        queryFn: async () => (await axiosInstance.get(`/geo/pincode/${code}`)).data?.data ?? null,
        staleTime: Infinity,
      })
      .then((d) => {
        if (d?.state?.stateId) onChange({
          stateId: d.state.stateId, stateName: d.state.name,
          districtId: d.district?.districtId ?? null, districtName: d.district?.name ?? "",
          pincode: code,
          // An empty city starts as the district; the list offers the PIN's places.
          ...(city.trim() ? {} : d.district?.name ? { city: d.district.name } : {}),
        });
      })
      .catch(() => { /* unknown pincode - leave as-is */ })
      .finally(() => { setLookingUp(false); });
  }, [pincode]); // eslint-disable-line react-hooks/exhaustive-deps

  const stateField = (
      <Grid key="state" size={{ xs: 12, md: span("state") }}>
        <TextField
          select fullWidth size={size} label="State" required={isRequired("state")} disabled={disabled}
          error={!!errors.state || statesFailed}
          helperText={errors.state ?? (statesFailed ? <>Couldn't load the states. <Link component="button" type="button" onClick={() => refetchStates()}>Retry</Link></> : undefined)}
          value={stateId}
          onChange={(e) => {
            const id = Number(e.target.value);
            onChange({ stateId: id, stateName: states.find((s) => s.stateId === id)?.name ?? "", districtId: null, districtName: "" });
          }}
        >
          <MenuItem value=""><em>Select state</em></MenuItem>
          {states.map((s) => <MenuItem key={s.stateId} value={s.stateId}>{s.name}</MenuItem>)}
        </TextField>
      </Grid>
  );

  const districtField = (
      <Grid key="district" size={{ xs: 12, md: span("district") }}>
        <TextField
          select fullWidth size={size} label="District" required={isRequired("district")}
          error={districtsFailed}
          helperText={districtsFailed ? <>Couldn't load the districts. <Link component="button" type="button" onClick={() => refetchDistricts()}>Retry</Link></> : undefined}
          value={districtId} disabled={disabled || !stateId}
          onChange={(e) => {
            const id = Number(e.target.value);
            onChange({ districtId: id, districtName: districts.find((d) => d.districtId === id)?.name ?? "" });
          }}
        >
          <MenuItem value=""><em>{stateId ? "Select district" : "Select a state first"}</em></MenuItem>
          {districts.map((d) => <MenuItem key={d.districtId} value={d.districtId}>{d.name}</MenuItem>)}
        </TextField>
      </Grid>
  );

  const cityField = (
      <Grid key="city" size={{ xs: 12, md: span("city") }}>
        <Autocomplete<CityOption, false, false, true>
          freeSolo disabled={disabled}
          slots={{ popper: WidePopper }}
          options={cityOptions}
          filterOptions={(opts) => opts}
          getOptionLabel={(o) => (typeof o === "string" ? o : o.name)}
          inputValue={city}
          onInputChange={(_, v, reason) => { if (reason !== "reset") onChange({ city: v }); }}
          onChange={(_, o) => {
            if (!o || typeof o === "string") return;
            // A village picked from the search fills the whole address.
            if (o.hit) {
              lastLookup.current = o.hit.pincode;
              onChange({
                city: o.hit.name, pincode: o.hit.pincode,
                stateId: o.hit.state?.stateId ?? null, stateName: o.hit.state?.name ?? "",
                districtId: o.hit.district?.districtId ?? null, districtName: o.hit.district?.name ?? "",
              });
            } else onChange({ city: o.name });
          }}
          renderOption={(props, o) => (
            <li {...props} key={`${o.name}|${o.hit?.pincode ?? ""}`}>
              <Box>
                <Typography variant="body2">{o.name}</Typography>
                {o.hit && (
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {o.hit.pincode} · {[o.hit.district?.name, o.hit.state?.name].filter(Boolean).join(", ")}
                  </Typography>
                )}
              </Box>
            </li>
          )}
          renderInput={(params) => (
            <TextField
              {...params} fullWidth size={size} label="City / Town / Village" required={isRequired("city")}
              error={!!errors.city}
              helperText={errors.city ?? (compact ? undefined : pinValid ? (cityOptions.length > 1 ? "Pick a place for this PIN, or type" : undefined) : "No PIN? Type the village - it finds the PIN")}
              placeholder={compact ? (pinValid ? "Pick a place, or type" : "No PIN? Type the village") : "e.g. Adalaj"}
            />
          )}
        />
      </Grid>
  );

  const pinField = showPincode ? (
        <Grid key="pincode" size={{ xs: 12, md: span("pincode") }}>
          <TextField
            fullWidth size={size} label="Pincode" required={isRequired("pincode")} disabled={disabled}
            value={pincode}
            inputProps={{ inputMode: "numeric", maxLength: 6 }}
            onChange={(e) => onChange({ pincode: e.target.value.replace(/\D/g, "").slice(0, 6) })}
            helperText={compact ? undefined : "6 digits - fills state, district and city"}
            placeholder={compact ? "6 digits, fills the rest" : undefined}
            InputProps={{ endAdornment: lookingUp ? <InputAdornment position="end"><CircularProgress size={16} /></InputAdornment> : undefined }}
          />
        </Grid>
  ) : null;

  return <>{pinFirst ? [pinField, cityField, districtField, stateField] : [stateField, districtField, cityField, pinField]}</>;
}

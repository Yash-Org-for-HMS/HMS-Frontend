import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  Alert, Box, Paper, Typography, TextField, MenuItem, Menu, Button, ButtonBase, IconButton, Autocomplete,
  Table, TableHead, TableBody, TableRow, TableCell, TableContainer, ListItemText, ListItemIcon,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import { CheckRounded, ChevronLeftRounded, ChevronRightRounded, ContentCopyRounded } from "@mui/icons-material";
import { axiosInstance } from "@/api/axios";
import PageHeader from "@/components/layout/PageHeader";
import ErrorState from "@/components/ErrorState";
import Mascot from "@/components/Mascot";
import { TableRowsSkeleton } from "@/components/TableRowsSkeleton";
import { useToast } from "@/providers/ToastContext";
import { useHospitalAuth } from "@/providers/HospitalAuthContext";
import { hasAction } from "@/constants/roles";
import { ACCENTS, BRAND, SEMANTIC } from "@/styles/accents";
import { apiErrorText, getApiErrorMessage } from "@/utils/apiError";

/**
 * The nurses' duty roster (backend /roster), laid out like the paper chart on
 * the ward wall (Dec 1 2026: the letter buttons were too technical for the
 * ward). Nurses down the side, days across, ONE box per nurse per day showing
 * the shift in words. Tap the box, pick Morning / Evening / Night / Off.
 *
 * Same rules as before, all kept by the server: the in-charge plans the wards
 * they run, nursing administration and admins every ward; a nurse is on one
 * ward a shift (a shift they work elsewhere cannot be picked here). The shifts
 * are the hospital's own ward shifts.
 */

interface WardChoice { wardId: string; wardName: string; wardCode: string | null; canPlan: boolean }
interface Shift { name: string; startTime: string; endTime: string }
interface Week {
  ward: { wardId: string; wardName: string };
  canPlan: boolean;
  shifts: Shift[];
  days: string[];
  occupied: number;
  plannedRatio: string | null;
  neededPerShift: number | null;
  nurses: { staffId: string; name: string; posted: boolean; status: string }[];
  duties: { staffId: string; dutyDate: string; shiftName: string }[];
  elsewhere: { staffId: string; dutyDate: string; shiftName: string; wardName: string }[];
}
interface NurseChoice { staffId: string; name: string; postedTo: string | null }

/** Monday of the week a day falls in. */
const mondayOf = (d: dayjs.Dayjs) => d.subtract((d.day() + 6) % 7, "day").format("YYYY-MM-DD");

/** One colour per shift, in the hospital's order (morning, evening, night, then any more). */
const SHIFT_COLOURS = [SEMANTIC.warning, BRAND.action, ACCENTS.nurseDark, SEMANTIC.success];

export default function DutyRoster() {
  const { user } = useHospitalAuth();
  const plans = hasAction(user, "nurse.roster");
  const toast = useToast();
  const qc = useQueryClient();
  const [chosenWard, setWardId] = useState("");
  const [week, setWeek] = useState(() => mondayOf(dayjs()));
  const [added, setAdded] = useState<Record<string, NurseChoice[]>>({});
  const [busy, setBusy] = useState<Set<string>>(() => new Set());
  const [menu, setMenu] = useState<{ anchor: HTMLElement; staffId: string; name: string; day: string } | null>(null);

  const wards = useQuery<WardChoice[]>({
    queryKey: ["roster-wards"],
    queryFn: async () => (await axiosInstance.get("/roster/wards")).data.data,
  });
  // Until one is chosen: the first ward this login plans, else the first ward.
  const wardId = chosenWard || (wards.data?.find((x) => x.canPlan) ?? wards.data?.[0])?.wardId || "";

  const key = ["roster", wardId, week];
  const q = useQuery<Week>({
    queryKey: key,
    queryFn: async () => (await axiosInstance.get(`/roster/wards/${wardId}`, { params: { from: week, days: 7 } })).data.data,
    enabled: !!wardId,
  });
  const choices = useQuery<NurseChoice[]>({
    queryKey: ["roster-nurses"],
    queryFn: async () => (await axiosInstance.get("/roster/nurses")).data.data,
    enabled: plans && !!q.data?.canPlan,
    staleTime: 5 * 60_000,
  });

  const w = q.data;
  const colourOf = useMemo(() => {
    const order = new Map((w?.shifts ?? []).map((s, i) => [s.name, SHIFT_COLOURS[i % SHIFT_COLOURS.length]]));
    return (shift: string) => order.get(shift) ?? SEMANTIC.success;
  }, [w?.shifts]);
  const rows = useMemo(() => {
    const list = [...(w?.nurses ?? [])];
    for (const n of added[wardId] ?? []) if (!list.some((x) => x.staffId === n.staffId)) list.push({ staffId: n.staffId, name: n.name, posted: false, status: "ACTIVE" });
    return list;
  }, [w?.nurses, added, wardId]);

  /** The shifts a nurse is on here that day, in the hospital's shift order. */
  const shiftsOn = (staffId: string, day: string) =>
    (w?.shifts ?? []).map((s) => s.name).filter((name) => w?.duties.some((d) => d.staffId === staffId && d.dutyDate === day && d.shiftName === name));
  /** Where else the nurse works that day (another ward's shifts). */
  const awayOn = (staffId: string, day: string) => (w?.elsewhere ?? []).filter((d) => d.staffId === staffId && d.dutyDate === day);
  const cover = (day: string, shift: string) => w?.duties.filter((d) => d.dutyDate === day && d.shiftName === shift).length ?? 0;

  // The box changes at once and the save runs behind it; only this week's
  // duties are patched, instead of reloading the census and other wards.
  const setDuty = (staffId: string, day: string, shift: string, on: boolean) =>
    qc.setQueryData<Week>(key, (old) => {
      if (!old) return old;
      const rest = old.duties.filter((d) => !(d.staffId === staffId && d.dutyDate === day && d.shiftName === shift));
      return { ...old, duties: on ? [...rest, { staffId, dutyDate: day, shiftName: shift }] : rest };
    });

  /**
   * Set a nurse's day to one shift, or to Off. The new shift is put on first,
   * so a refusal (the nurse is on that shift at another ward) leaves the day as
   * it was; only then are the other shifts that day taken off.
   */
  const choose = async (staffId: string, day: string, shift: string | null) => {
    setMenu(null);
    const current = shiftsOn(staffId, day);
    const turnOn = shift && !current.includes(shift) ? [shift] : [];
    const turnOff = current.filter((s) => s !== shift);
    if (!turnOn.length && !turnOff.length) return;
    const id = `${staffId}|${day}`;
    setBusy((prev) => new Set(prev).add(id));
    for (const s of turnOn) setDuty(staffId, day, s, true);
    for (const s of turnOff) setDuty(staffId, day, s, false);
    try {
      for (const s of turnOn) {
        const res = await axiosInstance.put("/roster/duty", { wardId, staffId, dutyDate: day, shiftName: s, on: true });
        // Allowed, but the planner is told: a double shift without a proper break.
        const warning = res?.data?.data?.warning;
        if (warning) toast.warning(warning);
      }
      for (const s of turnOff) await axiosInstance.put("/roster/duty", { wardId, staffId, dutyDate: day, shiftName: s, on: false });
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Couldn't change the roster"));
      await qc.invalidateQueries({ queryKey: key });
    } finally {
      setBusy((prev) => { const next = new Set(prev); next.delete(id); return next; });
    }
  };

  const copyLastWeek = async () => {
    setBusy((prev) => new Set(prev).add("copy"));
    try {
      const from = dayjs(week).subtract(7, "day").format("YYYY-MM-DD");
      const { copied, skipped } = (await axiosInstance.post("/roster/copy-week", { wardId, fromWeek: from, toWeek: week })).data.data as { copied: number; skipped: number };
      toast.success(copied || skipped
        ? `Copied ${copied} dut${copied === 1 ? "y" : "ies"} from last week${skipped ? ` · ${skipped} skipped (that nurse is already on that shift)` : ""}`
        : "Last week had nothing to copy");
      await qc.invalidateQueries({ queryKey: key });
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Couldn't copy last week"));
    } finally {
      setBusy((prev) => { const next = new Set(prev); next.delete("copy"); return next; });
    }
  };

  const canPlan = !!w?.canPlan && plans;
  const today = dayjs().format("YYYY-MM-DD");

  // Short-staffed shifts from today on, in plain words. "Needed" comes from
  // today's patients, so it means nothing for days already gone.
  const short = !w?.neededPerShift ? [] : w.days.filter((d) => d >= today).flatMap((d) =>
    w.shifts.map((s) => ({ day: d, shift: s.name, more: w.neededPerShift! - cover(d, s.name) })).filter((x) => x.more > 0));

  const menuShifts = menu ? shiftsOn(menu.staffId, menu.day) : [];
  const menuAway = menu ? awayOn(menu.staffId, menu.day) : [];

  return (
    <Box sx={{ pb: 6 }}>
      <PageHeader
        title="Duty roster"
        subtitle={[
          canPlan ? "Tap a box to choose a nurse's shift for that day." : "The ward's duty chart for the week.",
          w?.neededPerShift ? `${w.occupied} patient${w.occupied === 1 ? "" : "s"} now, so ${w.neededPerShift} nurse${w.neededPerShift === 1 ? "" : "s"} needed on each shift.` : "",
        ].filter(Boolean).join(" ")}
      />

      <Paper sx={{ p: 2, mb: 2, display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap" }}>
        <TextField id="roster-ward" select size="small" label="Ward" value={wardId} onChange={(e) => setWardId(e.target.value)} sx={{ minWidth: 220 }} disabled={!wards.data?.length}>
          {(wards.data ?? []).map((x) => <MenuItem key={x.wardId} value={x.wardId}>{x.wardName}{x.canPlan ? "" : " (view only)"}</MenuItem>)}
        </TextField>
        <Box sx={{ display: "flex", alignItems: "center" }}>
          <IconButton aria-label="Previous week" onClick={() => setWeek(dayjs(week).subtract(7, "day").format("YYYY-MM-DD"))}><ChevronLeftRounded /></IconButton>
          <Typography variant="body2" sx={{ fontWeight: 700, minWidth: 170, textAlign: "center" }}>
            {dayjs(week).format("D MMM")} - {dayjs(week).add(6, "day").format("D MMM YYYY")}
          </Typography>
          <IconButton aria-label="Next week" onClick={() => setWeek(dayjs(week).add(7, "day").format("YYYY-MM-DD"))}><ChevronRightRounded /></IconButton>
          {week !== mondayOf(dayjs()) && <Button size="small" onClick={() => setWeek(mondayOf(dayjs()))}>This week</Button>}
        </Box>
        <Box sx={{ flex: 1 }} />
        {canPlan && (
          <Button variant="outlined" startIcon={<ContentCopyRounded />} disabled={busy.has("copy")} onClick={copyLastWeek}>Copy last week</Button>
        )}
      </Paper>

      {/* The shifts and their times, in their colours. */}
      {w && (
        <Box sx={{ display: "flex", gap: 2.5, flexWrap: "wrap", mb: 1.5 }}>
          {w.shifts.map((s) => (
            <Box key={s.name} sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <Box sx={{ width: 12, height: 12, borderRadius: 0.5, bgcolor: colourOf(s.name) }} />
              <Typography variant="body2"><b>{s.name}</b> {s.startTime} - {s.endTime}</Typography>
            </Box>
          ))}
        </Box>
      )}

      {short.length > 0 && (
        <Alert severity="warning" sx={{ mb: 1.5 }}>
          <b>Not enough nurses:</b>{" "}
          {short.map((x) => `${dayjs(x.day).format("ddd D")} ${x.shift} needs ${x.more} more`).join(" · ")}
        </Alert>
      )}

      {wards.isError || q.isError ? (
        <ErrorState title="Couldn't load the roster" message={apiErrorText(wards.error ?? q.error)} onRetry={() => { wards.refetch(); q.refetch(); }} />
      ) : wards.data && !wards.data.length ? (
        <Paper sx={{ p: 3 }}><Mascot pose="nothing-here-yet" title="No wards set up yet" subtitle="The hospital administrator adds wards in Ward & Bed Setup." /></Paper>
      ) : (
        <TableContainer component={Paper} sx={{ overflowX: "auto" }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ minWidth: 160 }}>Nurse</TableCell>
                {(w?.days ?? []).map((d) => (
                  <TableCell key={d} align="center" sx={{ minWidth: 108, px: 1, bgcolor: d === today ? `${BRAND.action}0f` : undefined }}>
                    <Typography variant="body2" sx={{ fontWeight: 800 }}>{dayjs(d).format("ddd D")}</Typography>
                    {d === today && <Typography variant="caption" sx={{ color: BRAND.action, fontWeight: 700 }}>Today</Typography>}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {q.isLoading || !w ? <TableRowsSkeleton rows={4} columns={8} /> : !rows.length ? (
                <TableRow><TableCell colSpan={8}><Typography variant="body2" sx={{ color: "text.secondary", py: 2 }}>No nurse works on this ward yet{canPlan ? " - add one below" : ""}.</Typography></TableCell></TableRow>
              ) : rows.map((n) => (
                <TableRow key={n.staffId} hover>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>{n.name}</Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>{n.posted ? "This ward" : "From another ward"}{n.status !== "ACTIVE" ? ` · ${n.status.replace("_", " ").toLowerCase()}` : ""}</Typography>
                  </TableCell>
                  {w.days.map((d) => {
                    const on = shiftsOn(n.staffId, d);
                    const away = awayOn(n.staffId, d);
                    const text = on.length ? on.join(" + ") : away.length ? `At ${away[0].wardName}` : "Off";
                    const note = on.length && away.length ? `${away.map((a) => a.shiftName).join(" + ")} at ${away[0].wardName}` : null;
                    const colour = on.length ? colourOf(on[0]) : null;
                    const label = `${n.name}, ${dayjs(d).format("ddd D MMM")}: ${text}`;
                    const box = {
                      width: "100%", minHeight: 40, borderRadius: 1.5, px: 0.5, py: 0.5, display: "flex", flexDirection: "column" as const,
                      alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13,
                      ...(colour
                        ? { bgcolor: alpha(colour, 0.16), border: `1px solid ${alpha(colour, 0.55)}`, color: "text.primary" }
                        : { border: "1px dashed", borderColor: "divider", color: "text.secondary" }),
                    };
                    const inner = (
                      <>
                        <span>{text}</span>
                        {note && <Typography component="span" variant="caption" sx={{ color: "text.secondary", fontWeight: 500, lineHeight: 1.2 }}>{note}</Typography>}
                      </>
                    );
                    return (
                      <TableCell key={d} align="center" sx={{ px: 0.75, py: 0.75, bgcolor: d === today ? `${BRAND.action}0a` : undefined }}>
                        {canPlan ? (
                          <ButtonBase
                            aria-label={label}
                            disabled={busy.has(`${n.staffId}|${d}`)}
                            onClick={(e) => setMenu({ anchor: e.currentTarget, staffId: n.staffId, name: n.name, day: d })}
                            sx={{ ...box, "&:hover": { boxShadow: 2 } }}
                          >
                            {inner}
                          </ButtonBase>
                        ) : (
                          <Box aria-label={label} sx={box}>{inner}</Box>
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {canPlan && (
        <Box sx={{ mt: 2, display: "flex", alignItems: "center", gap: 1.5 }}>
          <Autocomplete
            size="small"
            options={(choices.data ?? []).filter((n) => !rows.some((r) => r.staffId === n.staffId))}
            getOptionLabel={(n) => n.name}
            renderOption={(props, n) => (
              <li {...props} key={n.staffId}>
                <Box>
                  <Typography variant="body2">{n.name}</Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>{n.postedTo ? `Works on ${n.postedTo}` : "Not on a ward yet"}</Typography>
                </Box>
              </li>
            )}
            value={null}
            onChange={(_e, n) => { if (n) setAdded((s) => ({ ...s, [wardId]: [...(s[wardId] ?? []), n] })); }}
            renderInput={(params) => <TextField {...params} id="roster-add-nurse" label="Add a nurse from another ward" />}
            sx={{ width: 300 }}
            loading={choices.isLoading}
          />
        </Box>
      )}

      {/* Tap a box: the day's choices in big words, with their times. */}
      <Menu anchorEl={menu?.anchor} open={!!menu} onClose={() => setMenu(null)}>
        {menu && (
          <Typography variant="caption" sx={{ px: 2, py: 0.5, display: "block", color: "text.secondary" }}>
            {menu.name} · {dayjs(menu.day).format("ddd D MMM")}
          </Typography>
        )}
        {(w?.shifts ?? []).map((s) => {
          const elsewhere = menuAway.find((a) => a.shiftName === s.name);
          const chosen = menuShifts.length === 1 && menuShifts[0] === s.name;
          return (
            <MenuItem key={s.name} disabled={!!elsewhere} selected={chosen} onClick={() => menu && choose(menu.staffId, menu.day, s.name)} sx={{ minWidth: 240, py: 1.25 }}>
              <ListItemIcon><Box sx={{ width: 14, height: 14, borderRadius: 0.5, bgcolor: colourOf(s.name) }} /></ListItemIcon>
              <ListItemText primary={s.name} secondary={elsewhere ? `On ${elsewhere.wardName} that shift` : `${s.startTime} - ${s.endTime}`} />
              {chosen && <CheckRounded fontSize="small" sx={{ ml: 1 }} />}
            </MenuItem>
          );
        })}
        <MenuItem selected={!menuShifts.length} onClick={() => menu && choose(menu.staffId, menu.day, null)} sx={{ py: 1.25 }}>
          <ListItemIcon><Box sx={{ width: 14, height: 14, borderRadius: 0.5, border: "1px dashed", borderColor: "text.secondary" }} /></ListItemIcon>
          <ListItemText primary="Off" secondary="Not on duty here" />
          {!menuShifts.length && <CheckRounded fontSize="small" sx={{ ml: 1 }} />}
        </MenuItem>
      </Menu>
    </Box>
  );
}

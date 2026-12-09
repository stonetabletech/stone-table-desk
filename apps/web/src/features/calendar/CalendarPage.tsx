import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  addDays,
  clientName,
  DAY_NAMES,
  formatDate,
  formatDuration,
  formatTime,
  freeGaps,
  hhmmToMinutes,
  isSameDay,
  minutesOfDay,
  monthLabel,
  parseISODate,
  startOfDay,
  startOfWeek,
  toISODate,
  type Appointment,
  type ExternalEvent,
  type Interval,
} from '@stt/core';
import { Page } from '../../app/Page';
import { useClients, useNow, useOnline } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { connectGoogle, hasValidToken, isGoogleConfigured } from '../../integrations/google/auth';
import { googleErrorText, refreshExternalEvents, type CalendarReadResult } from '../../integrations/google/calendar';
import { Badge, Button, Chip, cx, Sheet, Spinner } from '../../components/ui';
import { on, toast } from '../../lib/events';
import { busyIntervals, suggestSlots, useAppointmentsBetween, useExternalBetween, workWindow } from './shared';

const PX_PER_MIN = 1.1;

export function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const day = useMemo(() => (params.get('d') ? parseISODate(params.get('d')!) : startOfDay(new Date())), [params]);
  const setDay = (d: Date) => setParams({ d: toISODate(d), v: view }, { replace: true });
  const view = (params.get('v') as 'day' | 'agenda') || 'day';
  const nav = useNavigate();
  const settings = useSettings();
  const online = useOnline();
  const [syncing, setSyncing] = useState(false);
  const [slotSheet, setSlotSheet] = useState(false);

  const weekStart = startOfWeek(day);
  const weekEnd = addDays(weekStart, 7);
  const agendaEnd = addDays(startOfDay(new Date()), 45);
  const rangeFrom = view === 'agenda' ? startOfDay(new Date()) : weekStart;
  const rangeTo = view === 'agenda' ? agendaEnd : weekEnd;
  const appts = useAppointmentsBetween(rangeFrom, rangeTo);
  const ext = useExternalBetween(rangeFrom, rangeTo);

  const inFlight = useRef(false);
  const [unreadable, setUnreadable] = useState<CalendarReadResult[]>([]);
  const refresh = async (quiet = false) => {
    if (!isGoogleConfigured() || !navigator.onLine || inFlight.current) return;
    inFlight.current = true;
    setSyncing(true);
    try {
      const r = await refreshExternalEvents(addDays(rangeFrom, -1), addDays(rangeTo, 1));
      setUnreadable(r.calendars.filter((c) => c.error));
      if (!quiet) {
        const read = r.calendars.filter((c) => c.included && !c.error).map((c) => c.calendar);
        toast(`Google Calendar: ${r.total} event${r.total === 1 ? '' : 's'} from ${read.join(', ') || 'no calendars'}`, 'success');
      }
    } catch (e) {
      if (!quiet) toast(googleErrorText(e), 'error');
    } finally {
      inFlight.current = false;
      setSyncing(false);
    }
  };
  useEffect(() => {
    void refresh(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeFrom.getTime(), online, settings.google.clientId]);
  // Coming back to the app (e.g. from Google Calendar) picks up events added there.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && void refresh(true);
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeFrom.getTime()]);
  const [, bump] = useState(0);
  useEffect(() => on('google.status', () => bump((n) => n + 1)), []);
  const needsReconnect = isGoogleConfigured() && !hasValidToken();

  return (
    <Page
      title={view === 'agenda' ? 'Upcoming' : monthLabel(day)}
      actions={
        <>
          {isGoogleConfigured() ? (
            <Button size="sm" variant="ghost" onClick={() => refresh()} aria-label="Refresh Google Calendar">
              {syncing ? <Spinner /> : '⟳'}
            </Button>
          ) : null}
          <Button size="sm" onClick={() => setParams({ d: toISODate(day), v: view === 'day' ? 'agenda' : 'day' }, { replace: true })}>
            {view === 'day' ? 'List' : 'Day'}
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="row">
          <Button variant="primary" className="grow" onClick={() => nav(`/calendar/new?start=${encodeURIComponent(defaultStart(day).toISOString())}`)}>
            + New appointment / call-out
          </Button>
          <Button onClick={() => setSlotSheet(true)}>🔎 Next free slot</Button>
        </div>
        {unreadable.map((c) => (
          <div key={c.calendar} className="callout small">
            Couldn’t read your “{c.calendar}” calendar from Google. {c.error}
          </div>
        ))}
        {needsReconnect ? (
          <div className="callout small row wrap">
            <span className="grow">Google’s sign-in has expired (it lasts an hour), so your personal calendar isn’t showing.</span>
            <Button
              size="sm"
              onClick={() =>
                void connectGoogle()
                  .then(() => refresh())
                  .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error'))
              }
            >
              Reconnect Google
            </Button>
          </div>
        ) : null}
        {view === 'day' ? (
          <>
            <WeekStrip day={day} onDay={setDay} appts={appts} />
            <DayView day={day} appts={appts.filter((a) => isSameDay(a.start, day))} ext={ext} />
          </>
        ) : (
          <Agenda appts={appts} ext={ext} />
        )}
        {!isGoogleConfigured() ? (
          <div className="callout info small">
            Connect Google Calendar in <a href="#/settings#google">Settings</a> to see your personal events as busy time and push bookings to your calendar.
          </div>
        ) : null}
      </div>
      <SlotSheet open={slotSheet} onClose={() => setSlotSheet(false)} defaultDuration={settings.schedule.defaultDurationMin} />
    </Page>
  );
}

function defaultStart(day: Date): Date {
  const now = new Date();
  if (isSameDay(day, now)) {
    const d = new Date(now);
    d.setMinutes(Math.ceil(d.getMinutes() / 30) * 30 + 30, 0, 0);
    return d;
  }
  const d = new Date(day);
  d.setHours(9, 0, 0, 0);
  return d;
}

function WeekStrip({ day, onDay, appts }: { day: Date; onDay: (d: Date) => void; appts: Appointment[] }) {
  const start = startOfWeek(day);
  const today = new Date();
  return (
    <div className="row">
      <Button size="sm" variant="ghost" onClick={() => onDay(addDays(day, -7))} aria-label="Previous week">
        ‹
      </Button>
      <div className="weekstrip grow">
        {Array.from({ length: 7 }, (_, i) => {
          const d = addDays(start, i);
          const count = appts.filter((a) => isSameDay(a.start, d) && a.status !== 'cancelled').length;
          return (
            <button key={i} className={cx(isSameDay(d, day) && 'active', isSameDay(d, today) && 'today')} onClick={() => onDay(d)}>
              <span className="tiny">{DAY_NAMES[d.getDay()]!.slice(0, 3)}</span>
              <span className="d">{d.getDate()}</span>
              <span className="dots">
                {Array.from({ length: Math.min(count, 4) }, (_, j) => (
                  <i key={j} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <Button size="sm" variant="ghost" onClick={() => onDay(addDays(day, 7))} aria-label="Next week">
        ›
      </Button>
    </div>
  );
}

function DayView({ day, appts, ext }: { day: Date; appts: Appointment[]; ext: ExternalEvent[] }) {
  const settings = useSettings();
  const clients = useClients();
  const now = useNow(60_000);
  const nav = useNavigate();
  const byId = useMemo(() => new Map((clients ?? []).map((c) => [c.id, c])), [clients]);

  const dayExt = ext.filter((e) => !e.appointmentId && new Date(e.start) < addDays(day, 1) && new Date(e.end) > day);
  const allDay = dayExt.filter((e) => e.allDay);
  const timed = dayExt.filter((e) => !e.allDay);

  const win = workWindow(day, settings);
  const gaps: Interval[] = freeGaps(day, win, busyIntervals(appts, timed), {
    bufferMin: settings.schedule.bufferMin,
    minGapMin: Math.min(60, settings.schedule.defaultDurationMin),
    now,
  });

  const minuteOf = (d: Date | string) => (isSameDay(d, day) ? minutesOfDay(d) : new Date(d) < day ? 0 : 24 * 60);
  const evMins = [...appts, ...timed].flatMap((e) => [minuteOf(e.start), minuteOf(e.end)]);
  const startMin = Math.floor(Math.min(hhmmToMinutes(settings.schedule.dayStart), ...evMins) / 60) * 60;
  const endMin = Math.ceil(Math.max(hhmmToMinutes(settings.schedule.dayEnd), ...evMins) / 60) * 60;
  const y = (m: number) => (m - startMin) * PX_PER_MIN;
  const height = y(endMin);

  return (
    <div className="stack-sm">
      {allDay.length ? (
        <div className="chips">
          {allDay.map((e) => (
            <Badge key={e.id}>📌 {e.title}</Badge>
          ))}
        </div>
      ) : null}
      {!win ? <div className="tiny muted">Not a working day (by your business hours)</div> : null}
      <div className="dayview" style={{ height }}>
        {Array.from({ length: (endMin - startMin) / 60 + 1 }, (_, i) => (
          <div key={i} className="hour" style={{ top: y(startMin + i * 60) }}>
            <span>{String((startMin / 60 + i) % 24).padStart(2, '0')}:00</span>
          </div>
        ))}
        {gaps.map((g, i) => (
          <div
            key={`g${i}`}
            className="gap"
            style={{ top: y(minuteOf(g.start)) + 2, height: Math.max(22, y(minuteOf(g.end)) - y(minuteOf(g.start)) - 4) }}
            onClick={() => nav(`/calendar/new?start=${encodeURIComponent(g.start.toISOString())}`)}
          >
            Free {formatTime(g.start)}–{formatTime(g.end)} · tap to book
          </div>
        ))}
        {timed.map((e) => (
          <div
            key={e.id}
            className={cx('ev', 'ext', !e.busy && 'free')}
            style={{ top: y(minuteOf(e.start)), height: Math.max(20, y(minuteOf(e.end)) - y(minuteOf(e.start))), left: 4, right: '45%' }}
            title={e.calendarName}
            onClick={() => e.htmlLink && window.open(e.htmlLink, '_blank', 'noopener')}
          >
            <b>{e.title || 'Busy'}</b> <span className="tiny">{formatTime(e.start)}</span>
          </div>
        ))}
        {appts.map((a) => (
          <div
            key={a.id}
            className={cx('ev', 'appt', a.emergency && 'emergency', (a.status === 'done' || a.status === 'cancelled' || a.status === 'no_show') && 'done')}
            style={{ top: y(minuteOf(a.start)), height: Math.max(24, y(minuteOf(a.end)) - y(minuteOf(a.start))), left: timed.length ? '35%' : 4, right: 4 }}
            onClick={() => nav(`/appointments/${a.id}`)}
          >
            <div className="ellipsis">
              {a.status === 'cancelled' ? '🚫 ' : a.status === 'done' ? '✓ ' : ''}
              {formatTime(a.start)} {clientName(byId.get(a.clientId))}
            </div>
            <div className="tiny ellipsis">{a.title}</div>
          </div>
        ))}
        {isSameDay(now, day) ? <div className="nowline" style={{ top: y(minutesOfDay(now)) }} /> : null}
      </div>
    </div>
  );
}

function Agenda({ appts, ext }: { appts: Appointment[]; ext: ExternalEvent[] }) {
  const clients = useClients();
  const nav = useNavigate();
  const byId = useMemo(() => new Map((clients ?? []).map((c) => [c.id, c])), [clients]);
  type Row = { id: string; at: string; end: string; title: string; sub: string; appt?: Appointment; ext?: ExternalEvent };
  const rows: Row[] = [
    ...appts.filter((a) => a.status !== 'cancelled').map((a) => ({ id: a.id, at: a.start, end: a.end, title: clientName(byId.get(a.clientId)), sub: a.title, appt: a })),
    ...ext.filter((e) => !e.appointmentId).map((e) => ({ id: e.id, at: e.start, end: e.end, title: e.title || 'Busy', sub: e.calendarName ?? 'Google Calendar', ext: e })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const days: { day: string; rows: Row[] }[] = [];
  for (const r of rows) {
    const d = formatDate(r.at);
    const last = days[days.length - 1];
    if (last?.day === d) last.rows.push(r);
    else days.push({ day: d, rows: [r] });
  }
  if (!rows.length) return <div className="empty">Nothing booked in the next 6 weeks</div>;
  return (
    <div className="stack">
      {days.map((d) => (
        <div key={d.day}>
          <div className="section-title">{d.day}</div>
          <div className="list">
            {d.rows.map((r) => (
              <div key={r.id} className="item" onClick={() => (r.appt ? nav(`/appointments/${r.appt.id}`) : r.ext?.htmlLink && window.open(r.ext.htmlLink, '_blank', 'noopener'))}>
                <div style={{ width: 52 }} className="small bold">
                  {r.ext?.allDay ? 'all day' : formatTime(r.at)}
                </div>
                <div className="grow">
                  <div className="title ellipsis">
                    {r.appt?.emergency ? '🚨 ' : ''}
                    {r.title}
                  </div>
                  <div className="sub ellipsis">{r.sub}</div>
                </div>
                {r.appt ? <Badge tone={r.appt.status === 'done' ? 'good' : r.appt.status === 'confirmed' ? 'accent' : undefined}>{r.appt.status.replace('_', ' ')}</Badge> : <span className="tiny muted">personal</span>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** "When can you come?" — read the next open slots out to the client on the phone. */
export function SlotSheet({ open, onClose, defaultDuration, onPick }: { open: boolean; onClose: () => void; defaultDuration: number; onPick?: (start: Date, durationMin: number) => void }) {
  const settings = useSettings();
  const nav = useNavigate();
  const [dur, setDur] = useState(defaultDuration);
  const [slots, setSlots] = useState<Interval[] | null>(null);
  useEffect(() => {
    if (!open) return;
    setSlots(null);
    void suggestSlots(settings, dur).then(setSlots);
  }, [open, dur, settings]);
  return (
    <Sheet open={open} onClose={onClose} title="Next free slots">
      <div className="stack">
        <div className="chips">
          {[30, 60, 90, 120, 180].map((m) => (
            <Chip key={m} active={dur === m} onClick={() => setDur(m)}>
              {formatDuration(m)}
            </Chip>
          ))}
        </div>
        {!slots ? (
          <Spinner />
        ) : slots.length ? (
          <div className="list">
            {slots.map((s) => (
              <div
                key={s.start.toISOString()}
                className="item"
                onClick={() => {
                  onClose();
                  if (onPick) onPick(s.start, dur);
                  else nav(`/calendar/new?start=${encodeURIComponent(s.start.toISOString())}&dur=${dur}`);
                }}
              >
                <div className="grow">
                  <div className="title">{formatDate(s.start)}</div>
                  <div className="sub">
                    {formatTime(s.start)} – {formatTime(s.end)}
                  </div>
                </div>
                <span className="tiny muted">book ›</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty small">No free slots in the next two weeks within your working hours.</div>
        )}
        <div className="tiny muted">
          Keeps {settings.schedule.bufferMin} min travel time around other bookings{isGoogleConfigured() ? ' and your personal Google Calendar events' : ''}.
        </div>
      </div>
    </Sheet>
  );
}

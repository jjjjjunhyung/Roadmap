import { Link } from "@tanstack/react-router";
import { type CSSProperties, type ReactNode, type Ref, useEffect, useRef, useState } from "react";

import type { Extra, Kind, Place, StepSummary, WeatherReport } from "../lib/api";
import { scramble, sfx, sound } from "../lib/feel";
import { KIND_LABEL, auraVars, formatDate, two } from "../lib/look";
import { Glyph } from "./Glyph";
import { HourWeather, PassWeather, PassWeatherNote } from "./Weather";
import { useReactive } from "../lib/useReactive";

/**
 * Candidate artwork. `index` is the candidate's slot in its step (sets colours and number);
 * `image` lays a photo over the colours, which stay as the fallback while it loads or if it fails.
 */
export function Tile(props: {
  index: number;
  kind?: Kind;
  name?: string;
  image?: string;
  className?: string;
  style?: CSSProperties;
  showIndex?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  const { index, kind, name, image, className = "", style, showIndex = true, ref } = props;
  const [failed, setFailed] = useState<string | null>(null);
  const photo = image && image !== failed ? image : "";
  return (
    <div
      ref={ref}
      className={`tile${photo ? " has-photo" : ""} ${className}`}
      style={{ ...auraVars(index), ...style }}
    >
      {photo && (
        <img
          className="photo"
          src={photo}
          alt=""
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailed(photo)}
        />
      )}
      {showIndex && <span className="idx">{two(index)}</span>}
      {kind && <Glyph kind={kind} />}
      {name && <span className="nm">{name}</span>}
      <span className="glare" />
    </div>
  );
}

/** Opens the place in the map app. Taps on it never reach the card around it. */
export function MapChip({ href }: { href: string }) {
  const naver = /(^|\.)naver\.(me|com)$/.test(hostOf(href));
  return (
    <a
      className={`map-chip${naver ? " naver" : ""}`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 21.5s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" />
        <circle cx="12" cy="10.5" r="2.3" />
      </svg>
      {naver ? "네이버 지도" : "지도"}
    </a>
  );
}

const hostOf = (href: string) => {
  try {
    return new URL(href).hostname;
  } catch {
    return "";
  }
};

export function SoundToggle() {
  const [on, setOn] = useState(sound.on);
  return (
    <button
      className="snd"
      aria-pressed={on}
      aria-label={on ? "소리 끄기" : "소리 켜기"}
      onClick={() => {
        sound.on = !on;
        setOn(!on);
        if (!on) sfx.tap();
      }}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4.5 9.5v5h3.5l4.5 4v-13l-4.5 4H4.5z" />
        <path className="wave" d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10" />
      </svg>
    </button>
  );
}

/** `home` turns "for you" into a way back to the archive of every date. */
export function Masthead(props: {
  date: string;
  title: string;
  lede?: string;
  home?: boolean;
  /** the big date; a finished course leaves it to its ticket */
  showDate?: boolean;
  /** the title; a finished course carries it on its pass */
  showTitle?: boolean;
}) {
  const { date, title, lede, home, showDate = true, showTitle = true } = props;
  const d = formatDate(date);
  return (
    <header className="masthead">
      <div className="topline">
        {home ? (
          <Link className="for home" to="/">
            우리의 데이트
          </Link>
        ) : (
          <span className="for">for you</span>
        )}
        <SoundToggle />
      </div>
      {showDate && (
        <p className="date" aria-label={d.full}>
          {d.md}
          <small>{d.dow}</small>
        </p>
      )}
      {showTitle && <h1>{title}</h1>}
      {lede && <p className="lede">{lede}</p>}
    </header>
  );
}

/** Course strip; the step named in `morph` takes part in the shared-element transition. */
export function Itinerary(props: {
  steps: StepSummary[];
  morph: string | null;
  /** the open step whose game is on screen */
  playing?: string | null;
}) {
  const { steps, morph, playing = null } = props;
  // five or more steps share a phone's width, so the strip tightens and the words get shorter
  const many = steps.length > 4;
  return (
    <ol
      className={`itin${many ? " many" : ""}`}
      style={many ? ({ "--n": steps.length } as CSSProperties) : undefined}
      aria-label="코스 진행 상황"
    >
      {steps.map((s) => (
        <li key={s.id} data-state={s.state} data-playing={s.id === playing || undefined}>
          <span className="t">{s.time || "—"}</span>
          <span className="label">{s.label}</span>
          <span className="v" style={s.id === morph ? { viewTransitionName: "picked" } : undefined}>
            {s.state !== "open"
              ? s.picked?.name
              : s.id === playing
                ? many
                  ? "지금"
                  : "고르는 중"
                : many
                  ? "고르기"
                  : "골라 줘"}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ResultSheet(props: {
  place: Place;
  index: number;
  kind: Kind;
  heading: string;
  rerollsLeft: number | null;
  onRetry: () => void;
  onConfirm: () => void;
}) {
  const { place, index, kind, heading, rerollsLeft, onRetry, onConfirm } = props;
  const nameRef = useRef<HTMLHeadingElement>(null);
  const tileRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  useReactive(tileRef, { tilt: 18, magnet: 3 });
  useEffect(() => {
    if (nameRef.current) scramble(nameRef.current, place.name);
    confirmRef.current?.focus({ preventScroll: true });
  }, [place.name]);
  return (
    <div className="scrim" role="dialog" aria-modal="true" aria-labelledby="res-name">
      <div className="sheet">
        <span className="label">{heading}</span>
        <div className="row" id="morph-src">
          <Tile ref={tileRef} index={index} kind={kind} image={place.image_url} className="r" />
          <div>
            <h3 id="res-name" ref={nameRef} />
            <p>{place.memo}</p>
          </div>
        </div>
        {place.map_url && (
          <div className="map">
            <MapChip href={place.map_url} />
          </div>
        )}
        <div className="actions">
          {rerollsLeft !== null && rerollsLeft > 0 && (
            <button className="btn" onClick={onRetry}>
              다시 하기 · {rerollsLeft}번
            </button>
          )}
          <button ref={confirmRef} className="btn accent" onClick={onConfirm}>
            이걸로 할래
          </button>
        </div>
      </div>
    </div>
  );
}

/** What a stop on the ticket shows: the planned place, the one they went to instead, or a
 * place they dropped by. */
type Spot = { name: string; memo: string; map_url: string; lat: number | null; lng: number | null };

/** Metres between two points on the earth. */
function metres(a: Spot, b: Spot) {
  const rad = Math.PI / 180;
  const dLat = ((b.lat ?? 0) - (a.lat ?? 0)) * rad;
  const dLng = ((b.lng ?? 0) - (a.lng ?? 0)) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat ?? 0) * rad) * Math.cos((b.lat ?? 0) * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** The day's route, stop to stop in a straight line: "2.4km", "800m", or "—" without places. */
function routeLength(spots: (Spot | null | undefined)[]) {
  const pts = spots.filter((p): p is Spot => !!p && p.lat !== null && p.lng !== null);
  if (pts.length < 2) return "—";
  let m = 0;
  for (let i = 1; i < pts.length; i++) m += metres(pts[i - 1], pts[i]);
  return m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)}m` : `${(m / 1000).toFixed(1)}km`;
}

/** Bar widths of the ticket's barcode: the same for the same ticket. */
function barsOf(seed: string) {
  let h = 7;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return Array.from({ length: 44 }, () => {
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    return { w: [1, 1, 2, 3][h % 4], gap: (h >>> 8) % 6 === 0 };
  });
}

interface Row {
  key: string;
  time: string;
  kind: Kind;
  label: string;
  place: Spot | null | undefined;
  skipped: boolean;
  step?: StepSummary;
  extra?: Extra;
}

/**
 * The finished course as a pass: the date, then stops / time / route at a glance, the day as a
 * timeline (as it went: changed stops read like any other, skipped ones are left out) and a
 * barcode to close it.
 */
export function Ticket({
  date,
  title,
  steps,
  dateRef,
  weather,
  extras = [],
  morph = null,
  map,
  album,
  fixing = false,
  onFix,
  onChange,
  onExtra,
}: {
  date: string;
  /** the course's name, on the pass like a flight's */
  title?: string;
  steps: StepSummary[];
  /** where the celebration bursts from when the course completes (the ticket's date) */
  dateRef?: Ref<HTMLParagraphElement>;
  /** the day's forecast: each stop shows its hour */
  weather?: WeatherReport;
  /** places they dropped by, shown after the stop each followed */
  extras?: Extra[];
  /** the step just picked: its name is where the result card lands */
  morph?: string | null;
  /** the day's route map, edge to edge above the timeline */
  map?: ReactNode;
  /** the day's album, in its own part of the pass */
  album?: ReactNode;
  /** whether the day is being fixed now, and how to start or end that (when allowed) */
  fixing?: boolean;
  onFix?: () => void;
  /** while fixing the day: each stop offers to record what really happened */
  onChange?: (s: StepSummary) => void;
  /** while fixing the day: edit a place they dropped by, or (null) add one */
  onExtra?: (e: Extra | null) => void;
}) {
  const d = formatDate(date);
  const ids = new Set(steps.map((s) => s.id));
  const extraRow = (e: Extra): Row => ({
    key: e.id,
    time: e.time,
    kind: e.kind,
    label: KIND_LABEL[e.kind] ?? "활동",
    place: e,
    skipped: false,
    extra: e,
  });
  // the day in order: each stop as it went, and after it the places they dropped by
  const rows: Row[] = [
    ...steps.flatMap((s) => {
      const a = s.actual;
      const row: Row = {
        key: s.id,
        time: s.time,
        kind: s.kind,
        label: s.label,
        place: a && !a.skipped ? a : s.picked,
        skipped: !!a?.skipped,
        step: s,
      };
      return [row, ...extras.filter((e) => e.after_step_id === s.id).map(extraRow)];
    }),
    ...extras.filter((e) => !e.after_step_id || !ids.has(e.after_step_id)).map(extraRow),
  ];
  const went = rows.filter((r) => !r.skipped);
  // while fixing, a skipped stop stays faintly so it can be put back
  const shown = onChange ? rows : went;
  const times = went
    .map((r) => r.time)
    .filter(Boolean)
    .sort();
  const span =
    times.length === 0
      ? "—"
      : times[0] === times[times.length - 1]
        ? times[0]
        : `${times[0]}–${times[times.length - 1]}`;
  const no = d.md.replace(".", "");

  return (
    <article className="ticket" aria-label="완성된 데이트 코스">
      <div className="head">
        <div className="pass-top">
          <span className="label">Course pass</span>
          <span className="label">No. {no}</span>
        </div>
        {title && <h1 className="pass-title">{title}</h1>}
        <div className="pass-when">
          <p className="date" aria-label={d.full} ref={dateRef}>
            {d.md}
            <small>{d.dow}</small>
          </p>
          <PassWeather report={weather} />
        </div>
        <dl className="pass-fields">
          <div>
            <dt className="label">Stops</dt>
            <dd>{went.length}곳</dd>
          </div>
          <div>
            <dt className="label">Time</dt>
            <dd>{span}</dd>
          </div>
          <div>
            <dt className="label">Route</dt>
            <dd>{routeLength(went.map((r) => r.place))}</dd>
          </div>
        </dl>
        <PassWeatherNote report={weather} />
      </div>
      <div className="tear" aria-hidden="true" />
      {map}
      <ol className="pass-route">
        {shown.map((r) => (
          <li key={r.key} className={r.skipped ? "skipped" : undefined}>
            <span className="tm">
              {r.time || "—"}
              <HourWeather report={weather} time={r.time} />
            </span>
            <span className="dot" aria-hidden="true">
              <Glyph kind={r.kind} />
            </span>
            <span className="what">
              <span className="label">{r.label}</span>
              <b
                style={r.step && r.step.id === morph ? { viewTransitionName: "picked" } : undefined}
              >
                {r.place?.name}
              </b>
              {r.place?.memo && <span className="memo">{r.place.memo}</span>}
              {r.place?.map_url && <MapChip href={r.place.map_url} />}
              {r.step && onChange && r.step.picked && (
                <button type="button" className="fix" onClick={() => r.step && onChange(r.step)}>
                  {r.skipped
                    ? "안 간 곳 · 되돌리기"
                    : r.step.actual
                      ? "다시 고치기"
                      : "여기 바뀌었어?"}
                </button>
              )}
              {r.extra && onExtra && (
                <button type="button" className="fix" onClick={() => r.extra && onExtra(r.extra)}>
                  고치기
                </button>
              )}
            </span>
          </li>
        ))}
        {onExtra && (
          <li className="add-extra">
            <button type="button" className="btn small ghost" onClick={() => onExtra(null)}>
              + 즉흥으로 들른 곳 추가
            </button>
          </li>
        )}
      </ol>
      {onFix && (
        <div className="pass-fixrow">
          <button type="button" className={`btn small ${fixing ? "ink" : "ghost"}`} onClick={onFix}>
            {fixing ? "다 고쳤어" : "당일에 바뀐 곳 고치기"}
          </button>
        </div>
      )}
      {album && (
        <>
          <div className="tear" aria-hidden="true" />
          <div className="pass-album">{album}</div>
        </>
      )}
      <div className="tear" aria-hidden="true" />
      <div className="pass-foot">
        <span className="barcode" aria-hidden="true">
          {barsOf(`${date}-${went.length}`).map((b, i) => (
            <i key={i} style={{ width: b.w, opacity: b.gap ? 0 : undefined }} />
          ))}
        </span>
        <span className="label pass-meta">Admit two · 우리 둘</span>
      </div>
    </article>
  );
}

export function Toast({ message, onDone }: { message: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDone, 3600);
    return () => clearTimeout(t);
  }, [message, onDone]);
  return message ? (
    <div className="toast" role="status">
      {message}
    </div>
  ) : null;
}

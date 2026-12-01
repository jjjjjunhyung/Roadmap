import { useEffect, useMemo, useRef, useState } from "react";

import { type Place, type StepSummary } from "../lib/api";
import { useConfig } from "../lib/config";
import { auraBase, two } from "../lib/look";

/* The slice of Naver's map script (maps.js v3) used here. */
type LatLng = object;
interface NaverMap {
  fitBounds(
    bounds: object,
    margin?: { top: number; right: number; bottom: number; left: number },
  ): void;
  getProjection(): {
    fromCoordToOffset(c: LatLng): { x: number; y: number };
    fromOffsetToCoord(p: object): LatLng;
  };
  getZoom(): number;
  setZoom(zoom: number, effect?: boolean): void;
  zoomBy?(delta: number, origin?: LatLng, effect?: boolean): void;
  destroy(): void;
}
interface NaverMarker {
  setZIndex(z: number): void;
  setIcon(icon: { content: HTMLElement; anchor: object }): void;
}
interface NaverMaps {
  Map: new (el: HTMLElement, options: Record<string, unknown>) => NaverMap;
  LatLng: new (lat: number, lng: number) => LatLng;
  LatLngBounds: new (sw: LatLng, ne: LatLng) => { extend(p: LatLng): void };
  Marker: new (options: Record<string, unknown>) => NaverMarker;
  Polyline: new (options: Record<string, unknown>) => object;
  Point: new (x: number, y: number) => object;
  Event: { addListener(target: object, type: string, fn: () => void): object };
}
declare global {
  interface Window {
    naver?: { maps?: NaverMaps };
    /** called by the map script when the client ID is refused for this domain */
    navermap_authFailure?: () => void;
  }
}

let loading: Promise<NaverMaps> | null = null;

function loadMaps(clientId: string): Promise<NaverMaps> {
  if (window.naver?.maps) return Promise.resolve(window.naver.maps);
  loading ??= new Promise<NaverMaps>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(clientId)}`;
    s.async = true;
    s.onload = () =>
      window.naver?.maps ? resolve(window.naver.maps) : reject(new Error("no naver.maps"));
    s.onerror = () => {
      loading = null;
      reject(new Error("map script failed"));
    };
    document.head.append(s);
  });
  return loading;
}

interface Stop {
  id: string;
  /** what the pin says: a course order ("1") or a card number ("03") */
  no: string;
  name: string;
  lat: number;
  lng: number;
  /** pin colour; the accent when absent */
  color?: string;
}

/** Half the badge: the marker is anchored on the badge's centre. */
const R = 14;

/** Numbered pin with the place name; built as DOM so names are never parsed as HTML. */
function pin(stop: Stop) {
  const el = document.createElement("div");
  el.className = "cm-pin";
  el.title = stop.name;
  const b = document.createElement("b");
  b.textContent = stop.no;
  if (stop.color) b.style.background = stop.color;
  const span = document.createElement("span");
  span.textContent = stop.name;
  el.append(b, span);
  return el;
}

type Box = { x1: number; y1: number; x2: number; y2: number };
const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

const located = (p: Place | null | undefined): p is Place & { lat: number; lng: number } =>
  !!p && p.lat !== null && p.lng !== null;

function useClientId() {
  return useConfig().data?.naver_map_client_id ?? null;
}

/**
 * A Naver map of `stops`. `route` joins them in order with a dashed line. Stops in `focus` are
 * drawn larger and always named; other names are laid out around them so they never cover a name
 * or another pin, and wait for the map to be zoomed in (or their pin tapped) when they would.
 */
function MapView(props: {
  clientId: string;
  stops: Stop[];
  route: boolean;
  focus?: string[];
  onFail: () => void;
}) {
  const { clientId, stops, route, focus = [], onFail } = props;
  const box = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLParagraphElement>(null);
  // the live map, so focus changes can restyle it without rebuilding
  const live = useRef<{
    pins: HTMLElement[];
    markers: NaverMarker[];
    layout: () => void;
  } | null>(null);
  const focusRef = useRef<string[]>(focus);

  useEffect(() => {
    const el = box.current;
    if (!el || stops.length === 0) return;
    let map: NaverMap | null = null;
    let unbind = () => {};
    let gone = false;
    window.navermap_authFailure = onFail;
    loadMaps(clientId)
      .then((maps) => {
        if (gone) return;
        const pts = stops.map((s) => new maps.LatLng(s.lat, s.lng));
        const m = new maps.Map(el, {
          center: pts[0],
          zoom: 16,
          zoomControl: false,
          scaleControl: false,
          mapDataControl: false,
          // the page scrolls past this map; a wheel over it shouldn't zoom it (pinches zoom: touch
          // through the map itself, trackpads through the handlers below)
          scrollWheel: false,
        });
        map = m;
        const pins = stops.map(pin);
        const markers = stops.map(
          (s, i) =>
            new maps.Marker({
              map: m,
              position: pts[i],
              title: s.name,
              icon: { content: pins[i], anchor: new maps.Point(R, R) },
            }),
        );
        if (route && pts.length > 1) {
          const accent = getComputedStyle(document.documentElement)
            .getPropertyValue("--accent")
            .trim();
          new maps.Polyline({
            map: m,
            path: pts,
            strokeColor: accent || "#9b1c34",
            strokeWeight: 3,
            strokeOpacity: 0.85,
            strokeStyle: "shortdash",
          });
        }

        // how far each pin is pushed off its place, so pins of places close together never sit
        // on one another ("dx,dy" in pixels, redone at every zoom)
        const shifts = stops.map(() => "0,0");
        const layout = () => {
          const focused = new Set(focusRef.current.filter((id) => stops.some((s) => s.id === id)));
          const proj = m.getProjection();
          const real = pts.map((p) => proj.fromCoordToOffset(p));
          const at = real.map((p) => ({ x: p.x, y: p.y }));
          const gap = 2 * R + 3;
          for (let pass = 0; pass < 10; pass++) {
            let moved = false;
            for (let a = 0; a < at.length; a++) {
              for (let b = a + 1; b < at.length; b++) {
                let dx = at[b].x - at[a].x;
                let dy = at[b].y - at[a].y;
                let d = Math.hypot(dx, dy);
                if (d >= gap) continue;
                if (d < 0.5) {
                  // the very same spot: fan them out around it
                  const angle = (b / at.length) * Math.PI * 2;
                  dx = Math.cos(angle);
                  dy = Math.sin(angle);
                  d = 1;
                }
                const push = (gap - d) / 2;
                at[a].x -= (dx / d) * push;
                at[a].y -= (dy / d) * push;
                at[b].x += (dx / d) * push;
                at[b].y += (dy / d) * push;
                moved = true;
              }
            }
            if (!moved) break;
          }
          at.forEach((p, i) => {
            const ox = Math.round(p.x - real[i].x);
            const oy = Math.round(p.y - real[i].y);
            const key = `${ox},${oy}`;
            if (shifts[i] === key) return;
            shifts[i] = key;
            markers[i].setIcon({ content: pins[i], anchor: new maps.Point(R - ox, R - oy) });
          });
          // every badge is an obstacle; names are placed focus first, then in order
          const badges: Box[] = at.map((p) => ({
            x1: p.x - R,
            y1: p.y - R,
            x2: p.x + R,
            y2: p.y + R,
          }));
          const placed: Box[] = [];
          const order = stops
            .map((_, i) => i)
            .sort(
              (a, b) =>
                Number(focused.has(stops[b].id)) - Number(focused.has(stops[a].id)) || a - b,
            );
          for (const i of order) {
            const p = pins[i];
            const isFocus = focused.has(stops[i].id);
            p.classList.toggle("focus", isFocus);
            p.classList.toggle("dim", focused.size > 0 && !isFocus);
            markers[i].setZIndex(isFocus ? 300 : p.classList.contains("tapped") ? 200 : 100);
            const label = p.querySelector("span");
            if (!label) continue;
            const r: Box = {
              x1: at[i].x - R + label.offsetLeft,
              y1: at[i].y - R + label.offsetTop,
              x2: at[i].x - R + label.offsetLeft + label.offsetWidth,
              y2: at[i].y - R + label.offsetTop + label.offsetHeight,
            };
            const clear =
              !placed.some((q) => overlaps(q, r)) &&
              !badges.some((q, j) => j !== i && overlaps(q, r));
            const show = isFocus || clear || p.classList.contains("tapped");
            p.classList.toggle("quiet", !show);
            if (show) placed.push(r);
          }
        };
        for (const p of pins)
          p.addEventListener("click", () => {
            p.classList.toggle("tapped");
            layout();
          });
        live.current = { pins, markers, layout };
        maps.Event.addListener(m, "idle", layout);

        // A trackpad pinch arrives as a ctrl+wheel (Chrome, Edge, Firefox) or as gesture events
        // (Safari on a Mac); with the wheel off the map would ignore it, so zoom by hand, around
        // the fingers. Plain scrolling still scrolls the page.
        const zoomAt = (step: number, x: number, y: number) => {
          const r = el.getBoundingClientRect();
          const at = m.getProjection().fromOffsetToCoord(new maps.Point(x - r.left, y - r.top));
          if (m.zoomBy) m.zoomBy(step, at, true);
          else m.setZoom(m.getZoom() + step, true);
        };
        // The wheel scrolls the page, so a page scrolled past the map never gets stuck in it. A
        // trackpad pinch (a ctrl+wheel) always zooms; a mouse wheel zooms with ⌘/Ctrl held, or
        // once the map has been clicked, until the pointer leaves it. Otherwise a hint says so.
        let pinched = 0;
        let rolled = 0;
        let lastStep = 0;
        let active = false;
        let hintTimer = 0;
        const showHint = () => {
          const h = hint.current;
          if (!h) return;
          h.classList.add("on");
          clearTimeout(hintTimer);
          hintTimer = window.setTimeout(() => h.classList.remove("on"), 1800);
        };
        const wheel = (e: WheelEvent) => {
          if (e.ctrlKey) {
            e.preventDefault(); // not the page's zoom
            pinched += e.deltaY;
            if (Math.abs(pinched) < 24) return;
            zoomAt(pinched < 0 ? 1 : -1, e.clientX, e.clientY);
            pinched = 0;
            return;
          }
          if (!active && !e.metaKey) {
            showHint();
            return;
          }
          e.preventDefault();
          const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
          // a mouse notch: a step each (not faster than the map can follow); a trackpad's many
          // small deltas: gathered into steps
          if (Math.abs(dy) >= 40) {
            const now = performance.now();
            if (now - lastStep < 90) return;
            lastStep = now;
            zoomAt(dy < 0 ? 1 : -1, e.clientX, e.clientY);
            return;
          }
          rolled += dy;
          if (Math.abs(rolled) < 60) return;
          zoomAt(rolled < 0 ? 1 : -1, e.clientX, e.clientY);
          rolled = 0;
        };
        const press = (e: PointerEvent) => {
          if (e.pointerType !== "mouse") return;
          active = true;
          el.classList.add("wheel-on");
          hint.current?.classList.remove("on");
        };
        const leave = () => {
          active = false;
          el.classList.remove("wheel-on");
        };
        el.addEventListener("pointerdown", press);
        el.addEventListener("pointerleave", leave);
        let startZoom = 0;
        const gestureStart = (e: Event) => {
          e.preventDefault();
          startZoom = m.getZoom();
        };
        const gestureChange = (e: Event) => {
          e.preventDefault();
          const g = e as Event & { scale: number; clientX: number; clientY: number };
          const target = Math.round(startZoom + Math.log2(g.scale || 1));
          if (target !== m.getZoom()) zoomAt(target - m.getZoom(), g.clientX, g.clientY);
        };
        el.addEventListener("wheel", wheel, { passive: false });
        // touch screens pinch through the map's own handling; gestures there would zoom twice
        const touch = "ontouchstart" in window;
        if (!touch) {
          el.addEventListener("gesturestart", gestureStart);
          el.addEventListener("gesturechange", gestureChange);
        }
        unbind = () => {
          clearTimeout(hintTimer);
          el.removeEventListener("pointerdown", press);
          el.removeEventListener("pointerleave", leave);
          el.removeEventListener("wheel", wheel);
          el.removeEventListener("gesturestart", gestureStart);
          el.removeEventListener("gesturechange", gestureChange);
        };

        if (pts.length > 1) {
          const bounds = new maps.LatLngBounds(pts[0], pts[0]);
          for (const p of pts) bounds.extend(p);
          // room on the right for the names
          m.fitBounds(bounds, { top: 40, right: 110, bottom: 40, left: 40 });
        }
        layout();
      })
      .catch(onFail);
    return () => {
      gone = true;
      live.current = null;
      unbind();
      map?.destroy();
    };
  }, [clientId, stops, route, onFail]);

  // restyle for the pair (or card) being looked at now
  const focusKey = focus.join(",");
  useEffect(() => {
    focusRef.current = focusKey ? focusKey.split(",") : [];
    live.current?.layout();
  }, [focusKey]);

  return (
    <div className="cm-wrap">
      <div className="cm-box" ref={box} />
      <p className="cm-hint" ref={hint} aria-live="polite">
        지도를 한 번 누르거나 {MOD} + 휠로 확대·축소
      </p>
    </div>
  );
}

/** The key that, held with the wheel, zooms the map: ⌘ on a Mac, Ctrl elsewhere. */
const MOD = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl";

/** The finished course under the ticket: one pin per step in order, joined by a dashed line. */
export function CourseMap({ steps, bare = false }: { steps: StepSummary[]; bare?: boolean }) {
  const clientId = useClientId();
  const [failed, setFailed] = useState(false);
  const stops = useMemo(
    () =>
      steps.flatMap((s, i): Stop[] =>
        located(s.picked)
          ? [
              {
                id: s.id,
                no: String(i + 1),
                name: s.picked.name,
                lat: s.picked.lat,
                lng: s.picked.lng,
              },
            ]
          : [],
      ),
    [steps],
  );
  const fail = useMemo(() => () => setFailed(true), []);
  if (!clientId || stops.length === 0 || failed) return null;
  // inside the course pass: the map alone, edge to edge
  if (bare)
    return (
      <div className="pass-map" aria-label="오늘의 동선 지도">
        <MapView clientId={clientId} stops={stops} route onFail={fail} />
      </div>
    );
  return (
    <section className="course-map" aria-label="오늘의 동선 지도">
      <span className="label">오늘의 동선</span>
      <MapView clientId={clientId} stops={stops} route onFail={fail} />
    </section>
  );
}

/**
 * Where this step's candidates are, open by default. Pins carry each card's number and colour,
 * and the places being compared right now (`focus`) stand out.
 */
export function CandidateMap(props: {
  candidates: Place[];
  indexOf: (p: Place) => number;
  focus: string[];
}) {
  const { candidates, indexOf, focus } = props;
  const clientId = useClientId();
  const [open, setOpen] = useState(true);
  const [failed, setFailed] = useState(false);
  const stops = useMemo(
    () =>
      candidates.flatMap((c): Stop[] =>
        located(c)
          ? [
              {
                id: c.id,
                no: two(indexOf(c)),
                name: c.name,
                lat: c.lat,
                lng: c.lng,
                color: auraBase(indexOf(c)),
              },
            ]
          : [],
      ),
    [candidates, indexOf],
  );
  const fail = useMemo(() => () => setFailed(true), []);
  if (!clientId || stops.length === 0 || failed) return null;
  return (
    <div className={`cand-map${open ? " open" : ""}`}>
      <div className="cand-map-head">
        <span className="label">후보 위치 · {stops.length}곳</span>
        <button className="map-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "접기" : "지도 보기"}
        </button>
      </div>
      {open && (
        <>
          <MapView clientId={clientId} stops={stops} route={false} focus={focus} onFail={fail} />
          <p className="hint cm-hint">
            핀 번호는 카드 번호와 같아 · 지금 고르는 곳이 크게 보여 · 핀을 누르면 이름
          </p>
        </>
      )}
    </div>
  );
}

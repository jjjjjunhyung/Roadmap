import { useEffect, useRef, useState } from "react";

import {
  type Moment,
  type MomentInput,
  type Mood,
  errorMessage,
  momentApi,
  momentPhotoUrl,
} from "../lib/api";
import { haptic, sfx } from "../lib/feel";
import { formatDate } from "../lib/look";
import { shrink } from "../lib/photo";

const MOODS: { id: Exclude<Mood, "">; label: string }[] = [
  { id: "hug", label: "토닥토닥" },
  { id: "heart", label: "좋은 날" },
  { id: "cake", label: "축하" },
  { id: "cup", label: "잠깐" },
  { id: "moon", label: "밤 산책" },
];

const PATHS: Record<Exclude<Mood, "">, string> = {
  hug: "M8 11.5V6.8a1.4 1.4 0 0 1 2.8 0V11M10.8 10.5V5.4a1.4 1.4 0 0 1 2.8 0v5.1M13.6 10.5V6.4a1.4 1.4 0 0 1 2.8 0v6.1M16.4 11.6a1.4 1.4 0 0 1 2.8 0v3.2a6.2 6.2 0 0 1-6.2 6.2h-.8a6 6 0 0 1-5-2.7l-2.5-3.8a1.4 1.4 0 0 1 2.3-1.6L8 14.5",
  heart:
    "M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.1 4.3 2.4h2c.7-1.3 2.2-2.4 4.3-2.4 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z",
  cake: "M4 21h16M5 21v-7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7M5 16c1.2 1 2.3 1 3.5 0s2.3-1 3.5 0 2.3 1 3.5 0 2.3-1 3.5 0M12 12V8M12 5.5c.8-.8.8-1.7 0-2.5-.8.8-.8 1.7 0 2.5z",
  cup: "M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3c0 2 1.5 2 1.5 4M12 3c0 2 1.5 2 1.5 4",
  moon: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
};

function MoodIcon({ mood }: { mood: Exclude<Mood, ""> }) {
  return (
    <svg
      className={`mood-icon${mood === "heart" ? " fill" : ""}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d={PATHS[mood]} />
    </svg>
  );
}

const PIN =
  "M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z";

/**
 * A day they simply met, as one slim line between the dates: the date, its mood (or a dot), the
 * title and a first photo. With more to tell it opens to the note, the photos and the place;
 * "⋯" edits it.
 */
export function MomentCard({ mo, onEdit }: { mo: Moment; onEdit: (mo: Moment) => void }) {
  const [open, setOpen] = useState(false);
  const d = formatDate(mo.date);
  const more = !!(mo.memo || mo.photos.length || mo.place);
  const label = MOODS.find((m) => m.id === mo.mood)?.label;
  return (
    <li className={`moment${open ? " open" : ""}`}>
      <div className="mo-row">
        <button
          type="button"
          className="mo-main"
          aria-expanded={more ? open : undefined}
          onClick={() => {
            if (!more) return;
            sfx.tick();
            setOpen((o) => !o);
          }}
        >
          <span className="mo-date" aria-label={d.full}>
            <b>{d.md}</b>
            <small>{d.dow}</small>
          </span>
          <span className="mo-mood" title={label}>
            {mo.mood ? <MoodIcon mood={mo.mood} /> : <i className="mo-dot" />}
          </span>
          <span className="mo-t">
            <b>{mo.title}</b>
            {mo.memo && <span>{mo.memo}</span>}
          </span>
          {mo.photos[0] && !open && (
            <img src={momentPhotoUrl(mo.photos[0], true)} alt="" loading="lazy" decoding="async" />
          )}
        </button>
        <button
          type="button"
          className="mo-menu"
          aria-label={`${mo.title} 고치기`}
          onClick={() => onEdit(mo)}
        >
          ⋯
        </button>
      </div>
      {open && (
        <div className="mo-more">
          {mo.photos.length > 0 && (
            <div className="mo-photos">
              {mo.photos.map((id) => (
                <a key={id} href={momentPhotoUrl(id)} target="_blank" rel="noreferrer">
                  <img src={momentPhotoUrl(id, true)} alt="" loading="lazy" decoding="async" />
                </a>
              ))}
            </div>
          )}
          {mo.place &&
            (mo.map_url ? (
              <a className="mo-place" href={mo.map_url} target="_blank" rel="noreferrer">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={PIN} />
                </svg>
                {mo.place}
              </a>
            ) : (
              <span className="mo-place">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={PIN} />
                </svg>
                {mo.place}
              </span>
            ))}
        </div>
      )}
    </li>
  );
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const looksLikeLink = (s: string) => /^https?:\/\//i.test(s.trim()) || /naver\.me\//i.test(s);
const MAX_PHOTOS = 4;

/**
 * Recording a day they met: a date and a title are enough; a mood, a note, photos and a place
 * (a name, or a Naver Map link that names it) may follow. Editing one can also remove it.
 */
export function MomentSheet(props: {
  moment: Moment | null;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { moment, onSaved, onClose } = props;
  const [date, setDate] = useState(moment?.date ?? today());
  const [title, setTitle] = useState(moment?.title ?? "");
  const [mood, setMood] = useState<Mood>(moment?.mood ?? "");
  const [memo, setMemo] = useState(moment?.memo ?? "");
  const firstPlace = moment?.place || moment?.map_url || "";
  const [place, setPlace] = useState(firstPlace);
  const [kept, setKept] = useState<string[]>(moment?.photos ?? []);
  const [added, setAdded] = useState<{ file: File; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const addedRef = useRef(added);

  useEffect(() => {
    addedRef.current = added;
  }, [added]);
  // previews are object URLs: let them go with the sheet
  useEffect(() => () => addedRef.current.forEach((a) => URL.revokeObjectURL(a.url)), []);

  const room = MAX_PHOTOS - kept.length - added.length;

  const save = async () => {
    setBusy(true);
    setNote(null);
    const where: Pick<MomentInput, "place" | "map_url"> =
      place === firstPlace
        ? { place: moment?.place ?? "", map_url: moment?.map_url ?? "" }
        : looksLikeLink(place)
          ? { place: "", map_url: place.trim() }
          : { place, map_url: "" };
    const body: MomentInput = { date, title, mood, memo, ...where };
    try {
      let m = moment ? await momentApi.edit(moment.id, body) : await momentApi.add(body);
      for (const a of added) m = await momentApi.addPhoto(m.id, await shrink(a.file));
      sfx.chime();
      haptic([10, 30, 16]);
      onSaved();
    } catch (e) {
      setNote(errorMessage(e));
      setBusy(false);
    }
  };

  const dropKept = async (id: string) => {
    try {
      await momentApi.removePhoto(id);
      setKept((k) => k.filter((x) => x !== id));
    } catch (e) {
      setNote(errorMessage(e));
    }
  };

  const removeDay = async () => {
    if (!moment || !confirm("이 날을 지울까? 사진도 함께 지워져.")) return;
    setBusy(true);
    try {
      await momentApi.remove(moment.id);
      onSaved();
    } catch (e) {
      setNote(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="scrim" role="dialog" aria-modal="true" aria-labelledby="mo-title">
      <form
        className="sheet moment-sheet"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <span className="label">만난 날</span>
        <h3 id="mo-title">{moment ? "만난 날 고치기" : "오늘 하루를 남겨 둘까?"}</h3>
        <div className="ms-two">
          <label className="ms-field">
            <span>날짜</span>
            <input
              className="input"
              type="date"
              value={date}
              required
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label className="ms-field">
            <span>제목</span>
            <input
              className="input"
              value={title}
              maxLength={30}
              required
              placeholder="지원이 힘든날"
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        </div>
        <div className="ms-field">
          <span>기분 (선택)</span>
          <div className="moods" role="group" aria-label="기분">
            {MOODS.map((m) => (
              <button
                key={m.id}
                type="button"
                className="mood-pick"
                aria-pressed={mood === m.id}
                onClick={() => setMood((cur) => (cur === m.id ? "" : m.id))}
              >
                <MoodIcon mood={m.id} />
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <label className="ms-field">
          <span>메모 (선택)</span>
          <textarea
            className="input"
            value={memo}
            maxLength={200}
            rows={2}
            onChange={(e) => setMemo(e.target.value)}
          />
        </label>
        <div className="ms-field">
          <span>사진 (선택 · {MAX_PHOTOS}장까지)</span>
          <div className="ms-photos">
            {kept.map((id) => (
              <span key={id} className="ms-photo">
                <img src={momentPhotoUrl(id, true)} alt="" />
                <button type="button" aria-label="이 사진 빼기" onClick={() => void dropKept(id)}>
                  ✕
                </button>
              </span>
            ))}
            {added.map((a) => (
              <span key={a.url} className="ms-photo">
                <img src={a.url} alt="" />
                <button
                  type="button"
                  aria-label="이 사진 빼기"
                  onClick={() => {
                    URL.revokeObjectURL(a.url);
                    setAdded((list) => list.filter((x) => x !== a));
                  }}
                >
                  ✕
                </button>
              </span>
            ))}
            {room > 0 && (
              <button
                type="button"
                className="ms-add"
                aria-label="사진 더하기"
                onClick={() => file.current?.click()}
              >
                +
              </button>
            )}
            <input
              ref={file}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                const picked = [...(e.currentTarget.files ?? [])].slice(0, room);
                setAdded((list) => [
                  ...list,
                  ...picked.map((f) => ({ file: f, url: URL.createObjectURL(f) })),
                ]);
                e.currentTarget.value = "";
              }}
            />
          </div>
        </div>
        <label className="ms-field">
          <span>장소 (선택)</span>
          <input
            className="input"
            value={place}
            maxLength={500}
            placeholder="장소 이름 또는 네이버 지도 링크"
            onChange={(e) => setPlace(e.target.value)}
          />
        </label>
        {note && <p className="dc-note">{note}</p>}
        <div className="actions">
          {moment && (
            <button type="button" className="btn" disabled={busy} onClick={() => void removeDay()}>
              지우기
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            닫기
          </button>
          <button className="btn accent" disabled={busy || !title.trim() || !date}>
            {busy ? "남기는 중…" : moment ? "고치기" : "남기기"}
          </button>
        </div>
      </form>
    </div>
  );
}

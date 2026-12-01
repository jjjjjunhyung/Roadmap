//! Days they met without a course ("지원이 힘든날"): one line in the archive between the dates.
//! Only a date and a title are needed; a mood, a note, a place and up to four photos may follow.
//! Everything here is behind the birthday (see `archive`), like the album.

use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use serde::{Deserialize, Serialize};

use crate::{
    AppState, album, archive,
    error::{AppError, Result, bad},
    naver, validate as v,
};

/// The moods a day can carry (the web app draws each as an icon).
const MOODS: &[&str] = &["", "hug", "heart", "cake", "cup", "moon"];
const MAX_PHOTOS: i64 = 4;
const MAX_UPLOAD: usize = 15 * 1024 * 1024;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/archive/moments", get(list).post(add))
        .route("/archive/moments/{id}", put(edit).delete(remove))
        .route(
            "/archive/moments/{id}/photos",
            post(add_photo).layer(DefaultBodyLimit::max(MAX_UPLOAD)),
        )
        .route(
            "/archive/moment-photos/{id}",
            get(full).delete(remove_photo),
        )
        .route("/archive/moment-photos/{id}/thumb", get(thumb))
}

#[derive(Serialize, sqlx::FromRow)]
struct Row {
    id: String,
    date: String,
    title: String,
    mood: String,
    memo: String,
    place: String,
    map_url: String,
}

#[derive(Serialize)]
pub struct Moment {
    #[serde(flatten)]
    row: Row,
    /// photo ids, oldest first (served at /api/archive/moment-photos/{id}[/thumb])
    photos: Vec<String>,
}

async fn load(st: &AppState, id: Option<&str>) -> Result<Vec<Moment>> {
    let rows = sqlx::query_as::<_, Row>(
        "SELECT id, date, title, mood, memo, place, map_url FROM moments \
         WHERE ?1 IS NULL OR id = ?1 ORDER BY date DESC, created_at DESC",
    )
    .bind(id)
    .fetch_all(&st.db)
    .await?;
    let photos = sqlx::query_as::<_, (String, String)>(
        "SELECT moment_id, id FROM moment_photos ORDER BY created_at, rowid",
    )
    .fetch_all(&st.db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| Moment {
            photos: photos
                .iter()
                .filter(|(m, _)| *m == row.id)
                .map(|(_, p)| p.clone())
                .collect(),
            row,
        })
        .collect())
}

async fn one(st: &AppState, id: &str) -> Result<Moment> {
    load(st, Some(id))
        .await?
        .pop()
        .ok_or(AppError::NotFound("만난 날을 찾을 수 없어"))
}

async fn list(State(st): State<AppState>, headers: HeaderMap) -> Result<Response> {
    archive::require(&st, &headers)?;
    Ok(archive::private(
        Json(load(&st, None).await?).into_response(),
    ))
}

#[derive(Deserialize)]
struct Input {
    date: String,
    title: String,
    #[serde(default)]
    mood: String,
    #[serde(default)]
    memo: String,
    /// a place's name; left empty, a Naver Map link fills it
    #[serde(default)]
    place: String,
    #[serde(default)]
    map_url: String,
}

/// Checked values; a Naver Map link names the place when no name was typed.
async fn values(x: Input) -> Result<(String, String, String, String, String, String)> {
    let date = v::date(&x.date)?;
    let title = v::text(&x.title, "제목", 30)?;
    let mood = v::one_of(x.mood.trim(), MOODS, "기분")?;
    let memo = v::optional_text(&x.memo, "메모", 200)?;
    let map_url = v::map_url(&x.map_url)?;
    let mut place = v::optional_text(&x.place, "장소 이름", 30)?;
    if place.is_empty() && !map_url.is_empty() {
        place = naver::place(&map_url)
            .await
            .name
            .map(|n| n.chars().take(30).collect())
            .unwrap_or_default();
    }
    Ok((date, title, mood, memo, place, map_url))
}

async fn add(
    State(st): State<AppState>,
    headers: HeaderMap,
    Json(x): Json<Input>,
) -> Result<(StatusCode, Json<Moment>)> {
    archive::require(&st, &headers)?;
    let (date, title, mood, memo, place, map_url) = values(x).await?;
    let id: String = sqlx::query_scalar(
        "INSERT INTO moments (date, title, mood, memo, place, map_url) VALUES (?, ?, ?, ?, ?, ?) \
         RETURNING id",
    )
    .bind(&date)
    .bind(&title)
    .bind(&mood)
    .bind(&memo)
    .bind(&place)
    .bind(&map_url)
    .fetch_one(&st.db)
    .await?;
    Ok((StatusCode::CREATED, Json(one(&st, &id).await?)))
}

async fn edit(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(x): Json<Input>,
) -> Result<Json<Moment>> {
    archive::require(&st, &headers)?;
    let (date, title, mood, memo, place, map_url) = values(x).await?;
    let done = sqlx::query(
        "UPDATE moments SET date = ?, title = ?, mood = ?, memo = ?, place = ?, map_url = ? \
         WHERE id = ?",
    )
    .bind(&date)
    .bind(&title)
    .bind(&mood)
    .bind(&memo)
    .bind(&place)
    .bind(&map_url)
    .bind(&id)
    .execute(&st.db)
    .await?;
    if done.rows_affected() == 0 {
        return Err(AppError::NotFound("만난 날을 찾을 수 없어"));
    }
    Ok(Json(one(&st, &id).await?))
}

/// Removing a day removes its photos for good, like the album's.
async fn remove(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    archive::require(&st, &headers)?;
    let mut tx = st.db.begin().await?;
    sqlx::query("DELETE FROM moment_photos WHERE moment_id = ?")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    let done = sqlx::query("DELETE FROM moments WHERE id = ?")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    if done.rows_affected() == 0 {
        return Err(AppError::NotFound("만난 날을 찾을 수 없어"));
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn add_photo(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Moment>> {
    archive::require(&st, &headers)?;
    if body.is_empty() {
        return Err(bad("사진을 골라 줘"));
    }
    let count: Option<i64> = sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM moment_photos WHERE moment_id = m.id) FROM moments m \
         WHERE m.id = ?",
    )
    .bind(&id)
    .fetch_optional(&st.db)
    .await?;
    match count {
        None => return Err(AppError::NotFound("만난 날을 찾을 수 없어")),
        Some(n) if n >= MAX_PHOTOS => {
            return Err(bad(format!("사진은 {MAX_PHOTOS}장까지 붙일 수 있어")));
        }
        _ => {}
    }
    let p = tokio::task::spawn_blocking(move || album::process(&body))
        .await
        .map_err(|e| AppError::Internal(e.into()))??;
    sqlx::query(
        "INSERT INTO moment_photos (moment_id, width, height, full, thumb) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(p.width as i64)
    .bind(p.height as i64)
    .bind(p.full)
    .bind(p.thumb)
    .execute(&st.db)
    .await?;
    Ok(Json(one(&st, &id).await?))
}

async fn remove_photo(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    archive::require(&st, &headers)?;
    let done = sqlx::query("DELETE FROM moment_photos WHERE id = ?")
        .bind(&id)
        .execute(&st.db)
        .await?;
    if done.rows_affected() == 0 {
        return Err(AppError::NotFound("사진을 찾을 수 없어"));
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn bytes_of(st: &AppState, id: &str, thumb: bool) -> Result<Vec<u8>> {
    let sql = if thumb {
        "SELECT thumb FROM moment_photos WHERE id = ?"
    } else {
        "SELECT full FROM moment_photos WHERE id = ?"
    };
    sqlx::query_scalar::<_, Vec<u8>>(sql)
        .bind(id)
        .fetch_optional(&st.db)
        .await?
        .ok_or(AppError::NotFound("사진을 찾을 수 없어"))
}

async fn full(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Response> {
    archive::require(&st, &headers)?;
    Ok(album::image_response(bytes_of(&st, &id, false).await?))
}

async fn thumb(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Response> {
    archive::require(&st, &headers)?;
    Ok(album::image_response(bytes_of(&st, &id, true).await?))
}

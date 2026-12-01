use axum::{
    Json,
    extract::{Path, State},
};
use axum_extra::extract::cookie::CookieJar;

use crate::{
    error::AppError,
    jmap::{ActionRequest, ActionResponse},
    routes::auth::resolve_slot_credentials,
    state::AppState,
};

pub async fn post_actions(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
    Json(payload): Json<ActionRequest>,
) -> Result<Json<ActionResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let res = state
        .jmap
        .execute_action(&email, &password, &payload)
        .await?;
    Ok(Json(res))
}

use std::convert::Infallible;
use std::time::Duration;

use axum::{
    extract::{Path, State},
    response::sse::{Event, KeepAlive, Sse},
};
use axum_extra::extract::cookie::CookieJar;
use futures_util::{StreamExt, stream::Stream};

use crate::{error::AppError, routes::auth::resolve_slot_credentials, state::AppState};

pub async fn stream_events(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let upstream_resp = state.jmap.open_event_stream(&email, &password).await?;

    let byte_stream = upstream_resp.bytes_stream();

    let state_stream = futures_util::stream::unfold(
        (byte_stream, String::new(), String::from("message")),
        |(mut stream, mut buf, mut current_event)| async move {
            loop {
                // Drain complete lines from buffer
                while let Some(pos) = buf.find('\n') {
                    let line = buf[..pos].trim_end_matches('\r').to_string();
                    buf.drain(..=pos);

                    if line.is_empty() {
                        current_event = String::from("message");
                        continue;
                    }
                    if let Some(ev) = line.strip_prefix("event:") {
                        current_event = ev.trim().to_string();
                    } else if let Some(data) = line.strip_prefix("data:") {
                        let payload = data.trim().to_string();
                        if !payload.is_empty() {
                            let event_name = if current_event.is_empty() {
                                "state".to_string()
                            } else {
                                current_event.clone()
                            };
                            return Some((
                                Ok(Event::default().event(event_name).data(payload)),
                                (stream, buf, current_event),
                            ));
                        }
                    }
                }

                match stream.next().await {
                    Some(Ok(chunk)) => {
                        let text = String::from_utf8_lossy(&chunk);
                        buf.push_str(&text);
                    }
                    Some(Err(err)) => {
                        tracing::debug!(error = %err, "Upstream JMAP SSE stream ended");
                        return None;
                    }
                    None => return None,
                }
            }
        },
    );

    Ok(Sse::new(state_stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(20))
            .text("keepalive"),
    ))
}

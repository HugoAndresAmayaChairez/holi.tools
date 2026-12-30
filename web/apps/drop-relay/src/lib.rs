//! Introduces the devices of a Holi Drop room. Each room is one Durable Object
//! that knows who is connected, by number, and passes on messages it cannot
//! read. Files and chat never come here: they go between the devices.
use holi_room::relay::{bye, is_key, FromDevice, FromRelay, Why, MAX_MESSAGE, MAX_MINUTES, MAX_PEOPLE};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use worker::*;

/// Messages a socket may send at once, and how many it earns back per second.
const BURST: f64 = 200.0;
const REFILL: f64 = 20.0;
/// A room with nobody in it waits this long for someone to come back.
const EMPTY_MS: u64 = 10 * 60_000;
/// Long enough for a big file on a slow line.
const TURN_SECONDS: u32 = 2 * 3600;

fn now() -> u64 {
    Date::now().as_millis()
}

#[event(fetch)]
async fn fetch(req: Request, env: Env, _ctx: Context) -> Result<Response> {
    let origin = req.headers().get("Origin")?.unwrap_or_default();
    if !env.var("ORIGINS")?.to_string().split(',').any(|one| one == origin) {
        return Response::error("Forbidden", 403);
    }
    let reply = |status: u16| with_headers(Response::empty()?.with_status(status), &origin);
    let who = req.headers().get("CF-Connecting-IP")?.unwrap_or_else(|| "local".into());
    if !env.rate_limiter("LIMIT")?.limit(who).await?.success {
        return reply(429);
    }
    let path = req.path();
    if let Some(code) = path.strip_prefix("/room/") {
        if holi_room::read_code(code).as_deref() != Some(code) {
            return reply(404);
        }
        let room = env.durable_object("ROOMS")?.get_by_name(code)?;
        let answer = room.fetch_with_request(req).await?;
        return if answer.status_code() == 101 { Ok(answer) } else { reply(answer.status_code()) };
    }
    if path != "/turn" {
        return reply(404);
    }
    if req.method() != Method::Post {
        return reply(405);
    }
    match turn(&env).await? {
        Some(servers) => with_headers(Response::from_json(&servers)?, &origin),
        None => reply(503),
    }
}

fn with_headers(mut response: Response, origin: &str) -> Result<Response> {
    let headers = response.headers_mut();
    headers.set("Access-Control-Allow-Origin", origin)?;
    headers.set("Vary", "Origin")?;
    headers.set("Cache-Control", "no-store")?;
    Ok(response)
}

/// Credentials for the paid relay, while it is set up and today's budget lasts.
async fn turn(env: &Env) -> Result<Option<serde_json::Value>> {
    let (Ok(id), Ok(token)) = (env.secret("TURN_KEY_ID"), env.secret("TURN_KEY_API_TOKEN")) else {
        return Ok(None);
    };
    let budget = env.durable_object("BUDGET")?.get_by_name("turn")?;
    if budget.fetch_with_str("https://budget/take").await?.status_code() != 200 {
        return Ok(None);
    }
    let headers = Headers::new();
    headers.set("Authorization", &format!("Bearer {token}"))?;
    headers.set("Content-Type", "application/json")?;
    let mut init = RequestInit::new();
    init.with_method(Method::Post)
        .with_headers(headers)
        .with_body(Some(format!("{{\"ttl\":{TURN_SECONDS}}}").into()));
    let url = format!("https://rtc.live.cloudflare.com/v1/turn/keys/{id}/credentials/generate-ice-servers");
    let mut made = Fetch::Request(Request::new_with_init(&url, &init)?).send().await?;
    if !(200..300).contains(&made.status_code()) {
        return Ok(None);
    }
    made.json().await.map(Some)
}

/// What outlives a sleep of the room. The code and the password are not here.
#[derive(Serialize, Deserialize)]
struct Open {
    /// Whoever holds it leads.
    key: String,
    lead: Option<u32>,
    until: u64,
    last: u32,
    #[serde(default)]
    kicks: u32,
}

/// Kept with each socket. Number 0 has not joined yet.
#[derive(Serialize, Deserialize)]
struct Seat {
    id: u32,
    tokens: f64,
    at: u64,
}

fn seat(socket: &WebSocket) -> Seat {
    let kept = socket.deserialize_attachment().ok().flatten();
    kept.unwrap_or(Seat { id: 0, tokens: 0.0, at: now() })
}
/// A socket that is closing may refuse: its device will come back on its own.
fn tell(socket: &WebSocket, message: &FromRelay) {
    let _ = socket.send(message);
}
fn bye(socket: &WebSocket, code: u16) {
    let _ = socket.close(Some(code), None::<String>);
}

#[durable_object]
pub struct Room {
    state: State,
}

impl DurableObject for Room {
    fn new(state: State, _env: Env) -> Self {
        // Devices ask whether they are still connected. Answering does not wake the room.
        if let Ok(pair) = WebSocketRequestResponsePair::new("ping", "pong") {
            state.set_websocket_auto_response(&pair);
        }
        Self { state }
    }

    async fn fetch(&self, req: Request) -> Result<Response> {
        if req.headers().get("Upgrade")?.as_deref() != Some("websocket") {
            let status = if self.open().await?.is_some() { 204 } else { 404 };
            return Ok(Response::empty()?.with_status(status));
        }
        if self.state.get_websockets().len() >= MAX_PEOPLE * 2 {
            return Response::error("Full", 429);
        }
        let pair = WebSocketPair::new()?;
        // Hibernation: an idle room costs nothing while its sockets stay open.
        self.state.accept_web_socket(&pair.server);
        pair.server.serialize_attachment(Seat { id: 0, tokens: BURST, at: now() })?;
        Response::from_websocket(pair.client)
    }

    async fn websocket_message(&self, socket: WebSocket, message: WebSocketIncomingMessage) -> Result<()> {
        let WebSocketIncomingMessage::String(text) = message else {
            return Ok(bye(&socket, 1003));
        };
        if text.len() > MAX_MESSAGE {
            return Ok(bye(&socket, 1009));
        }
        let mut seat = seat(&socket);
        let time = now();
        seat.tokens = BURST.min(seat.tokens + time.saturating_sub(seat.at) as f64 / 1000.0 * REFILL) - 1.0;
        seat.at = time;
        if seat.tokens < 0.0 {
            return Ok(bye(&socket, 1008));
        }
        socket.serialize_attachment(&seat)?;
        let Ok(message) = serde_json::from_str::<FromDevice>(&text) else {
            return Ok(());
        };
        let open = self.open().await?;
        match (message, open) {
            (FromDevice::Create { key, minutes }, None) if seat.id == 0 && is_key(&key) => {
                let until = time + u64::from(minutes.clamp(1, MAX_MINUTES)) * 60_000;
                let open = Open { key: key.clone(), lead: None, until, last: 0, kicks: 0 };
                self.enter(&socket, seat, open, Some(key)).await
            }
            (FromDevice::Create { .. }, _) if seat.id == 0 => Ok(refuse(&socket, Why::Taken)),
            (FromDevice::Join { .. }, None) if seat.id == 0 => Ok(refuse(&socket, Why::Missing)),
            (FromDevice::Join { key }, Some(open)) if seat.id == 0 => {
                if self.people().len() >= MAX_PEOPLE {
                    return Ok(refuse(&socket, Why::Full));
                }
                self.enter(&socket, seat, open, key).await
            }
            (FromDevice::To { id, data }, Some(_)) if seat.id != 0 => {
                if let Some(other) = self.find(id) {
                    tell(&other, &FromRelay::From { id: seat.id, data });
                }
                Ok(())
            }
            (message, Some(open)) if seat.id != 0 && open.lead == Some(seat.id) => self.lead(message, open).await,
            _ => Ok(()),
        }
    }

    async fn websocket_close(&self, socket: WebSocket, _code: usize, _reason: String, _clean: bool) -> Result<()> {
        // First say goodbye to the rest: a closed socket no longer tells who it was.
        self.left(&socket).await?;
        bye(&socket, 1000);
        Ok(())
    }
    async fn websocket_error(&self, socket: WebSocket, _error: Error) -> Result<()> {
        self.left(&socket).await
    }

    async fn alarm(&self) -> Result<Response> {
        match self.open().await? {
            Some(open) if !self.people().is_empty() => self.wake_at(open.until).await?,
            _ => self.shut(bye::EXPIRED).await?,
        }
        Response::empty()
    }
}

fn refuse(socket: &WebSocket, why: Why) {
    tell(socket, &FromRelay::No { why });
    bye(socket, bye::REFUSED);
}

impl Room {
    async fn open(&self) -> Result<Option<Open>> {
        let open: Option<Open> = self.state.storage().get("open").await?;
        // The alarm may run a little late.
        Ok(open.filter(|open| open.until > now()))
    }
    fn people(&self) -> Vec<(u32, WebSocket)> {
        let all = self.state.get_websockets().into_iter();
        all.map(|socket| (seat(&socket).id, socket)).filter(|(id, _)| *id != 0).collect()
    }
    fn find(&self, id: u32) -> Option<WebSocket> {
        self.people().into_iter().find(|(other, _)| *other == id).map(|(_, socket)| socket)
    }
    fn announce(&self, message: &FromRelay) {
        for (_, socket) in self.people() {
            tell(&socket, message);
        }
    }

    async fn enter(&self, socket: &WebSocket, seat: Seat, mut open: Open, key: Option<String>) -> Result<()> {
        open.last += 1;
        let you = open.last;
        let leads = key.as_deref() == Some(open.key.as_str());
        if leads {
            open.lead = Some(you);
        }
        let people = self.people();
        socket.serialize_attachment(Seat { id: you, ..seat })?;
        self.state.storage().put("open", &open).await?;
        self.wake_at(open.until).await?;
        for (_, other) in &people {
            tell(other, &FromRelay::In { id: you });
            if leads {
                tell(other, &FromRelay::Lead { id: you, key: None });
            }
        }
        let people = people.into_iter().map(|(id, _)| id).collect();
        tell(socket, &FromRelay::Welcome { you, people, lead: open.lead, until: open.until, kicks: open.kicks });
        Ok(())
    }

    /// Things only the leader may ask for.
    async fn lead(&self, message: FromDevice, mut open: Open) -> Result<()> {
        match message {
            FromDevice::Close => self.shut(bye::CLOSED).await,
            FromDevice::Kick { id } if open.lead != Some(id) => {
                if let Some(other) = self.find(id) {
                    other.serialize_attachment(Seat { id: 0, tokens: 0.0, at: now() })?;
                    bye(&other, bye::KICKED);
                }
                // Also when they had just left: the leader changes the password either way.
                open.kicks += 1;
                self.state.storage().put("open", &open).await?;
                self.announce(&FromRelay::Out { id, kicked: true, kicks: open.kicks });
                Ok(())
            }
            FromDevice::Lead { id } if open.lead != Some(id) => {
                let Some(other) = self.find(id) else {
                    return Ok(());
                };
                // A new key, so the previous leader cannot take it back.
                let mut bytes = [0u8; 16];
                getrandom::getrandom(&mut bytes).map_err(|_| Error::from("random"))?;
                open.key = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
                open.lead = Some(id);
                self.state.storage().put("open", &open).await?;
                self.announce(&FromRelay::Lead { id, key: None });
                tell(&other, &FromRelay::Lead { id, key: Some(open.key) });
                Ok(())
            }
            _ => Ok(()),
        }
    }

    async fn left(&self, socket: &WebSocket) -> Result<()> {
        let id = seat(socket).id;
        if id == 0 {
            return Ok(());
        }
        socket.serialize_attachment(Seat { id: 0, tokens: 0.0, at: now() })?;
        let Some(mut open) = self.open().await? else {
            return Ok(());
        };
        self.announce(&FromRelay::Out { id, kicked: false, kicks: open.kicks });
        if open.lead == Some(id) {
            open.lead = None;
            self.state.storage().put("open", &open).await?;
        }
        if self.people().is_empty() {
            self.wake_at(open.until.min(now() + EMPTY_MS)).await?;
        }
        Ok(())
    }

    async fn shut(&self, code: u16) -> Result<()> {
        self.state.storage().delete_alarm().await?;
        self.state.storage().delete_all().await?;
        for socket in self.state.get_websockets() {
            let _ = socket.serialize_attachment(Seat { id: 0, tokens: 0.0, at: now() });
            bye(&socket, code);
        }
        Ok(())
    }
    async fn wake_at(&self, time: u64) -> Result<()> {
        self.state.storage().set_alarm(Duration::from_millis(time.saturating_sub(now()))).await
    }
}

/// Counts how many TURN credentials were handed out today.
#[durable_object]
pub struct Budget {
    state: State,
    env: Env,
}

impl DurableObject for Budget {
    fn new(state: State, env: Env) -> Self {
        Self { state, env }
    }
    async fn fetch(&self, _req: Request) -> Result<Response> {
        let most: u32 = self.env.var("TURN_PER_DAY")?.to_string().parse().unwrap_or(0);
        let today = now() / 86_400_000;
        let (day, used) = self.state.storage().get::<(u64, u32)>("turn").await?.unwrap_or((today, 0));
        let used = if day == today { used } else { 0 };
        if used >= most {
            return Response::empty().map(|response| response.with_status(503));
        }
        self.state.storage().put("turn", (today, used + 1)).await?;
        Response::empty().map(|response| response.with_status(200))
    }
}

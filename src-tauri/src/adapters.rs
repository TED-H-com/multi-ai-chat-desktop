use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock, RwLock};
use tauri::{Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

use crate::settings;

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(untagged)]
pub enum Detector {
    Selector(String),
    Detailed(DetectorObject),
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DetectorObject {
    pub selector: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_includes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_excludes: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct Adapter {
    #[serde(rename = "schemaVersion")]
    pub schema_version: u32,
    #[serde(rename = "adapterVersion")]
    pub adapter_version: u32,
    // Only the host orders installations. Neither a download nor a cache can supply this.
    #[serde(rename = "hostRevision", skip_deserializing)]
    host_revision: u64,
    pub provider: String,
    #[serde(rename = "displayName")]
    pub display_name: String,
    pub urls: AdapterUrls,
    #[serde(rename = "inputSelectors")]
    pub input_selectors: Vec<String>,
    #[serde(rename = "sendButtonSelectors")]
    pub send_button_selectors: Vec<String>,
    #[serde(rename = "responseSelectors")]
    pub response_selectors: Vec<String>,
    #[serde(rename = "loginDetectors")]
    pub login_detectors: Vec<String>,
    #[serde(rename = "loggedOutDetectors", default)]
    pub logged_out_detectors: Vec<Detector>,
    #[serde(rename = "thinkingDetectors", default)]
    pub thinking_detectors: Vec<Detector>,
    #[serde(rename = "stopButtonSelectors", default)]
    pub stop_button_selectors: Vec<String>,
    #[serde(rename = "inputStrategy")]
    pub input_strategy: String,
    #[serde(rename = "sendStrategy")]
    pub send_strategy: String,
    pub timing: AdapterTiming,
}

// The engine supplies defaults for omitted keys. Keep compatible extensions and
// accept integer-valued JSON numbers such as 1000.0.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AdapterTiming {
    #[serde(skip_serializing_if = "Option::is_none")]
    done_delay_ms: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    chunk_debounce_ms: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    status_interval_ms: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    backup_poll_ms: Option<f64>,
    #[serde(flatten)]
    extra: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct AdapterUrls {
    pub app: String,
    pub login: String,
    #[serde(rename = "match")]
    pub match_patterns: Vec<String>,
    #[serde(rename = "ssoMatch", default)]
    pub sso_match: Vec<String>,
}

static ADAPTERS: OnceLock<HashMap<String, Adapter>> = OnceLock::new();
static BROKEN_ADAPTERS: OnceLock<HashSet<String>> = OnceLock::new();
static OVERRIDES: OnceLock<RwLock<Overrides>> = OnceLock::new();

const ADAPTER_FETCH_CAP: usize = 64 * 1024;
const REPORT_CAP: usize = 10 * 1024;
// Includes the local source and bundle metadata and reserialized fields.
const ADAPTER_CACHE_CAP: usize = 2 * ADAPTER_FETCH_CAP;
const DEFAULT_ADAPTER_BASE: &str =
    "https://raw.githubusercontent.com/TED-H-com/multi-ai-chat-desktop/main/adapters";

#[derive(Clone, Debug, Hash, PartialEq, Eq)]
pub(crate) struct AdapterSource {
    base: String,
    channel: String,
}

impl AdapterSource {
    // A local cache key only. A change of Rust's hash implementation can cause
    // a cache miss, which safely falls back to the bundle on upgrade.
    fn cache_id(&self) -> u64 {
        use std::hash::{DefaultHasher, Hash, Hasher};
        let mut key = DefaultHasher::new();
        self.hash(&mut key);
        key.finish()
    }

    pub(crate) fn from_settings(settings: &serde_json::Value) -> Self {
        let value = |key: &str| {
            settings
                .get(key)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
        };
        let base = value("adapterBaseUrl");
        let base = if base.is_empty() {
            DEFAULT_ADAPTER_BASE
        } else {
            base
        };
        let normalized = tauri::Url::parse(base);
        Self {
            base: normalized
                .as_ref()
                .map(|url| url.as_str())
                .unwrap_or(base)
                .trim_end_matches('/')
                .to_string(),
            channel: value("adapterChannel").to_string(),
        }
    }
}

#[derive(Default)]
struct Overrides {
    source: Option<Arc<AdapterSource>>,
    // Dropping the sender cancels outstanding requests for the old source.
    refresh: Option<tokio::sync::watch::Sender<()>>,
    revision: u64,
    entries: HashMap<String, Adapter>,
    pending_live: HashMap<String, u64>,
}

impl Overrides {
    fn record_push(&mut self, adapter: &Adapter) {
        if self
            .pending_live
            .get(&adapter.provider)
            .is_some_and(|revision| *revision <= adapter.host_revision)
        {
            self.pending_live.remove(&adapter.provider);
        }
    }

    fn select(&mut self, source: AdapterSource) -> (Arc<AdapterSource>, HashMap<String, Adapter>) {
        if let Some(current) = &self.source {
            if **current == source {
                return (current.clone(), HashMap::new());
            }
        }
        let source = Arc::new(source);
        self.source = Some(source.clone());
        self.refresh = None;
        self.revision += 1;
        for provider in self.entries.keys() {
            self.pending_live.insert(provider.clone(), self.revision);
        }
        (source, std::mem::take(&mut self.entries))
    }

    fn begin_refresh(
        &mut self,
        source: &Arc<AdapterSource>,
    ) -> Option<tokio::sync::watch::Receiver<()>> {
        if !self.is_current(source) {
            return None;
        }
        let sender = self
            .refresh
            .get_or_insert_with(|| tokio::sync::watch::channel(()).0);
        // A live receiver owns the whole sweep. Coalesce timer ticks until
        // that sweep ends, including its downgrade-authorized downloads.
        (sender.receiver_count() == 0).then(|| sender.subscribe())
    }

    fn is_current(&self, source: &Arc<AdapterSource>) -> bool {
        // A -> B -> A must also invalidate an outstanding fetch from the first A.
        self.source
            .as_ref()
            .is_some_and(|active| Arc::ptr_eq(active, source))
    }

    fn install(&mut self, adapter: Adapter) {
        self.revision += 1;
        self.pending_live
            .insert(adapter.provider.clone(), self.revision);
        self.entries.insert(adapter.provider.clone(), adapter);
    }

    fn get(&self, provider: &str) -> Option<Adapter> {
        let mut adapter = self
            .entries
            .get(provider)
            .or_else(|| adapters().get(provider))?
            .clone();
        adapter.host_revision = self.revision;
        Some(adapter)
    }
}

fn overrides() -> &'static RwLock<Overrides> {
    OVERRIDES.get_or_init(|| RwLock::new(Overrides::default()))
}

fn bundled_version(provider: &str) -> u32 {
    adapters()
        .get(provider)
        .map(|adapter| adapter.adapter_version)
        .unwrap_or(0)
}

fn download_decision(
    state: &Overrides,
    adapter: &Adapter,
    allow_downgrade: bool,
) -> Option<&'static str> {
    let Some(active) = state.entries.get(&adapter.provider) else {
        return apply_decision(
            adapter.adapter_version,
            bundled_version(&adapter.provider),
            allow_downgrade,
        );
    };
    // Compare the typed downloads before get() stamps the current host revision.
    // A mirror can repair a cached selector without bumping its version.
    if adapter.adapter_version == active.adapter_version && adapter != active {
        return Some("updated");
    }
    apply_decision(
        adapter.adapter_version,
        active.adapter_version,
        allow_downgrade,
    )
}

#[tauri::command]
pub async fn adapter_push(
    app: tauri::AppHandle,
    webview: tauri::Webview,
    provider: String,
) -> Result<(), String> {
    crate::webviews::ensure_control_webview(&webview)?;
    crate::webviews::push_engine_and_adapter(&app, &provider)
}

// The callback can be replaced by the page. Return provenance separately
// using the exact adapter snapshot passed to the collector.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportReply {
    raw: String,
    app_version: String,
    adapter_version: u32,
    selector_counts: [usize; 4],
}

#[tauri::command]
pub async fn report_broken(
    app: tauri::AppHandle,
    webview: tauri::Webview,
    provider: String,
) -> Result<ReportReply, String> {
    crate::webviews::ensure_control_webview(&webview)?;
    let adapter = get_adapter(&provider)?;
    let adapter_json = serde_json::to_string(&adapter).map_err(|error| error.to_string())?;
    let app_version = serde_json::to_string(&app.package_info().version.to_string())
        .map_err(|error| error.to_string())?;
    let js = report_script(&adapter_json, &app_version);
    let raw = checked_report(
        crate::webviews::eval_provider_with_callback_from_control(&app, &provider, &js).await?,
    )?;
    Ok(ReportReply {
        raw,
        app_version: app.package_info().version.to_string(),
        adapter_version: adapter.adapter_version,
        selector_counts: [
            adapter.input_selectors.len(),
            adapter.send_button_selectors.len(),
            adapter.response_selectors.len(),
            adapter.login_detectors.len(),
        ],
    })
}

fn report_script(adapter_json: &str, app_version: &str) -> String {
    // Return a snapshot of the checked object, never the original (possibly mutable)
    // collector result. The callback transport serializes this value itself.
    format!(
        r#"(() => {{
            try {{
                const report = window.__MAC_REPORT__?.collect({adapter_json}, {app_version});
                const text = JSON.stringify(report);
                if (!text || text.length > {REPORT_CAP} ||
                    new TextEncoder().encode(text).byteLength > {REPORT_CAP}) return null;
                return JSON.parse(text);
            }} catch {{ return null; }}
        }})()"#
    )
}

fn checked_report(raw: String) -> Result<String, String> {
    let unavailable = || "diagnostics unavailable - open the provider and try again".to_string();
    // A native serializer can expand one ASCII byte into six (\u003C).
    // Bound that representation before parsing. The UI still expects 10 KiB.
    if raw.len() > 6 * REPORT_CAP + 64 || matches!(raw.trim(), "" | "null") {
        return Err(unavailable());
    }
    if raw.len() <= REPORT_CAP {
        return Ok(raw);
    }
    let report: serde_json::Value = serde_json::from_str(&raw).map_err(|_| unavailable())?;
    let compact = serde_json::to_string(&report).map_err(|_| unavailable())?;
    (compact.len() <= REPORT_CAP)
        .then_some(compact)
        .ok_or_else(unavailable)
}

#[tauri::command]
pub async fn open_adapter_issue(
    app: tauri::AppHandle,
    webview: tauri::Webview,
    provider: String,
    body: String,
) -> Result<(), String> {
    crate::webviews::ensure_control_webview(&webview)?;
    let title = format!("[adapter-broken] {provider}");
    let mut url =
        tauri::Url::parse("https://github.com/TED-H-com/multi-ai-chat-desktop/issues/new")
            .map_err(|error| error.to_string())?;
    url.query_pairs_mut()
        .append_pair("labels", "adapter-broken")
        .append_pair("title", &title)
        .append_pair("body", &body);
    let url = url.to_string();
    const MAX_ISSUE_URL: usize = 7500; // GitHub issue-prefill URL ceiling is ~8 KB
    if url.len() > MAX_ISSUE_URL {
        return Err(
            "report is too large to prefill a GitHub issue - please file it manually".to_string(),
        );
    }
    if url.starts_with("https://") {
        app.opener()
            .open_url(url.as_str(), None::<&str>)
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

pub(crate) fn get_adapter(provider: &str) -> Result<Adapter, String> {
    overrides()
        .read()
        .map_err(|_| "adapter state poisoned".to_string())?
        .get(provider)
        .ok_or_else(|| format!("unknown provider: {provider}"))
}

pub(crate) fn all_provider_states() -> Vec<String> {
    let mut providers = vec!["chatgpt", "claude", "gemini", "grok", "meta"]
        .into_iter()
        .map(str::to_string)
        .collect::<Vec<_>>();
    providers.sort();
    providers
}

pub(crate) fn broken_adapters() -> HashSet<String> {
    init_adapters();
    BROKEN_ADAPTERS.get().cloned().unwrap_or_default()
}

fn adapters() -> &'static HashMap<String, Adapter> {
    init_adapters();
    ADAPTERS.get().expect("adapters OnceLock initialized")
}

fn init_adapters() {
    if ADAPTERS.get().is_some() {
        return;
    }
    let mut map = HashMap::new();
    let mut broken = HashSet::new();
    for (provider, text) in [
        ("chatgpt", include_str!("../../adapters/chatgpt.json")),
        ("claude", include_str!("../../adapters/claude.json")),
        ("gemini", include_str!("../../adapters/gemini.json")),
        ("grok", include_str!("../../adapters/grok.json")),
        ("meta", include_str!("../../adapters/meta.json")),
    ] {
        match serde_json::from_str::<Adapter>(text)
            .map_err(|error| error.to_string())
            .and_then(|adapter| {
                validate_adapter(&adapter)?;
                Ok(adapter)
            }) {
            Ok(adapter) => {
                map.insert(provider.to_string(), adapter);
            }
            Err(error) => {
                eprintln!("[MAC adapters] bundled adapter {provider} invalid: {error}");
                broken.insert(provider.to_string());
            }
        }
    }
    let _ = BROKEN_ADAPTERS.set(broken);
    let _ = ADAPTERS.set(map);
}

pub(crate) fn validate_adapter(adapter: &Adapter) -> Result<(), String> {
    if !matches!(adapter.schema_version, 1 | 2) {
        return Err("unsupported schemaVersion".into());
    }
    if adapter.schema_version == 1
        && adapter
            .logged_out_detectors
            .iter()
            .any(|detector| matches!(detector, Detector::Detailed(_)))
    {
        return Err("loggedOutDetectors object form requires schemaVersion 2".into());
    }
    if adapter.adapter_version == 0 {
        return Err("adapterVersion must be positive".into());
    }
    let timing = &adapter.timing;
    for (name, value, min) in [
        ("doneDelayMs", timing.done_delay_ms, 0.0),
        ("chunkDebounceMs", timing.chunk_debounce_ms, 0.0),
        ("statusIntervalMs", timing.status_interval_ms, 1000.0),
        ("backupPollMs", timing.backup_poll_ms, 1000.0),
    ] {
        // Browser timers use signed 32-bit millisecond delays.
        if value.is_some_and(|ms| ms.fract() != 0.0 || ms < min || ms > i32::MAX as f64) {
            return Err(format!("invalid timing.{name}"));
        }
    }
    if adapter.urls.match_patterns.is_empty() {
        return Err("urls.match must be non-empty".into());
    }
    for (name, values) in [
        ("inputSelectors", &adapter.input_selectors),
        ("sendButtonSelectors", &adapter.send_button_selectors),
        ("responseSelectors", &adapter.response_selectors),
        ("loginDetectors", &adapter.login_detectors),
    ] {
        if values.is_empty() {
            return Err(format!("{name} must be non-empty"));
        }
        for selector in values {
            validate_selector(name, selector)?;
        }
    }
    validate_detectors("loggedOutDetectors", &adapter.logged_out_detectors)?;
    validate_detectors("thinkingDetectors", &adapter.thinking_detectors)?;
    for selector in &adapter.stop_button_selectors {
        validate_selector("stopButtonSelectors", selector)?;
    }
    if !matches!(
        adapter.input_strategy.as_str(),
        "default" | "prosemirror-paste" | "quill-angular"
    ) {
        return Err("invalid inputStrategy".into());
    }
    if !matches!(adapter.send_strategy.as_str(), "click" | "enter") {
        return Err("invalid sendStrategy".into());
    }
    for (name, value) in [
        ("urls.app", adapter.urls.app.as_str()),
        ("urls.login", adapter.urls.login.as_str()),
    ] {
        if value.trim().ends_with("/*") || tauri::Url::parse(value).is_err() {
            return Err(format!("{name}: expected an absolute navigation URL"));
        }
        parse_adapter_url_scope(value).map_err(|error| format!("{name}: {error}"))?;
    }
    for (name, values) in [
        ("urls.match", &adapter.urls.match_patterns),
        ("urls.ssoMatch", &adapter.urls.sso_match),
    ] {
        for value in values {
            parse_adapter_url_scope(value).map_err(|error| format!("{name}: {error}"))?;
        }
    }
    Ok(())
}

fn validate_selector(name: &str, selector: &str) -> Result<(), String> {
    if selector.trim().is_empty() {
        return Err(format!("{name} selector must be non-empty"));
    }
    // Reject punctuation alone (e.g. "["), without balancing brackets in quoted
    // values or escapes. Complete CSS parsing belongs to the WebView.
    if !selector.bytes().any(|byte| {
        !byte.is_ascii()
            || byte.is_ascii_alphanumeric()
            || matches!(byte, b'_' | b'-' | b'\\' | b'*' | b'&')
    }) {
        return Err(format!("{name} lacks a selector"));
    }
    Ok(())
}

fn validate_detectors(name: &str, detectors: &[Detector]) -> Result<(), String> {
    for detector in detectors {
        match detector {
            Detector::Selector(selector) => validate_selector(name, selector)?,
            Detector::Detailed(detector) => {
                validate_selector(name, &detector.selector)?;
                for value in [&detector.text_includes, &detector.text_excludes]
                    .into_iter()
                    .flatten()
                {
                    if value.trim().is_empty() {
                        return Err(format!("{name} text filters must be non-empty"));
                    }
                }
            }
        }
    }
    Ok(())
}

fn validate_downloaded_adapter(provider: &str, adapter: &Adapter) -> Result<(), String> {
    validate_adapter(adapter)?;
    if adapter.provider != provider {
        return Err("provider mismatch".into());
    }
    let bundled = adapters()
        .get(provider)
        .ok_or_else(|| format!("missing bundled adapter: {provider}"))?;
    ensure_url_scope_within(
        "urls.app",
        std::slice::from_ref(&adapter.urls.app),
        std::slice::from_ref(&bundled.urls.app),
    )?;
    ensure_url_scope_within(
        "urls.login",
        std::slice::from_ref(&adapter.urls.login),
        std::slice::from_ref(&bundled.urls.login),
    )?;
    ensure_url_scope_within(
        "urls.match",
        &adapter.urls.match_patterns,
        &bundled.urls.match_patterns,
    )?;
    ensure_url_scope_within(
        "urls.ssoMatch",
        &adapter.urls.sso_match,
        &bundled.urls.sso_match,
    )?;
    Ok(())
}

fn ensure_url_scope_within(
    field: &str,
    candidates: &[String],
    bundled: &[String],
) -> Result<(), String> {
    let bundled_scopes = bundled
        .iter()
        .map(|value| parse_adapter_url_scope(value))
        .collect::<Result<Vec<_>, _>>()?;
    for value in candidates {
        let candidate = parse_adapter_url_scope(value)?;
        let allowed = bundled_scopes.iter().any(|scope| {
            candidate.host == scope.host
                && (scope.path == "/" || path_matches_prefix(&scope.path, &candidate.path))
        });
        if !allowed {
            return Err(format!("{field} expands bundled URL scope: {value}"));
        }
    }
    Ok(())
}

#[derive(Debug, PartialEq, Eq)]
struct AdapterUrlScope {
    host: String,
    path: String,
}

fn parse_adapter_url_scope(value: &str) -> Result<AdapterUrlScope, String> {
    let value = value.trim();
    if value.is_empty() {
        return Err("URL scope must not be empty".into());
    }
    let wildcard = value.ends_with("/*");
    let base = value.strip_suffix("/*").unwrap_or(value);
    let normalized = if base.starts_with("https://") {
        base.to_string()
    } else if wildcard && !base.contains('/') {
        format!("https://{base}")
    } else {
        return Err(format!("URL scope must use https: {value}"));
    };
    let url = tauri::Url::parse(&normalized).map_err(|_| format!("invalid URL scope: {value}"))?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(format!("invalid HTTPS URL scope: {value}"));
    }
    if wildcard && url.path() != "/" {
        return Err(format!("wildcard URL scope must target a host: {value}"));
    }
    Ok(AdapterUrlScope {
        host: url.host_str().unwrap_or_default().to_ascii_lowercase(),
        path: if wildcard {
            "/".to_string()
        } else {
            url.path().to_string()
        },
    })
}

fn app_hosts_from_adapter(adapter: &Adapter) -> Result<Vec<String>, String> {
    let mut hosts: Vec<String> = Vec::new();
    for pattern in &adapter.urls.match_patterns {
        let scope =
            parse_adapter_url_scope(pattern).map_err(|error| format!("urls.match: {error}"))?;
        if !hosts.contains(&scope.host) {
            hosts.push(scope.host);
        }
    }
    let login = parse_adapter_url_scope(&adapter.urls.login)
        .map_err(|error| format!("urls.login: {error}"))?;
    if !hosts.contains(&login.host) {
        hosts.push(login.host);
    }
    Ok(hosts)
}

/// Exact hosts of the provider's own app surface (`urls.match` plus the login URL's host). The
/// document-start bridge is scoped to these hosts so SSO/auth documents stay stock: rotating
/// `document.title` or patching `history` on an identity-provider page interferes with login
/// flows and their embedded challenge widgets.
pub(crate) fn app_hosts_for_provider(provider: &str) -> Result<Vec<String>, String> {
    app_hosts_from_adapter(&get_adapter(provider)?)
}

pub(crate) fn url_allowed_for_provider(provider: &str, url: &tauri::Url) -> Result<bool, String> {
    let adapter = get_adapter(provider)?;
    if login_url_matches(&adapter.urls.login, url) {
        return Ok(true);
    }
    if adapter
        .urls
        .match_patterns
        .iter()
        .any(|pattern| url_matches(pattern, url))
    {
        return Ok(true);
    }
    Ok(false)
}

pub(crate) fn url_allowed_for_sso(provider: &str, url: &tauri::Url) -> Result<bool, String> {
    const SHARED: &[&str] = &[
        "accounts.google.com",
        "accounts.youtube.com",
        "appleid.apple.com",
        "login.microsoftonline.com",
        "login.live.com",
        "github.com",
    ];
    if !plain_https_url(url) {
        return Ok(false);
    }
    // Regional Google sign-in keeps the shape rule that v1.9.8 shipped. An explicit host list
    // would strand users whose sign-in passes through a regional host nobody has recorded yet.
    let host = url.host_str().unwrap_or_default();
    if SHARED.contains(&host) || is_accounts_google_cctld(host) {
        return Ok(true);
    }
    let adapter = get_adapter(provider)?;
    Ok(adapter
        .urls
        .sso_match
        .iter()
        .any(|pattern| url_matches(pattern, url)))
}

/// Bounded Google regional login hosts:
///   accounts.google.com.<ccTLD>  (e.g. accounts.google.com.tw)
///   accounts.google.<ccTLD>      (e.g. accounts.google.de)
/// A ccTLD is a SINGLE 2-char lowercase-ascii label (ISO 3166-1 alpha-2). Restricting to exactly 2
/// chars covers every real ccTLD while rejecting 3-char gTLDs (accounts.google.net/.org). Rejects
/// spoofs like accounts.google.evil.com, accounts.google.com.tw.evil.net, accounts.google.co.uk.evil.
fn is_accounts_google_cctld(host: &str) -> bool {
    if let Some(rest) = host.strip_prefix("accounts.google.com.") {
        return is_single_cctld_label(rest);
    }
    if let Some(rest) = host.strip_prefix("accounts.google.") {
        return is_single_cctld_label(rest);
    }
    false
}

fn is_single_cctld_label(s: &str) -> bool {
    s.len() == 2 && s.chars().all(|c| c.is_ascii_lowercase())
}

pub(crate) fn gemini_sorry_navigation_active(provider: &str, url: &tauri::Url) -> bool {
    provider == "gemini" && url_matches("https://www.google.com/sorry", url)
}

pub(crate) fn url_matches_provider_app(provider: &str, url: &tauri::Url) -> Result<bool, String> {
    let adapter = get_adapter(provider)?;
    Ok(adapter
        .urls
        .match_patterns
        .iter()
        .any(|pattern| url_matches(pattern, url)))
}

fn build_source_url(base: Option<&str>, provider: &str) -> Result<String, String> {
    let url = match base {
        Some(base) => format!("{}/{provider}.json", base.trim_end_matches('/')),
        None => format!("{DEFAULT_ADAPTER_BASE}/{provider}.json"),
    };
    if !url.starts_with("https://") {
        return Err(format!("adapter base URL must be https: {url}"));
    }
    Ok(url)
}

/// Returns Some(kind) if the fetched version should be applied; None to skip.
fn apply_decision(fetched: u32, current: u32, allow_downgrade: bool) -> Option<&'static str> {
    if fetched > current || (allow_downgrade && fetched == current) {
        Some("updated")
    } else if fetched == current {
        None
    } else if allow_downgrade {
        Some("downgraded")
    } else {
        None
    }
}

fn url_matches(pattern: &str, url: &tauri::Url) -> bool {
    if !plain_https_url(url) {
        return false;
    }
    if let Some(prefix) = pattern.strip_suffix("/*") {
        let host = url.host_str().unwrap_or_default();
        let prefix = prefix.trim_start_matches("https://");
        host == prefix
    } else {
        tauri::Url::parse(pattern).ok().is_some_and(|expected| {
            expected.scheme() == "https"
                && expected.host_str() == url.host_str()
                && path_matches_prefix(expected.path(), url.path())
        })
    }
}

fn plain_https_url(url: &tauri::Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
}

fn path_matches_prefix(expected: &str, actual: &str) -> bool {
    actual == expected
        || actual
            .strip_prefix(expected)
            .is_some_and(|suffix| suffix.starts_with('/'))
}

fn cache_path(app: &tauri::AppHandle, provider: &str) -> Result<std::path::PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("adapters-cache")
        .join(format!("{provider}.v2.json")))
}

// Keep provenance outside the adapter payload. Legacy raw JSON has no trusted source.
#[derive(Serialize, Deserialize)]
struct CacheEntry {
    source_id: u64,
    bundled_version: u32,
    adapter: Adapter,
}

fn cached_adapter(provider: &str, source: &AdapterSource, text: &str) -> Option<Adapter> {
    let entry: CacheEntry = serde_json::from_str(text).ok()?;
    if entry.source_id != source.cache_id() {
        return None;
    }
    validate_downloaded_adapter(provider, &entry.adapter).ok()?;
    // An explicit downgrade is sticky only for the bundle that authorized it.
    let bundled = bundled_version(provider);
    (entry.adapter.adapter_version >= bundled || entry.bundled_version == bundled)
        .then_some(entry.adapter)
}

fn hydrate_from_cache(app: &tauri::AppHandle, provider: &str, source: &AdapterSource) {
    let Ok(path) = cache_path(app, provider) else {
        return;
    };
    let Some(adapter) = read_cached_adapter(&path, provider, source) else {
        return;
    };
    let mut state = overrides().write().unwrap();
    if state
        .entries
        .get(provider)
        .is_some_and(|active| active.adapter_version >= adapter.adapter_version)
    {
        return;
    }
    state.install(adapter);
    drop(state);
    if push_live(app, provider).is_err() {
        emit_notice(app, provider, "push-failed", None);
    }
}

fn read_cached_adapter(
    path: &std::path::Path,
    provider: &str,
    source: &AdapterSource,
) -> Option<Adapter> {
    let text = settings::read_bounded(path, ADAPTER_CACHE_CAP).ok()?;
    cached_adapter(provider, source, &text)
}

fn push_live(app: &tauri::AppHandle, provider: &str) -> Result<(), String> {
    if app.get_webview(&format!("ai-{provider}")).is_none() {
        return Ok(());
    }
    crate::webviews::push_adapter(app, provider, true)
}

pub(crate) fn record_adapter_push(adapter: &Adapter) {
    overrides().write().unwrap().record_push(adapter);
}

// A blocked page can recover without a fresh HELLO. Fetch the current adapter
// at delivery time, even if a delayed Grok driver adopted an older revision.
pub(crate) fn retry_pending_live(app: &tauri::AppHandle, provider: &str) {
    let pending = overrides()
        .read()
        .unwrap()
        .pending_live
        .contains_key(provider);
    if pending && push_live(app, provider).is_err() {
        emit_notice(app, provider, "push-failed", None);
    }
}

fn adapter_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|error| error.to_string())
}

async fn fetch_adapter_text(url: &str) -> Result<String, String> {
    let mut response = adapter_client()?
        .get(url)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "fetch {}: {}",
            status.as_u16(),
            status.canonical_reason().unwrap_or("error")
        ));
    }
    if let Some(len) = response.content_length() {
        if len > ADAPTER_FETCH_CAP as u64 {
            return Err(format!("adapter file too large: {len} bytes"));
        }
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
        append_adapter_chunk(&mut body, &chunk)?;
    }
    String::from_utf8(body).map_err(|error| error.to_string())
}

fn append_adapter_chunk(bytes: &mut Vec<u8>, chunk: &[u8]) -> Result<(), String> {
    if chunk.len() > ADAPTER_FETCH_CAP - bytes.len() {
        return Err("adapter file too large".into());
    }
    bytes.extend_from_slice(chunk);
    Ok(())
}

fn emit_notice(app: &tauri::AppHandle, provider: &str, kind: &str, version: Option<u32>) {
    let payload = serde_json::json!({
        "provider": provider,
        "kind": kind,
        "message": "",
        "version": version,
    });
    let _ = app.emit_to("main", "adapter://notice", payload);
}

async fn refresh_one(
    app: &tauri::AppHandle,
    provider: &str,
    source: &Arc<AdapterSource>,
    allow_downgrade: bool,
) {
    let url = match build_source_url(Some(&source.base), provider) {
        Ok(url) => url,
        Err(_) => {
            if allow_downgrade {
                emit_notice(app, provider, "fetch-failed", None);
            }
            return;
        }
    };

    let result = fetch_adapter_text(&url).await.map(|text| {
        let adapter: Adapter = serde_json::from_str(&text).map_err(|error| error.to_string())?;
        validate_downloaded_adapter(provider, &adapter)?;
        Ok::<_, String>(adapter)
    });
    // Settings replacement and the entire checked commit share this short critical section.
    let Ok(_guard) = settings::lock_provider_lifecycle() else {
        return;
    };
    if !overrides().read().unwrap().is_current(source) {
        return;
    }
    let adapter = match result {
        Ok(Ok(adapter)) => adapter,
        Ok(Err(_)) => {
            emit_notice(app, provider, "validation-failed", None);
            return;
        }
        Err(_) => {
            if allow_downgrade {
                emit_notice(app, provider, "fetch-failed", None);
            }
            return;
        }
    };
    let Some(kind) = download_decision(&overrides().read().unwrap(), &adapter, allow_downgrade)
    else {
        return;
    };

    let version = adapter.adapter_version;
    let entry = CacheEntry {
        source_id: source.cache_id(),
        bundled_version: bundled_version(provider),
        adapter,
    };
    let applied = apply_download(
        entry,
        |entry| {
            let path = cache_path(app, provider)?;
            let bytes = serde_json::to_vec(entry).map_err(|error| error.to_string())?;
            settings::check_write_size(&bytes, ADAPTER_CACHE_CAP)?;
            settings::write_atomic(&path, &bytes)
        },
        |adapter| {
            overrides().write().unwrap().install(adapter);
            push_live(app, provider)
        },
    );
    match applied {
        Ok(()) => emit_notice(app, provider, kind, Some(version)),
        Err(failure) => emit_notice(app, provider, failure, None),
    }
}

fn apply_download(
    entry: CacheEntry,
    persist: impl FnOnce(&CacheEntry) -> Result<(), String>,
    install_and_push: impl FnOnce(Adapter) -> Result<(), String>,
) -> Result<(), &'static str> {
    persist(&entry).map_err(|_| "cache-failed")?;
    install_and_push(entry.adapter).map_err(|_| "push-failed")
}

// Caller holds the lifecycle lock, including across the successful settings replacement.
fn select_source(
    app: &tauri::AppHandle,
    source: AdapterSource,
) -> Option<(Arc<AdapterSource>, tokio::sync::watch::Receiver<()>)> {
    let (selected, removed) = overrides().write().unwrap().select(source);
    for (provider, old) in removed {
        // Revoke the old source even if the next download fails or has the same version.
        let version = bundled_version(&provider);
        if push_live(app, &provider).is_err() {
            emit_notice(app, &provider, "push-failed", None);
        } else if version < old.adapter_version {
            emit_notice(app, &provider, "downgraded", Some(version));
        }
    }
    // Reserve before releasing the lifecycle lock so a timer cannot preempt
    // an explicit switch while its task is waiting to be scheduled.
    let cancelled = overrides().write().unwrap().begin_refresh(&selected)?;
    Some((selected, cancelled))
}

fn discard_other_source(path: &std::path::Path, source: &AdapterSource) {
    let matches = settings::read_bounded(path, ADAPTER_CACHE_CAP)
        .ok()
        .and_then(|text| serde_json::from_str::<CacheEntry>(&text).ok())
        .is_some_and(|entry| entry.source_id == source.cache_id());
    if !matches {
        let _ = std::fs::remove_file(path);
    }
}

pub(crate) fn change_source(app: tauri::AppHandle, source: AdapterSource, allow_downgrade: bool) {
    let Some((selected, cancelled)) = select_source(&app, source) else {
        return;
    };
    // Include providers that have not hydrated yet, even if we are offline.
    for provider in all_provider_states() {
        if let Ok(path) = cache_path(&app, &provider) {
            discard_other_source(&path, &selected);
        }
    }
    tauri::async_runtime::spawn(refresh_source(app, selected, allow_downgrade, cancelled));
}

pub async fn refresh_all_adapters(app: tauri::AppHandle, allow_downgrade: bool) {
    let Some((source, cancelled)) = ({
        let Ok(_guard) = settings::lock_provider_lifecycle() else {
            return;
        };
        let Ok(settings) =
            settings::settings_path(&app).and_then(|path| settings::read_settings(&path))
        else {
            return;
        };
        select_source(&app, AdapterSource::from_settings(&settings))
    }) else {
        return;
    };
    refresh_source(app, source, allow_downgrade, cancelled).await;
}

async fn refresh_source(
    app: tauri::AppHandle,
    source: Arc<AdapterSource>,
    allow_downgrade: bool,
    mut cancelled: tokio::sync::watch::Receiver<()>,
) {
    let sweep = refresh_providers(
        |provider| {
            let Ok(_guard) = settings::lock_provider_lifecycle() else {
                return;
            };
            if overrides().read().unwrap().is_current(&source) {
                hydrate_from_cache(&app, provider, &source);
            }
        },
        |provider| {
            let app = app.clone();
            let source = source.clone();
            async move {
                if overrides().read().unwrap().is_current(&source) {
                    refresh_one(&app, &provider, &source, allow_downgrade).await;
                }
            }
        },
    );
    tokio::select! {
        _ = cancelled.changed() => {}
        _ = sweep => {}
    }
}

async fn refresh_providers<F>(hydrate: impl Fn(&str), fetch: impl Fn(String) -> F)
where
    F: std::future::Future<Output = ()> + Send + 'static,
{
    let providers = all_provider_states();
    for provider in &providers {
        hydrate(provider);
    }
    // Fixed catalog bounds a sweep to five tasks. Dropping the set aborts them.
    let mut requests = tokio::task::JoinSet::new();
    for provider in providers {
        requests.spawn(fetch(provider));
    }
    while let Some(result) = requests.join_next().await {
        if let Err(error) = result {
            eprintln!("[MAC adapters] refresh task failed: {error}");
        }
    }
}

fn login_url_matches(login: &str, url: &tauri::Url) -> bool {
    if !plain_https_url(url) {
        return false;
    }
    tauri::Url::parse(login).ok().is_some_and(|expected| {
        expected.scheme() == "https"
            && expected.host_str() == url.host_str()
            && path_matches_prefix(expected.path(), url.path())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn report_receive_limit_counts_bytes_before_ipc() {
        assert!(checked_report("null".into()).is_err());
        let exact = format!(r#""{}""#, "a".repeat(REPORT_CAP - 2));
        assert_eq!(exact.len(), REPORT_CAP);
        assert!(checked_report(exact).is_ok());
        assert!(checked_report("界".repeat(REPORT_CAP / 3 + 1)).is_err());
        assert!(checked_report(" ".repeat(2 * 1024 * 1024)).is_err());
    }

    #[test]
    fn empty_diagnostic_callbacks_are_unavailable() {
        for raw in ["", "  \n\t", " null "] {
            assert_eq!(checked_report(raw.into()), checked_report("null".into()));
        }
    }

    #[test]
    fn native_escaping_preserves_the_compact_report_budget() {
        for (plain, escaped) in [("/", r"\/"), ("<", r"\u003C")] {
            let count = REPORT_CAP - r#"{"path":""}"#.len();
            let raw = format!(r#"{{"path":"{}"}}"#, escaped.repeat(count));
            let expected = format!(r#"{{"path":"{}"}}"#, plain.repeat(count));
            assert_eq!(expected.len(), REPORT_CAP);
            assert_eq!(checked_report(raw).unwrap(), expected);
            let oversized = format!(r#"{{"path":"{}"}}"#, escaped.repeat(count + 1));
            assert!(checked_report(oversized).is_err());
        }
    }

    #[test]
    fn report_collector_is_bounded_before_webview_serialization() {
        let script = report_script("{}", r#""1.0""#);
        let test = format!(
            r#"
            const window = {{}};
            function run(collect) {{
                window.__MAC_REPORT__ = {{ collect }};
                return {script};
            }}
            if (run(() => ({{ok: true}}))?.ok !== true) throw Error('lost valid report');
            if (run(() => ({{data: 'x'.repeat(2 * 1024 * 1024)}})) !== null) throw Error('too large');
            if (run(() => ({{data: '界'.repeat(4000)}})) !== null) throw Error('multibyte');
            let calls = 0;
            const result = run(() => ({{toJSON: () => ++calls === 1 ? {{ok: true}} : 'x'.repeat(20000)}}));
            if (JSON.stringify(result) !== '{{"ok":true}}' || calls !== 1) throw Error('mutable result');
            if (run(() => {{throw Error('broken')}}) !== null) throw Error('collector failure');
        "#
        );
        let output = std::process::Command::new("node")
            .arg("-e")
            .arg(test)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    #[test]
    fn bundled_adapters_validate() {
        assert_eq!(adapters().len(), 5);
        for adapter in adapters().values() {
            validate_adapter(adapter).unwrap();
        }
    }

    #[test]
    fn downloaded_timing_respects_timer_ranges_and_engine_defaults() {
        use serde_json::json;
        let accepts = |timing| {
            let mut value = serde_json::to_value(&adapters()["claude"]).unwrap();
            value["timing"] = timing;
            serde_json::from_value::<Adapter>(value)
                .is_ok_and(|adapter| validate_downloaded_adapter("claude", &adapter).is_ok())
        };
        for invalid in [
            json!(null),
            json!([]),
            json!("fast"),
            json!({"doneDelayMs": -1}),
            json!({"chunkDebounceMs": 1.5}),
            json!({"backupPollMs": "3000"}),
            json!({"statusIntervalMs": 0}),
            json!({"backupPollMs": 999}),
            json!({"statusIntervalMs": 2147483648_u64}),
        ] {
            assert!(!accepts(invalid.clone()), "{invalid}");
        }
        assert!(accepts(json!({"doneDelayMs": 0, "chunkDebounceMs": 0,
            "statusIntervalMs": 1000.0, "backupPollMs": 1000})));
        assert!(accepts(json!({"doneDelayMs": 2000, "extra": true})));
    }

    #[test]
    fn navigation_urls_cannot_be_match_patterns() {
        for url in ["claude.ai/*", "https://claude.ai/*"] {
            let mut adapter = adapters()["claude"].clone();
            adapter.urls.app = url.into();
            assert!(validate_downloaded_adapter("claude", &adapter).is_err());
            adapter.urls.app = "https://claude.ai/new".into();
            adapter.urls.login = url.into();
            assert!(validate_adapter(&adapter).is_err());
            adapter.urls.login = "https://claude.ai/login".into();
            adapter.urls.match_patterns = vec![url.into()];
            validate_downloaded_adapter("claude", &adapter).unwrap();
        }
    }

    #[test]
    fn app_hosts_cover_the_app_surface_but_never_sso_hosts() {
        let hosts = app_hosts_for_provider("chatgpt").unwrap();
        assert!(hosts.contains(&"chatgpt.com".to_string()));
        assert!(hosts.contains(&"chat.openai.com".to_string()));
        assert!(!hosts.contains(&"auth.openai.com".to_string()));
        assert!(!hosts.contains(&"auth0.openai.com".to_string()));

        for provider in ["chatgpt", "claude", "gemini", "grok", "meta"] {
            assert!(!app_hosts_for_provider(provider).unwrap().is_empty());
        }
    }

    #[test]
    fn app_host_collection_fails_closed_on_invalid_match_or_login_urls() {
        let mut adapter = adapters().get("chatgpt").unwrap().clone();
        adapter.urls.match_patterns = vec!["http://chatgpt.com/*".into()];
        assert!(app_hosts_from_adapter(&adapter)
            .unwrap_err()
            .starts_with("urls.match:"));

        adapter = adapters().get("chatgpt").unwrap().clone();
        adapter.urls.login = "http://chatgpt.com/auth/login".into();
        assert!(app_hosts_from_adapter(&adapter)
            .unwrap_err()
            .starts_with("urls.login:"));
    }

    #[test]
    fn logged_out_detector_objects_require_schema_version_two() {
        let mut adapter = adapters().get("grok").unwrap().clone();
        assert_eq!(adapter.schema_version, 2);
        validate_adapter(&adapter).unwrap();

        adapter.schema_version = 1;
        assert_eq!(
            validate_adapter(&adapter).unwrap_err(),
            "loggedOutDetectors object form requires schemaVersion 2"
        );

        adapter.schema_version = 3;
        assert_eq!(
            validate_adapter(&adapter).unwrap_err(),
            "unsupported schemaVersion"
        );
    }

    #[test]
    fn selector_validation_rejects_delimiters_without_restricting_css_syntax() {
        let mut adapter = adapters()["grok"].clone();
        for selector in ["[", "[]", " , ", ":()", ". > #"] {
            adapter.response_selectors = vec![selector.into()];
            assert!(
                validate_downloaded_adapter("grok", &adapter).is_err(),
                "{selector}"
            );
        }
        for selector in [
            "*",
            ".回答",
            r".\[",
            r#"button[title="["]"#,
            ":is(a, button)",
        ] {
            adapter.response_selectors = vec![selector.into()];
            validate_downloaded_adapter("grok", &adapter).unwrap();
        }
        adapter.thinking_detectors = vec![Detector::Detailed(DetectorObject {
            selector: "[".into(),
            text_includes: None,
            text_excludes: None,
        })];
        assert!(validate_adapter(&adapter).is_err());
        adapter.thinking_detectors.clear();
        adapter.stop_button_selectors = vec!["[".into()];
        assert!(validate_adapter(&adapter).is_err());
    }

    #[test]
    fn malformed_detector_objects_fail_closed() {
        let source = serde_json::to_value(adapters().get("grok").unwrap()).unwrap();
        for detectors in [
            serde_json::json!([null]),
            serde_json::json!([{ "selector": "button", "unexpected": true }]),
        ] {
            let mut candidate = source.clone();
            candidate["loggedOutDetectors"] = detectors;
            assert!(serde_json::from_value::<Adapter>(candidate).is_err());
        }
    }

    #[test]
    fn detector_validation_rejects_empty_selector_or_text_filter() {
        let mut adapter = adapters().get("grok").unwrap().clone();
        adapter.logged_out_detectors = vec![Detector::Detailed(DetectorObject {
            selector: " ".into(),
            text_includes: Some("Sign in".into()),
            text_excludes: None,
        })];
        assert!(validate_adapter(&adapter)
            .unwrap_err()
            .contains("selector must be non-empty"));

        adapter.logged_out_detectors = vec![Detector::Detailed(DetectorObject {
            selector: "button".into(),
            text_includes: Some("".into()),
            text_excludes: None,
        })];
        assert!(validate_adapter(&adapter)
            .unwrap_err()
            .contains("text filters must be non-empty"));
    }

    #[test]
    fn downloaded_adapters_can_change_automation_inside_bundled_url_scopes() {
        let mut adapter = adapters().get("chatgpt").unwrap().clone();
        adapter.adapter_version += 1;
        adapter.urls.app = "https://chatgpt.com/c/new".into();
        adapter.urls.match_patterns = vec!["https://chatgpt.com/c".into()];
        adapter.input_selectors.insert(0, "[data-new-input]".into());

        validate_downloaded_adapter("chatgpt", &adapter).unwrap();
    }

    #[test]
    fn downloaded_adapters_cannot_expand_provider_or_sso_scopes() {
        let bundled = adapters().get("chatgpt").unwrap();

        let mut app_host = bundled.clone();
        app_host.urls.app = "https://example.com".into();
        assert!(validate_downloaded_adapter("chatgpt", &app_host)
            .unwrap_err()
            .contains("urls.app expands"));

        let mut match_host = bundled.clone();
        match_host.urls.match_patterns.push("example.com/*".into());
        assert!(validate_downloaded_adapter("chatgpt", &match_host)
            .unwrap_err()
            .contains("urls.match expands"));

        let mut sso_path = bundled.clone();
        sso_path.urls.sso_match = vec!["www.google.com/*".into()];
        assert!(validate_downloaded_adapter("chatgpt", &sso_path)
            .unwrap_err()
            .contains("urls.ssoMatch expands"));
    }

    #[test]
    fn adapter_url_scopes_reject_credentials_ports_queries_and_non_https() {
        for value in [
            "http://chatgpt.com",
            "https://user:pass@chatgpt.com",
            "https://chatgpt.com:8443",
            "https://chatgpt.com?next=example.com",
            "chatgpt.com/path",
            "https://chatgpt.com/path/*",
        ] {
            assert!(parse_adapter_url_scope(value).is_err(), "{value}");
        }
    }

    #[test]
    fn navigation_match_table() {
        let url = tauri::Url::parse("https://chatgpt.com/c/123").unwrap();
        assert!(url_allowed_for_provider("chatgpt", &url).unwrap());
        let external = tauri::Url::parse("https://example.com").unwrap();
        assert!(!url_allowed_for_provider("chatgpt", &external).unwrap());
        let sso = tauri::Url::parse("https://accounts.google.com/o/oauth2").unwrap();
        assert!(url_allowed_for_sso("gemini", &sso).unwrap());
    }

    #[test]
    fn provider_sso_match_table_allows_seed_patterns() {
        for (provider, value) in [
            ("chatgpt", "https://auth.openai.com/authorize"),
            ("chatgpt", "https://auth0.openai.com/u/login"),
            ("chatgpt", "https://gsi.google.com/client"),
            ("chatgpt", "https://www.google.com/accounts/ServiceLogin"),
            ("claude", "https://auth.anthropic.com/login"),
            ("claude", "https://gsi.google.com/client"),
            ("claude", "https://www.google.com/accounts/ServiceLogin"),
            (
                "gemini",
                "https://www.google.com/sorry/index?continue=https%3A%2F%2Fgemini.google.com%2Fapp",
            ),
            ("grok", "https://x.com/i/oauth2/authorize"),
            ("grok", "https://twitter.com/i/oauth2/authorize"),
            ("grok", "https://accounts.x.ai/session"),
            (
                "grok",
                "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b",
            ),
            ("grok", "https://accounts.google.com/o/oauth2/v2/auth"),
            ("grok", "https://accounts.google.de/ServiceLogin"),
            ("chatgpt", "https://accounts.google.com.tw/accounts/SetSID"),
            ("claude", "https://accounts.google.com.tw/accounts/SetSID"),
            ("grok", "https://accounts.google.com.tw/accounts/SetSID"),
            (
                "grok",
                "https://auth.grokusercontent.com/api/auth/callback/google",
            ),
            ("grok", "https://auth.grok.com/oauth/authorize"),
            ("grok", "https://auth.grokipedia.com/login"),
            ("grok", "https://gsi.google.com/client"),
            ("grok", "https://www.google.com/accounts/ServiceLogin"),
            ("meta", "https://auth.meta.com/login"),
            ("meta", "https://auth.meta.ai/login"),
            ("meta", "https://www.facebook.com/login.php"),
            ("meta", "https://m.facebook.com/login.php"),
            ("meta", "https://facebook.com/login"),
            ("meta", "https://www.instagram.com/accounts/login"),
            ("meta", "https://instagram.com/accounts/login"),
        ] {
            let url = tauri::Url::parse(value).unwrap();
            assert!(
                url_allowed_for_sso(provider, &url).unwrap(),
                "{provider} {value}"
            );
        }
    }

    #[test]
    fn provider_sso_match_table_denies_prefix_scheme_and_cross_provider() {
        for (provider, value) in [
            ("chatgpt", "https://auth.openai.com.evil.net/"),
            ("chatgpt", "http://auth.openai.com/"),
            ("grok", "https://grok.community/"),
            ("claude", "https://auth.openai.com/authorize"),
            ("grok", "http://accounts.google.com/"),
            ("grok", "https://accounts.google.evil.com/"),
            ("grok", "https://accounts.google.net/"),
            ("grok", "https://accounts.google.com.net/"),
            ("grok", "https://accounts.google.com.tw.evil.net/"),
            ("grok", "http://accounts.google.com.tw/"),
            ("grok", "https://auth.grokipedia.com.evil.net/"),
            ("grok", "https://auth.grokusercontent.com.evil.net/"),
            ("grok", "https://auth.grok.com.evil.net/"),
            ("grok", "https://auth.x.ai/oauth/authorize"),
            ("grok", "https://auth.x.ai.evil.net/"),
            ("grok", "http://auth.x.ai/"),
            ("gemini", "https://www.google.com/search"),
            ("gemini", "https://www.google.com/sorryevil"),
            ("gemini", "https://www.google.com.evil.net/sorry"),
            ("gemini", "http://www.google.com/sorry"),
            ("chatgpt", "https://www.google.com/sorry/index"),
            ("claude", "https://www.google.com/sorry/index"),
            ("grok", "https://www.google.com/sorry/index"),
            ("meta", "https://auth.meta.com.evil.net/login"),
            ("meta", "https://auth.meta.ai.evil.net/login"),
            ("meta", "http://auth.meta.com/login"),
            ("meta", "https://auth.meta.com:8443/login"),
            ("meta", "https://user:pass@auth.meta.com/login"),
            ("meta", "http://www.facebook.com/login"),
            ("meta", "https://www.facebook.com.evil.net/login"),
            ("meta", "https://facebook.com.evil.net/login"),
            ("meta", "https://www.instagram.com.evil.net/accounts/login"),
        ] {
            let url = tauri::Url::parse(value).unwrap();
            assert!(
                !url_allowed_for_sso(provider, &url).unwrap(),
                "{provider} {value}"
            );
        }
    }

    #[test]
    fn navigation_denies_prefix_and_non_https_bypasses() {
        for value in [
            "https://grok.community",
            "https://grok.com.evil.net",
            "http://grok.com",
        ] {
            let url = tauri::Url::parse(value).unwrap();
            assert!(!url_allowed_for_provider("grok", &url).unwrap());
        }
    }

    #[test]
    fn shipped_provider_login_and_app_paths_keep_shared_matcher_parity() {
        for (provider, login, deep_app, http_app) in [
            (
                "chatgpt",
                "https://chatgpt.com/auth/login",
                "https://chatgpt.com/c/123",
                "http://chatgpt.com/c/123",
            ),
            (
                "claude",
                "https://claude.ai/login",
                "https://claude.ai/new",
                "http://claude.ai/new",
            ),
            (
                "gemini",
                "https://gemini.google.com/app",
                "https://gemini.google.com/app/123",
                "http://gemini.google.com/app/123",
            ),
            (
                "grok",
                "https://grok.com",
                "https://grok.com/chat/123",
                "http://grok.com/chat/123",
            ),
            (
                "meta",
                "https://www.meta.ai",
                "https://www.meta.ai/chat/123",
                "http://www.meta.ai/chat/123",
            ),
        ] {
            let login = tauri::Url::parse(login).unwrap();
            assert!(
                url_allowed_for_provider(provider, &login).unwrap(),
                "{provider} login"
            );

            let deep_app = tauri::Url::parse(deep_app).unwrap();
            assert!(
                url_allowed_for_provider(provider, &deep_app).unwrap(),
                "{provider} deep app"
            );

            let http_app = tauri::Url::parse(http_app).unwrap();
            assert!(
                !url_allowed_for_provider(provider, &http_app).unwrap(),
                "{provider} http denied"
            );
        }
    }

    #[test]
    fn meta_initial_seed_is_registered_and_keeps_navigation_narrow() {
        let meta = adapters().get("meta").expect("Meta adapter is bundled");
        assert_eq!(meta.display_name, "Meta AI");
        assert_eq!(meta.adapter_version, 3);
        assert_eq!(meta.urls.app, "https://www.meta.ai");
        assert_eq!(meta.urls.login, "https://www.meta.ai");
        assert_eq!(
            meta.urls.match_patterns,
            vec!["www.meta.ai/*".to_string(), "meta.ai/*".to_string()]
        );
        assert_eq!(
            meta.urls.sso_match,
            vec![
                "auth.meta.com/*".to_string(),
                "auth.meta.ai/*".to_string(),
                "www.facebook.com/*".to_string(),
                "m.facebook.com/*".to_string(),
                "facebook.com/*".to_string(),
                "www.instagram.com/*".to_string(),
                "instagram.com/*".to_string(),
            ]
        );
        let hosts = app_hosts_for_provider("meta").unwrap();
        assert!(hosts.contains(&"www.meta.ai".to_string()));
        assert!(hosts.contains(&"meta.ai".to_string()));
        assert!(!hosts.contains(&"www.facebook.com".to_string()));
        assert!(!hosts.contains(&"facebook.com".to_string()));
        assert!(!hosts.contains(&"instagram.com".to_string()));

        for value in [
            "https://www.meta.ai/",
            "https://www.meta.ai/chat/123?source=history",
            "https://meta.ai/",
            "https://meta.ai/chat/123",
        ] {
            let url = tauri::Url::parse(value).unwrap();
            assert!(url_allowed_for_provider("meta", &url).unwrap(), "{value}");
        }

        for value in [
            "https://meta.ai.evil.net/",
            "https://www.meta.ai.evil.net/",
            "http://www.meta.ai/",
            "https://www.meta.ai:8443/",
            "https://user:pass@www.meta.ai/",
        ] {
            let url = tauri::Url::parse(value).unwrap();
            assert!(!url_allowed_for_provider("meta", &url).unwrap(), "{value}");
        }
    }

    #[test]
    fn oversized_adapter_cache_is_ignored_even_when_valid() {
        let source = AdapterSource::from_settings(&serde_json::json!({}));
        let entry = CacheEntry {
            source_id: source.cache_id(),
            bundled_version: bundled_version("claude"),
            adapter: adapters()["claude"].clone(),
        };
        let path =
            std::env::temp_dir().join(format!("multi-ai-chat-cache-{}.json", std::process::id()));
        let mut bytes = serde_json::to_vec(&entry).unwrap();
        bytes.resize(ADAPTER_CACHE_CAP + 1, b' ');
        settings::write_atomic(&path, &bytes).unwrap();
        let result = read_cached_adapter(&path, "claude", &source);
        std::fs::remove_file(path).unwrap();
        assert!(result.is_none());
    }

    #[test]
    fn private_source_cache_recognizes_only_the_same_source_without_recording_secrets() {
        let source_for = |password: &str, token: &str| {
            AdapterSource::from_settings(
                &serde_json::json!({"adapterBaseUrl":format!("https://alice:{password}@mirror.test/private?token={token}"),"adapterChannel":"secret-lane"}),
            )
        };
        let source = source_for("private-pass", "private-token");
        let entry = CacheEntry {
            source_id: source.cache_id(),
            bundled_version: bundled_version("claude"),
            adapter: adapters()["claude"].clone(),
        };
        let text = serde_json::to_string(&entry).unwrap();
        for value in [
            "alice",
            "private-pass",
            "mirror.test",
            "private-token",
            "secret-lane",
        ] {
            assert!(!text.contains(value));
        }
        assert!(cached_adapter("claude", &source, &text).is_some());
        assert!(cached_adapter("claude", &source_for("other", "private-token"), &text).is_none());
        assert!(cached_adapter("claude", &source_for("private-pass", "other"), &text).is_none());

        let path = std::env::temp_dir().join(format!("private-cache-{}.json", std::process::id()));
        settings::write_atomic(&path, text.as_bytes()).unwrap();
        discard_other_source(&path, &source);
        assert!(path.exists());
        let default = AdapterSource::from_settings(&serde_json::json!({}));
        discard_other_source(&path, &default);
        assert!(!path.exists());

        let legacy = serde_json::json!({"source":{"base":source.base, "channel":source.channel},
            "bundled_version":entry.bundled_version, "adapter":entry.adapter});
        settings::write_atomic(&path, legacy.to_string().as_bytes()).unwrap();
        discard_other_source(&path, &default);
        assert!(!path.exists());
    }

    #[test]
    fn unbound_legacy_cache_cannot_override_a_new_source() {
        let mut adapter = adapters()["claude"].clone();
        adapter.adapter_version += 50;
        let text = serde_json::to_string(&adapter).unwrap();
        let source = AdapterSource::from_settings(&serde_json::json!({}));
        assert!(cached_adapter("claude", &source, &text).is_none());
    }

    #[test]
    fn periodic_sweep_cannot_race_an_explicit_source_refresh() {
        let mut state = Overrides::default();
        let mirror = AdapterSource::from_settings(
            &serde_json::json!({"adapterBaseUrl":"https://mirror.test"}),
        );
        let (changed, _) = state.select(mirror.clone());
        let settings_sweep = state.begin_refresh(&changed).unwrap();
        let (timer, _) = state.select(mirror);
        assert!(state.begin_refresh(&timer).is_none());
        drop(settings_sweep);
        let periodic = state.begin_refresh(&timer).unwrap();

        let (other, _) = state.select(AdapterSource::from_settings(&serde_json::json!({})));
        assert!(periodic.has_changed().is_err());
        assert!(state.begin_refresh(&timer).is_none());
        assert!(state.begin_refresh(&other).is_some());
    }

    #[tokio::test]
    async fn hydrate_every_cache_before_concurrent_downloads() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let count = all_provider_states().len();
        let hydrated = AtomicUsize::new(0);
        let started = Arc::new(AtomicUsize::new(0));
        let barrier = Arc::new(tokio::sync::Barrier::new(count));
        let sweep = refresh_providers(
            |_| {
                hydrated.fetch_add(1, Ordering::SeqCst);
            },
            |_| {
                assert_eq!(hydrated.load(Ordering::SeqCst), count);
                let barrier = barrier.clone();
                let started = started.clone();
                async move {
                    started.fetch_add(1, Ordering::SeqCst);
                    barrier.wait().await;
                }
            },
        );
        tokio::time::timeout(std::time::Duration::from_secs(2), sweep)
            .await
            .unwrap();
        assert_eq!(started.load(Ordering::SeqCst), count);
    }

    #[test]
    fn cache_failure_stops_install_and_push_failure_is_distinct() {
        let entry = || CacheEntry {
            source_id: AdapterSource::from_settings(&serde_json::json!({})).cache_id(),
            bundled_version: bundled_version("claude"),
            adapter: adapters()["claude"].clone(),
        };
        let mut installed = false;
        let result = apply_download(
            entry(),
            |_| Err("disk full".into()),
            |_| {
                installed = true;
                Ok(())
            },
        );
        assert_eq!(result, Err("cache-failed"));
        assert!(!installed);
        let result = apply_download(entry(), |_| Ok(()), |_| Err("eval failed".into()));
        assert_eq!(result, Err("push-failed"));
        assert!(apply_download(entry(), |_| Ok(()), |_| Ok(())).is_ok());
    }

    #[test]
    fn source_revocation_stays_pending_while_grok_cannot_receive_a_push() {
        let mut state = Overrides::default();
        state.select(AdapterSource::from_settings(
            &serde_json::json!({"adapterBaseUrl":"https://old.test"}),
        ));
        let mut old = adapters()["grok"].clone();
        old.adapter_version += 1;
        state.install(old);
        let in_flight = state.get("grok").unwrap();

        state.select(AdapterSource::from_settings(&serde_json::json!({})));
        // A late submission from before adoption cannot satisfy the pending replacement.
        state.record_push(&in_flight);
        assert!(state.pending_live.contains_key("grok"));
        let next = state.get("grok").unwrap();
        assert_eq!(next.adapter_version, bundled_version("grok"));
        assert!(next.host_revision > in_flight.host_revision);
        state.record_push(&next);
        assert!(!state.pending_live.contains_key("grok"));
    }

    #[test]
    fn source_switch_revokes_overrides_and_in_flight_fetches_even_after_switching_back() {
        let mut state = Overrides::default();
        let a = AdapterSource::from_settings(&serde_json::json!({}));
        let b = AdapterSource::from_settings(
            &serde_json::json!({"adapterBaseUrl":"https://mirror.test"}),
        );
        let (first, _) = state.select(a.clone());
        let mut adapter = adapters()["claude"].clone();
        adapter.adapter_version += 50;
        state.install(adapter);
        let old = state.get("claude").unwrap();
        state.select(a.clone());
        assert!(state.is_current(&first));
        assert_eq!(
            state.get("claude").unwrap().adapter_version,
            old.adapter_version
        );
        state.select(b);
        assert!(!state.is_current(&first));
        let fallback = state.get("claude").unwrap();
        assert!(fallback.host_revision > old.host_revision);
        assert_eq!(fallback.adapter_version, bundled_version("claude"));
        state.select(a);
        assert!(!state.is_current(&first));
    }

    #[test]
    fn authorized_downgrade_survives_restart_only_for_its_source_and_bundle() {
        let source = AdapterSource::from_settings(&serde_json::json!({}));
        let mut entry = CacheEntry {
            source_id: source.cache_id(),
            bundled_version: bundled_version("chatgpt"),
            adapter: adapters()["chatgpt"].clone(),
        };
        entry.adapter.adapter_version = 2;
        entry.adapter.host_revision = 999;
        let text = serde_json::to_string(&entry).unwrap();
        for settings in [
            serde_json::json!({"adapterBaseUrl":"https://mirror.test"}),
            serde_json::json!({"adapterChannel":"test"}),
        ] {
            assert!(
                cached_adapter("chatgpt", &AdapterSource::from_settings(&settings), &text)
                    .is_none()
            );
        }
        let restored = cached_adapter("chatgpt", &source, &text).unwrap();
        assert_eq!(restored.host_revision, 0);
        let mut state = Overrides::default();
        state.select(source.clone());
        state.install(restored);
        let active = state.get("chatgpt").unwrap().adapter_version;
        assert_eq!(active, 2);
        assert_eq!(apply_decision(3, active, false), Some("updated"));
        assert_eq!(apply_decision(1, active, false), None);
        entry.bundled_version -= 1;
        assert!(
            cached_adapter("chatgpt", &source, &serde_json::to_string(&entry).unwrap()).is_none()
        );
    }

    #[test]
    fn source_url_defaults_to_repo() {
        assert_eq!(
            build_source_url(None, "chatgpt").unwrap(),
            "https://raw.githubusercontent.com/TED-H-com/multi-ai-chat-desktop/main/adapters/chatgpt.json"
        );
    }

    #[test]
    fn source_url_uses_custom_base_and_trims_slash() {
        assert_eq!(
            build_source_url(Some("https://example.com/a/"), "grok").unwrap(),
            "https://example.com/a/grok.json"
        );
    }

    #[test]
    fn chunked_adapter_stops_before_buffering_excess_bytes() {
        let mut bytes = Vec::new();
        for chunk in include_bytes!("../../adapters/claude.json").chunks(7) {
            append_adapter_chunk(&mut bytes, chunk).unwrap();
        }
        let adapter: Adapter = serde_json::from_slice(&bytes).unwrap();
        validate_downloaded_adapter("claude", &adapter).unwrap();
        let remaining = ADAPTER_FETCH_CAP - bytes.len();
        append_adapter_chunk(&mut bytes, &vec![b' '; remaining]).unwrap();
        assert!(append_adapter_chunk(&mut bytes, b"x").is_err());
        assert_eq!(bytes.len(), ADAPTER_FETCH_CAP);
        bytes.clear();
        assert!(append_adapter_chunk(&mut bytes, &vec![0; ADAPTER_FETCH_CAP + 1]).is_err());
        assert!(bytes.is_empty());
    }

    #[test]
    fn adapter_client_disables_redirects() {
        // Pinned reqwest reports non-default policies in Debug. Avoid real network I/O.
        let client = adapter_client().unwrap();
        assert!(format!("{client:?}").contains("redirect_policy: \"Policy(None)\""));
    }

    #[test]
    fn source_url_rejects_non_https() {
        assert!(build_source_url(Some("http://example.com"), "grok").is_err());
    }

    #[test]
    fn same_version_correction_can_replace_a_cached_bad_selector() {
        let mut corrected = adapters()["claude"].clone();
        corrected.adapter_version += 1;
        let mut bad = corrected.clone();
        bad.input_selectors = vec!["button:unknown-pseudo".into()];
        validate_downloaded_adapter("claude", &bad).unwrap();
        let mut state = Overrides::default();
        state.install(bad.clone());
        assert_eq!(download_decision(&state, &bad, false), None);
        assert_eq!(
            download_decision(&state, &corrected, false),
            Some("updated")
        );
        let old = state.get("claude").unwrap();
        state.install(corrected.clone());
        assert!(state.get("claude").unwrap().host_revision > old.host_revision);
        assert_eq!(download_decision(&state, &corrected, false), None);
        assert_eq!(
            download_decision(&state, &adapters()["claude"], false),
            None
        );
    }

    #[test]
    fn apply_decision_gates_versions() {
        assert_eq!(apply_decision(5, 3, false), Some("updated"));
        assert_eq!(apply_decision(3, 3, false), None);
        assert_eq!(apply_decision(3, 3, true), Some("updated"));
        assert_eq!(apply_decision(2, 3, false), None);
        assert_eq!(apply_decision(2, 3, true), Some("downgraded"));
    }
}

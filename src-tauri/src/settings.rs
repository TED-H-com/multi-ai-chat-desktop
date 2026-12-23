use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock};

use serde_json::{Map, Value};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);
const SETTINGS_CAP: usize = 1024 * 1024;
static PROVIDER_LIFECYCLE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
// Accessed under the provider lifecycle lock by settings_get and settings_set.
static SETTINGS_FELL_BACK: AtomicBool = AtomicBool::new(false);
const DEFAULT_LANGUAGE: &str = "system";
const LANGUAGES: &[&str] = &["system", "en", "zh-TW", "ja", "de"];
const DEFAULT_RESPONSE_LANGUAGE: &str = "auto";
const RESPONSE_LANGUAGES: &[&str] = &["auto", "en", "zh-TW", "ja", "de"];
const DEFAULT_LAYOUT_MODE: &str = "focus";
const DEFAULT_FOCUS_PANE_WIDTH: f64 = 620.0;
const MIN_FOCUS_PANE_WIDTH: f64 = 420.0;
const MIN_CONTROL_PANE_WIDTH: f64 = 360.0;
const RESIZER_WIDTH: f64 = 6.0;
const SETTINGS_NORMALIZATION_CONTAINER_WIDTH: f64 = 1400.0;
const DEFAULT_SNAPSHOT_REDACTION_TIER: &str = "metadata-only";
const SNAPSHOT_REDACTION_TIERS: &[&str] = &["metadata-only", "hashes", "prompt-text", "full-local"];
const PROVIDERS: &[&str] = &["chatgpt", "claude", "gemini", "grok", "meta"];
const DEFAULT_STANDBY_PROVIDER: &str = "meta";
const PRESENTATION_STATES: &[&str] = &["chip", "side", "center"];

pub(crate) fn lock_provider_lifecycle() -> Result<MutexGuard<'static, ()>, String> {
    PROVIDER_LIFECYCLE_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "provider lifecycle lock is poisoned".to_string())
}

pub(crate) fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("settings.json"))
}

fn portable_marker_exists() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|path| path.parent().map(|parent| parent.join("PORTABLE")))
        .is_some_and(|path| path.exists())
}

fn size_error() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        "local JSON file exceeds size limit",
    )
}

pub(crate) fn read_bounded(path: &Path, limit: usize) -> io::Result<String> {
    let metadata = std::fs::metadata(path)?;
    if !metadata.is_file() || metadata.len() > limit as u64 {
        return Err(size_error());
    }
    // Metadata alone cannot bound a file that grows or is replaced during the read.
    let mut text = String::new();
    std::fs::File::open(path)?
        .take(limit as u64 + 1)
        .read_to_string(&mut text)?;
    if text.len() > limit {
        return Err(size_error());
    }
    Ok(text)
}

pub(crate) fn check_write_size(bytes: &[u8], limit: usize) -> Result<(), String> {
    if bytes.len() > limit {
        return Err(size_error().to_string());
    }
    Ok(())
}

pub fn read_settings(path: &Path) -> Result<Value, String> {
    match read_bounded(path, SETTINGS_CAP) {
        // A blank file configures nothing and holds nothing to keep, like a missing one.
        Ok(content) if content.trim().is_empty() => Ok(Value::Object(Map::new())),
        Ok(content) => serde_json::from_str::<Map<String, Value>>(&content)
            .map(Value::Object)
            .map_err(|error| error.to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Value::Object(Map::new())),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(test)]
fn write_settings(path: &Path, settings: &Value) -> Result<(), String> {
    let bytes = serialized_settings(settings)?;
    write_atomic(path, &bytes)
}

fn serialized_settings(settings: &Value) -> Result<Vec<u8>, String> {
    let mut persisted = settings.clone();
    if let Value::Object(map) = &mut persisted {
        map.remove("portable");
    }

    let bytes = serde_json::to_vec_pretty(&persisted).map_err(|error| error.to_string())?;
    check_write_size(&bytes, SETTINGS_CAP)?;
    Ok(bytes)
}

pub fn normalize_settings_value(settings: Value) -> Value {
    let mut settings = match settings {
        Value::Object(map) => Value::Object(map),
        _ => Value::Object(Map::new()),
    };
    if let Value::Object(map) = &mut settings {
        let language = map
            .get("language")
            .and_then(|value| value.as_str())
            .filter(|value| LANGUAGES.contains(value))
            .unwrap_or(DEFAULT_LANGUAGE);
        map.insert("language".to_string(), Value::String(language.to_string()));

        let response_language = map
            .get("responseLanguage")
            .and_then(|value| value.as_str())
            .filter(|value| RESPONSE_LANGUAGES.contains(value))
            .unwrap_or(DEFAULT_RESPONSE_LANGUAGE);
        map.insert(
            "responseLanguage".to_string(),
            Value::String(response_language.to_string()),
        );

        map.insert(
            "layoutMode".to_string(),
            Value::String(DEFAULT_LAYOUT_MODE.to_string()),
        );
        let focus_pane_width = map
            .get("focusPaneWidth")
            .and_then(|value| value.as_f64())
            .or_else(|| {
                map.get("columnWidths")
                    .and_then(|value| value.as_object())
                    .and_then(|object| object.get("left"))
                    .and_then(|value| value.as_f64())
            })
            .unwrap_or(DEFAULT_FOCUS_PANE_WIDTH);
        map.insert(
            "focusPaneWidth".to_string(),
            number_value(clamp_focus_pane_width(
                focus_pane_width,
                SETTINGS_NORMALIZATION_CONTAINER_WIDTH,
            )),
        );

        let snapshot_persistence = map
            .get("snapshotPersistence")
            .and_then(|value| value.as_bool())
            .unwrap_or(false);
        map.insert(
            "snapshotPersistence".to_string(),
            Value::Bool(snapshot_persistence),
        );

        let tier = map
            .get("snapshotRedactionTier")
            .and_then(|value| value.as_str())
            .filter(|value| SNAPSHOT_REDACTION_TIERS.contains(value))
            .unwrap_or(DEFAULT_SNAPSHOT_REDACTION_TIER);
        map.insert(
            "snapshotRedactionTier".to_string(),
            Value::String(tier.to_string()),
        );

        let standby_provider = normalize_standby_provider(map.get("standbyProvider"));
        map.insert(
            "standbyProvider".to_string(),
            Value::String(standby_provider.clone()),
        );

        let presentation = normalize_presentation_value(map.get("presentation"), &standby_provider);
        map.insert("presentation".to_string(), presentation);
    }
    settings
}

fn clamp_focus_pane_width(width: f64, container_width: f64) -> f64 {
    let max_width =
        (container_width - MIN_CONTROL_PANE_WIDTH - RESIZER_WIDTH).max(MIN_FOCUS_PANE_WIDTH);
    width.round().clamp(MIN_FOCUS_PANE_WIDTH, max_width)
}

fn number_value(value: f64) -> Value {
    Value::Number(serde_json::Number::from(value as i64))
}

fn normalize_standby_provider(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .filter(|provider| PROVIDERS.contains(provider))
        .unwrap_or(DEFAULT_STANDBY_PROVIDER)
        .to_string()
}

fn active_providers_for_settings(settings: &Value) -> Vec<&'static str> {
    let standby_provider = normalize_standby_provider(settings.get("standbyProvider"));
    PROVIDERS
        .iter()
        .copied()
        .filter(|provider| *provider != standby_provider)
        .collect()
}

fn ensure_provider_active_value(settings: &Value, provider: &str) -> Result<(), String> {
    if !PROVIDERS.contains(&provider) {
        return Err(format!("unknown provider: {provider}"));
    }
    if active_providers_for_settings(settings).contains(&provider) {
        return Ok(());
    }
    Err(format!(
        "{provider} is configured as the standby provider; select it in Settings before opening it"
    ))
}

pub(crate) fn ensure_provider_active(app: &AppHandle, provider: &str) -> Result<(), String> {
    let _lifecycle_guard = lock_provider_lifecycle()?;
    ensure_provider_active_locked(app, provider)
}

pub(crate) fn ensure_provider_active_locked(app: &AppHandle, provider: &str) -> Result<(), String> {
    // A damaged settings file must not brick every provider command. Startup already falls back
    // to the default lineup, so the native guard uses the same safe Meta-standby default.
    let settings =
        read_settings(&settings_path(app)?).unwrap_or_else(|_| Value::Object(Map::new()));
    let standby_provider = normalize_standby_provider(settings.get("standbyProvider"));
    crate::webviews::close_standby_provider(app, &standby_provider)?;
    ensure_provider_active_value(&settings, provider)
}

fn read_settings_for_provider_guard(path: &Path, fell_back: &AtomicBool) -> Value {
    read_settings(path).unwrap_or_else(|_| {
        fell_back.store(true, Ordering::Relaxed);
        Value::Object(Map::new())
    })
}

fn normalize_presentation_value(value: Option<&Value>, standby_provider: &str) -> Value {
    let input = value.and_then(|value| value.as_object());
    let mut map = Map::new();
    let mut center_seen = false;

    for provider in PROVIDERS {
        let candidate = if *provider == standby_provider {
            "chip"
        } else {
            input
                .and_then(|object| object.get(*provider))
                .and_then(|value| value.as_str())
                .filter(|value| PRESENTATION_STATES.contains(value))
                .unwrap_or("side")
        };
        let normalized = if candidate == "center" {
            if center_seen {
                "side"
            } else {
                center_seen = true;
                "center"
            }
        } else {
            candidate
        };
        map.insert(
            (*provider).to_string(),
            Value::String(normalized.to_string()),
        );
    }

    Value::Object(map)
}

pub(crate) fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    write_atomic_before_replace(path, bytes, || Ok(()))
}

fn write_atomic_before_replace(
    path: &Path,
    bytes: &[u8],
    before_replace: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_path = path.with_file_name(format!(
        "{}.{}.{}.tmp",
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("adapter.json"),
        std::process::id(),
        seq
    ));
    if let Err(error) = std::fs::write(&tmp_path, bytes) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(error.to_string());
    }
    if let Err(error) = before_replace() {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(error);
    }
    if let Err(error) = replace_file(&tmp_path, path) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(error);
    }
    Ok(())
}

#[cfg(windows)]
fn replace_file(tmp_path: &Path, path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };

    let src: Vec<u16> = tmp_path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let dst: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        MoveFileExW(
            PCWSTR(src.as_ptr()),
            PCWSTR(dst.as_ptr()),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
        .map_err(|error| error.to_string())
    }
}

#[cfg(not(windows))]
fn replace_file(tmp_path: &Path, path: &Path) -> Result<(), String> {
    std::fs::rename(tmp_path, path).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn settings_get(app: AppHandle) -> Result<serde_json::Value, String> {
    let _lifecycle_guard = lock_provider_lifecycle()?;
    let path = settings_path(&app)?;
    let mut settings =
        normalize_settings_value(read_settings_for_provider_guard(&path, &SETTINGS_FELL_BACK));
    let standby_provider = settings
        .get("standbyProvider")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_STANDBY_PROVIDER);
    crate::webviews::close_standby_provider(&app, standby_provider)?;
    if let Value::Object(map) = &mut settings {
        map.insert(
            "portable".to_string(),
            Value::Bool(portable_marker_exists()),
        );
    }
    Ok(settings)
}

#[tauri::command]
pub async fn settings_set(app: AppHandle, settings: serde_json::Value) -> Result<(), String> {
    let _lifecycle_guard = lock_provider_lifecycle()?;
    let path = settings_path(&app)?;
    save_settings(
        &path,
        &SETTINGS_FELL_BACK,
        settings,
        |standby| crate::webviews::close_standby_provider(&app, standby),
        |source, allow_downgrade| {
            crate::adapters::change_source(app.clone(), source, allow_downgrade)
        },
    )
}

fn save_settings(
    path: &Path,
    fell_back: &AtomicBool,
    settings: Value,
    close_standby: impl FnOnce(&str) -> Result<(), String>,
    refresh: impl FnOnce(crate::adapters::AdapterSource, bool),
) -> Result<(), String> {
    let previous = read_settings(path);
    // The UI may still be saving defaults even if the file is readable again.
    let repair = previous.is_err() || fell_back.load(Ordering::Relaxed);
    let previous = previous.unwrap_or_else(|_| Value::Object(Map::new()));
    let mut settings = normalize_settings_value(settings);
    // The current settings form does not edit the legacy adapter channel.
    if settings.get("adapterChannel").is_none() {
        if let Some(channel) = previous.get("adapterChannel").and_then(Value::as_str) {
            settings["adapterChannel"] = Value::String(channel.to_string());
        }
    }
    let standby_provider = settings
        .get("standbyProvider")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_STANDBY_PROVIDER);
    let bytes = serialized_settings(&settings)?;
    // Prepare and validate the complete write before retiring the new standby. The final atomic
    // replace happens only after the WebView close succeeds.
    write_atomic_before_replace(path, &bytes, || {
        close_standby(standby_provider)?;
        if repair {
            // Judge the file that is about to be replaced: it may have changed since the read
            // above. One that reads as blank or empty holds nothing to keep.
            let current = read_settings(path);
            let readable = current.is_ok();
            if !current.is_ok_and(|value| value.as_object().is_some_and(Map::is_empty)) {
                preserve_unreadable_settings(path, readable);
            }
        }
        Ok(())
    })?;
    fell_back.store(false, Ordering::Relaxed);
    let changed = !repair && adapter_source_changed(&previous, &settings);
    if repair || changed {
        refresh(
            crate::adapters::AdapterSource::from_settings(&settings),
            changed,
        );
    }
    Ok(())
}

// Normally rotate three generations. If rotation is blocked, try spare names
// without reading or copying a potentially huge file.
fn preserve_unreadable_settings(path: &Path, readable: bool) {
    preserve_settings_with(path, readable, |from, to| std::fs::hard_link(from, to));
}

fn preserve_settings_with(
    path: &Path,
    readable: bool,
    link: impl Fn(&Path, &Path) -> std::io::Result<()>,
) {
    if !path.is_file() {
        return;
    }
    let backup = |generation| path.with_extension(format!("json.unreadable-{generation}"));
    for generation in (1..3).rev() {
        let from = backup(generation);
        if from.is_file() && std::fs::rename(from, backup(generation + 1)).is_err() {
            break;
        }
    }
    for generation in 1..=9 {
        let dest = backup(generation);
        if link(path, &dest).is_ok() {
            return;
        }
        // On volumes without links, reserve a free name first. A file that just passed the
        // bounded read is copied, so a failed save still finds it in place. A file that
        // cannot be read, or that there is no room to copy, is moved instead.
        if std::fs::File::create_new(&dest).is_ok() {
            if (readable && std::fs::copy(path, &dest).is_ok())
                || std::fs::rename(path, &dest).is_ok()
            {
                return;
            }
            let _ = std::fs::remove_file(&dest);
        }
    }
    eprintln!("[MAC settings] unable to preserve unreadable settings in any backup slot");
}

fn adapter_source_changed(previous: &Value, settings: &Value) -> bool {
    crate::adapters::AdapterSource::from_settings(previous)
        != crate::adapters::AdapterSource::from_settings(settings)
}

#[tauri::command]
pub async fn export_markdown(
    app: AppHandle,
    webview: tauri::Webview,
    suggested_name: String,
    content: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    crate::webviews::ensure_control_webview(&webview)?;

    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_file_name(&suggested_name)
        .add_filter("Markdown", &["md"])
        .save_file(move |chosen| {
            let _ = tx.send(chosen);
        });

    match rx.await.map_err(|error| error.to_string())? {
        Some(file_path) => {
            let path = file_path.into_path().map_err(|error| error.to_string())?;
            std::fs::write(&path, content).map_err(|error| error.to_string())?;
            Ok(Some(path.to_string_lossy().into_owned()))
        }
        None => Ok(None),
    }
}

// Open an external URL in the OS default browser from the control pane. Tauri does not route
// `<a target="_blank">` clicks to the OS browser, so the frontend calls this instead. https-only.
#[tauri::command]
pub async fn open_external_url(
    app: AppHandle,
    webview: tauri::Webview,
    url: String,
) -> Result<(), String> {
    crate::webviews::ensure_control_webview(&webview)?;
    if !url.starts_with("https://") {
        return Err("only https URLs may be opened".to_string());
    }
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::adapter_source_changed;
    use super::{
        active_providers_for_settings, ensure_provider_active_value, normalize_settings_value,
        read_settings, read_settings_for_provider_guard, write_atomic_before_replace,
        write_settings,
    };
    use serde_json::json;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static NEXT_ID: AtomicUsize = AtomicUsize::new(0);

    fn unique_path(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "multi-ai-chat-settings-{}-{}-{}.json",
            std::process::id(),
            NEXT_ID.fetch_add(1, Ordering::SeqCst),
            name
        ))
    }

    #[test]
    fn ordinary_saves_do_not_authorize_downgrades() {
        let missing = serde_json::json!({});
        for base in [
            "",
            "  ",
            "https://raw.githubusercontent.com/TED-H-com/multi-ai-chat-desktop/main/adapters/",
        ] {
            assert!(!adapter_source_changed(
                &missing,
                &serde_json::json!({"adapterBaseUrl": base, "language":"ja"})
            ));
        }
        let custom = serde_json::json!({"adapterBaseUrl":"https://mirror.test/a"});
        assert!(!adapter_source_changed(
            &custom,
            &serde_json::json!({"adapterBaseUrl":" https://MIRROR.test:443/a/// "})
        ));
        assert!(adapter_source_changed(&custom, &missing));
        assert!(adapter_source_changed(
            &missing,
            &serde_json::json!({"adapterChannel":"test"})
        ));
    }

    #[test]
    fn write_then_read_round_trips_non_trivial_blob() {
        let path = unique_path("roundtrip");
        let blob = json!({
            "adapterBaseUrl": "https://example.test/adapters",
            "columnWidths": { "left": 280, "right": 340 },
            "slotAssignment": ["chatgpt", "claude", "gemini", "grok"],
            "portable": true
        });

        write_settings(&path, &blob).expect("write settings");
        let read = read_settings(&path).expect("read settings");

        assert_eq!(
            read,
            json!({
                "adapterBaseUrl": "https://example.test/adapters",
                "columnWidths": { "left": 280, "right": 340 },
                "slotAssignment": ["chatgpt", "claude", "gemini", "grok"]
            })
        );

        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn oversized_settings_are_rejected_before_replacement() {
        let path = unique_path("oversized");
        let settings = json!({"extra":"x".repeat(super::SETTINGS_CAP)});
        std::fs::write(&path, settings.to_string()).unwrap();
        let result = read_settings(&path);
        std::fs::remove_file(&path).unwrap();
        assert!(result.is_err());
        assert!(super::serialized_settings(&settings).is_err());
    }

    #[test]
    fn repairing_settings_preserves_original_bytes_and_limits_backups() {
        let dir = unique_path("repair");
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("settings.json");
        let mut large = br#"{"standbyProvider":"grok"}"#.to_vec();
        large.resize(super::SETTINGS_CAP + 1, b' ');
        let fell_back = super::AtomicBool::new(false);
        for original in [&large[..], b"{broken", b"[]", b"null"] {
            std::fs::write(&path, original).unwrap();
            assert_eq!(
                read_settings_for_provider_guard(&path, &fell_back),
                json!({})
            );
            super::save_settings(&path, &fell_back, json!({}), |_| Ok(()), |_, _| {}).unwrap();
            assert_eq!(read_settings(&path).unwrap()["standbyProvider"], "meta");
            assert!(std::fs::read_dir(&dir).unwrap().flatten().any(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("settings.json.unreadable-")
                    && std::fs::read(entry.path()).unwrap() == original
            }));
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 4);
        // A blank file is not damage: no backup and no adapter refresh restart.
        std::fs::write(&path, "  \n").unwrap();
        assert_eq!(read_settings(&path).unwrap(), json!({}));
        assert_eq!(
            read_settings_for_provider_guard(&path, &fell_back),
            json!({})
        );
        super::save_settings(
            &path,
            &fell_back,
            json!({}),
            |_| Ok(()),
            |_, _| panic!("a blank settings file is not a repair"),
        )
        .unwrap();
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 4);
        for generation in 1..=3 {
            let backup = path.with_extension(format!("json.unreadable-{generation}"));
            assert_ne!(std::fs::read(backup).unwrap(), b"  \n");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn startup_fallback_preserves_recovered_settings_until_the_first_successful_save() {
        let dir = unique_path("startup-fallback");
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("settings.json");
        std::fs::write(&path, "{broken").unwrap();
        let fell_back = super::AtomicBool::new(false);
        let mut defaults =
            normalize_settings_value(read_settings_for_provider_guard(&path, &fell_back));
        defaults["focusPaneWidth"] = json!(650);

        let original = br#"{"language":"ja","adapterBaseUrl":"https://mirror.test/adapters"}"#;
        std::fs::write(&path, original).unwrap();
        assert!(super::save_settings(
            &path,
            &fell_back,
            defaults.clone(),
            |_| Err("standby close failed".into()),
            |_, _| panic!("failed save must not refresh"),
        )
        .is_err());
        assert_eq!(std::fs::read(&path).unwrap(), original);

        let mut permissions = Vec::new();
        for settings in [defaults.clone(), defaults, read_settings(&path).unwrap()] {
            super::save_settings(
                &path,
                &fell_back,
                settings,
                |_| Ok(()),
                |_, allow_downgrade| permissions.push(allow_downgrade),
            )
            .unwrap();
        }
        assert_eq!(permissions, [false, true]);
        assert_eq!(
            std::fs::read(path.with_extension("json.unreadable-1")).unwrap(),
            original
        );
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn startup_fallback_does_not_rotate_backups_for_a_blank_settings_file() {
        let dir = unique_path("blank-fallback");
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("settings.json");
        let backup = |generation| path.with_extension(format!("json.unreadable-{generation}"));
        for generation in 1..=3 {
            std::fs::write(backup(generation), format!("backup {generation}")).unwrap();
        }
        // The start-up read failed, but the file now reads as blank.
        std::fs::write(&path, "  \n").unwrap();
        let fell_back = super::AtomicBool::new(true);
        let mut permissions = Vec::new();
        super::save_settings(
            &path,
            &fell_back,
            json!({}),
            |_| Ok(()),
            |_, allow_downgrade| permissions.push(allow_downgrade),
        )
        .unwrap();
        assert_eq!(permissions, [false]);
        for generation in 1..=3 {
            assert_eq!(
                std::fs::read_to_string(backup(generation)).unwrap(),
                format!("backup {generation}")
            );
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 4);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn settings_restored_while_a_repair_save_is_under_way_are_backed_up() {
        let dir = unique_path("restored-during-save");
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("settings.json");
        let restored = br#"{"language":"ja"}"#;
        let fell_back = super::AtomicBool::new(true);
        // The damaged file is gone when the save starts. Its replacement arrives before the write.
        super::save_settings(
            &path,
            &fell_back,
            json!({}),
            |_| std::fs::write(&path, restored).map_err(|error| error.to_string()),
            |_, _| {},
        )
        .unwrap();
        assert_eq!(
            std::fs::read(path.with_extension("json.unreadable-1")).unwrap(),
            restored
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    fn no_links(_: &std::path::Path, _: &std::path::Path) -> std::io::Result<()> {
        Err(std::io::ErrorKind::Unsupported.into())
    }

    #[cfg(unix)]
    #[test]
    fn recovered_settings_are_moved_when_they_cannot_be_copied() {
        use std::os::unix::fs::PermissionsExt;
        let dir = unique_path("no-copy");
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("settings.json");
        let recovered = br#"{"language":"ja"}"#;
        std::fs::write(&path, recovered).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o000)).unwrap();
        // Root ignores file modes, so the copy cannot be made to fail there.
        if std::fs::read(&path).is_err() {
            super::preserve_settings_with(&path, true, no_links);
            assert!(!path.exists());
            let backup = path.with_extension("json.unreadable-1");
            std::fs::set_permissions(&backup, std::fs::Permissions::from_mode(0o600)).unwrap();
            assert_eq!(std::fs::read(backup).unwrap(), recovered);
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn recovered_settings_stay_in_place_on_a_volume_without_hard_links() {
        let dir = unique_path("no-links");
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("settings.json");
        let backup = |generation| path.with_extension(format!("json.unreadable-{generation}"));
        let recovered = br#"{"language":"ja"}"#;
        std::fs::write(&path, recovered).unwrap();
        super::preserve_settings_with(&path, true, no_links);
        // A failed final replacement must still find the recovered file.
        assert_eq!(std::fs::read(&path).unwrap(), recovered);
        assert_eq!(std::fs::read(backup(1)).unwrap(), recovered);

        // An unreadable file is moved without being read.
        std::fs::write(&path, b"{broken").unwrap();
        super::preserve_settings_with(&path, false, no_links);
        assert!(!path.exists());
        assert_eq!(std::fs::read(backup(1)).unwrap(), b"{broken");
        assert_eq!(std::fs::read(backup(2)).unwrap(), recovered);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn settings_repair_uses_the_first_free_backup_and_still_saves_if_full() {
        let dir = unique_path("occupied-backups");
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("settings.json");
        let backup = |generation| path.with_extension(format!("json.unreadable-{generation}"));
        for generation in 1..=3 {
            std::fs::create_dir(backup(generation)).unwrap();
            std::fs::write(backup(generation).join("keep"), "occupied").unwrap();
        }
        std::fs::write(&path, b"{broken").unwrap();
        super::save_settings(&path, &Default::default(), json!({}), |_| Ok(()), |_, _| {}).unwrap();
        assert_eq!(std::fs::read(backup(4)).unwrap(), b"{broken");
        assert_eq!(read_settings(&path).unwrap()["standbyProvider"], "meta");

        for generation in 5..=9 {
            std::fs::write(backup(generation), b"older").unwrap();
        }
        std::fs::write(&path, b"{broken again").unwrap();
        super::save_settings(&path, &Default::default(), json!({}), |_| Ok(()), |_, _| {}).unwrap();
        assert_eq!(read_settings(&path).unwrap()["standbyProvider"], "meta");
        assert_eq!(std::fs::read(backup(4)).unwrap(), b"{broken");
        for generation in 5..=9 {
            assert_eq!(std::fs::read(backup(generation)).unwrap(), b"older");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_rotation_does_not_overwrite_an_earlier_backup() {
        let dir = unique_path("blocked-rotation");
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("settings.json");
        let backup = |generation| path.with_extension(format!("json.unreadable-{generation}"));
        std::fs::write(backup(1), b"first").unwrap();
        std::fs::write(backup(2), b"second").unwrap();
        std::fs::create_dir(backup(3)).unwrap();
        std::fs::write(&path, b"{broken").unwrap();
        super::save_settings(&path, &Default::default(), json!({}), |_| Ok(()), |_, _| {}).unwrap();
        assert_eq!(std::fs::read(backup(1)).unwrap(), b"first");
        assert_eq!(std::fs::read(backup(2)).unwrap(), b"second");
        assert_eq!(std::fs::read(backup(4)).unwrap(), b"{broken");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn repairing_settings_restarts_refresh_once_without_authorizing_downgrades() {
        let path = unique_path("restart-refresh");
        std::fs::write(&path, "{broken").unwrap();
        let mut refreshes = Vec::new();
        for _ in 0..2 {
            super::save_settings(
                &path,
                &Default::default(),
                json!({}),
                |_| Ok(()),
                |source, allow_downgrade| {
                    refreshes.push((source, allow_downgrade));
                },
            )
            .unwrap();
        }
        assert_eq!(
            refreshes,
            [(
                crate::adapters::AdapterSource::from_settings(&json!({})),
                false
            )]
        );
        std::fs::remove_file(path.with_extension("json.unreadable-1")).unwrap();
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn repairing_settings_with_a_custom_mirror_is_not_a_verified_source_change() {
        use crate::adapters::AdapterSource;

        let path = unique_path("repair-mirror");
        std::fs::write(&path, "{broken").unwrap();
        let mirror = json!({"adapterBaseUrl":"https://mirror.test/adapters"});
        let mut refreshes = Vec::new();
        for settings in [mirror.clone(), mirror.clone(), json!({})] {
            super::save_settings(
                &path,
                &Default::default(),
                settings,
                |_| Ok(()),
                |source, allow_downgrade| refreshes.push((source, allow_downgrade)),
            )
            .unwrap();
        }
        assert_eq!(
            refreshes,
            [
                (AdapterSource::from_settings(&mirror), false),
                (AdapterSource::from_settings(&json!({})), true)
            ]
        );
        std::fs::remove_file(path.with_extension("json.unreadable-1")).unwrap();
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn missing_file_reads_as_empty_object() {
        let path = unique_path("missing");

        assert_eq!(
            read_settings(&path).expect("read missing settings"),
            json!({})
        );
    }

    #[test]
    fn malformed_settings_fall_back_to_the_safe_provider_lineup() {
        let path = unique_path("malformed-provider-guard");
        std::fs::write(&path, b"{not-json").expect("write malformed settings");

        let settings = read_settings_for_provider_guard(&path, &Default::default());
        for provider in ["chatgpt", "claude", "gemini", "grok"] {
            assert!(ensure_provider_active_value(&settings, provider).is_ok());
        }
        assert!(ensure_provider_active_value(&settings, "meta").is_err());

        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn atomic_write_removes_tmp_and_overwrites_cleanly() {
        let path = unique_path("overwrite");

        write_settings(&path, &json!({ "value": 1 })).expect("first write");
        write_settings(&path, &json!({ "value": 2 })).expect("second write");

        assert_eq!(
            read_settings(&path).expect("read overwritten settings"),
            json!({ "value": 2 })
        );

        // No leftover temp file for this target. write_atomic uses a unique
        // `<name>.<pid>.<seq>.tmp` scheme, so scan for any `.tmp` sibling of this base
        // rather than a fixed name (robust to the temp-naming scheme).
        let base = path.file_name().and_then(|name| name.to_str()).unwrap();
        let dir = path.parent().expect("temp parent");
        let leftover: Vec<_> = std::fs::read_dir(dir)
            .expect("read temp dir")
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                entry
                    .file_name()
                    .to_str()
                    .is_some_and(|name| name.starts_with(base) && name.ends_with(".tmp"))
            })
            .map(|entry| entry.path())
            .collect();
        assert!(leftover.is_empty(), "temp files left behind: {leftover:?}");

        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn failed_pre_replace_hook_preserves_settings_and_removes_tmp() {
        let path = unique_path("pre-replace-failure");
        write_settings(&path, &json!({ "value": 1 })).expect("seed settings");

        let error = write_atomic_before_replace(&path, br#"{"value":2}"#, || {
            Err("standby close failed".to_string())
        })
        .expect_err("hook failure must abort replace");

        assert_eq!(error, "standby close failed");
        assert_eq!(
            read_settings(&path).expect("read preserved settings"),
            json!({ "value": 1 })
        );
        let base = path.file_name().and_then(|name| name.to_str()).unwrap();
        let leftovers: Vec<_> = std::fs::read_dir(path.parent().expect("temp parent"))
            .expect("read temp dir")
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                entry
                    .file_name()
                    .to_str()
                    .is_some_and(|name| name.starts_with(base) && name.ends_with(".tmp"))
            })
            .collect();
        assert!(leftovers.is_empty(), "temp files left behind");

        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn normalizes_snapshot_settings_to_opt_in_safe_defaults() {
        assert_eq!(
            normalize_settings_value(json!({})),
            json!({
                "language": "system",
                "responseLanguage": "auto",
                "layoutMode": "focus",
                "focusPaneWidth": 620,
                "snapshotPersistence": false,
                "snapshotRedactionTier": "metadata-only",
                "standbyProvider": "meta",
                "presentation": {
                    "chatgpt": "side",
                    "claude": "side",
                    "gemini": "side",
                    "grok": "side",
                    "meta": "chip"
                }
            })
        );
        assert_eq!(
            normalize_settings_value(json!({
                "snapshotPersistence": true,
                "snapshotRedactionTier": "full-local",
                "presentation": {
                    "chatgpt": "chip",
                    "claude": "center",
                    "gemini": "side",
                    "grok": "side"
                }
            })),
            json!({
                "language": "system",
                "responseLanguage": "auto",
                "layoutMode": "focus",
                "focusPaneWidth": 620,
                "snapshotPersistence": true,
                "snapshotRedactionTier": "full-local",
                "standbyProvider": "meta",
                "presentation": {
                    "chatgpt": "chip",
                    "claude": "center",
                    "gemini": "side",
                    "grok": "side",
                    "meta": "chip"
                }
            })
        );
        assert_eq!(
            normalize_settings_value(json!({
                "snapshotPersistence": "true",
                "snapshotRedactionTier": "unknown",
                "presentation": {
                    "chatgpt": "center",
                    "claude": "center",
                    "gemini": "bad",
                    "removed-provider": "bad",
                    "unknown": "chip"
                }
            })),
            json!({
                "language": "system",
                "responseLanguage": "auto",
                "layoutMode": "focus",
                "focusPaneWidth": 620,
                "snapshotPersistence": false,
                "snapshotRedactionTier": "metadata-only",
                "standbyProvider": "meta",
                "presentation": {
                    "chatgpt": "center",
                    "claude": "side",
                    "gemini": "side",
                    "grok": "side",
                    "meta": "chip"
                }
            })
        );
    }

    #[test]
    fn normalizes_standby_provider_and_keeps_exactly_four_active() {
        for standby in ["chatgpt", "claude", "gemini", "grok", "meta"] {
            let normalized = normalize_settings_value(json!({ "standbyProvider": standby }));
            assert_eq!(normalized.get("standbyProvider"), Some(&json!(standby)));

            let active = active_providers_for_settings(&normalized);
            assert_eq!(active.len(), 4);
            assert!(!active.contains(&standby));
        }

        for invalid in [json!(null), json!("unknown"), json!(42)] {
            let normalized = normalize_settings_value(json!({ "standbyProvider": invalid }));
            assert_eq!(normalized.get("standbyProvider"), Some(&json!("meta")));
            assert_eq!(
                active_providers_for_settings(&normalized),
                vec!["chatgpt", "claude", "gemini", "grok"]
            );
        }
    }

    #[test]
    fn standby_provider_is_denied_until_selected() {
        let default_settings = json!({});
        for provider in ["chatgpt", "claude", "gemini", "grok"] {
            assert!(ensure_provider_active_value(&default_settings, provider).is_ok());
        }
        assert_eq!(
            ensure_provider_active_value(&default_settings, "meta").unwrap_err(),
            "meta is configured as the standby provider; select it in Settings before opening it"
        );

        let grok_standby = json!({ "standbyProvider": "grok" });
        assert!(ensure_provider_active_value(&grok_standby, "meta").is_ok());
        assert!(ensure_provider_active_value(&grok_standby, "grok").is_err());
        assert_eq!(
            ensure_provider_active_value(&grok_standby, "not-a-provider").unwrap_err(),
            "unknown provider: not-a-provider"
        );
    }

    #[test]
    fn standby_provider_is_forced_to_chip_presentation() {
        let normalized = normalize_settings_value(json!({
            "standbyProvider": "grok",
            "presentation": {
                "chatgpt": "side",
                "claude": "side",
                "gemini": "side",
                "grok": "center",
                "meta": "center"
            }
        }));

        assert_eq!(normalized["presentation"]["grok"], json!("chip"));
        assert_eq!(normalized["presentation"]["meta"], json!("center"));

        let missing_presentation = normalize_settings_value(json!({ "standbyProvider": "grok" }));
        assert_eq!(missing_presentation["presentation"]["grok"], json!("chip"));
        assert_eq!(missing_presentation["presentation"]["meta"], json!("side"));
    }

    #[test]
    fn normalizes_language_setting_to_supported_values() {
        assert_eq!(
            normalize_settings_value(json!({ "language": "en" })).get("language"),
            Some(&json!("en"))
        );
        assert_eq!(
            normalize_settings_value(json!({ "language": "zh-TW" })).get("language"),
            Some(&json!("zh-TW"))
        );
        assert_eq!(
            normalize_settings_value(json!({ "language": "ja" })).get("language"),
            Some(&json!("ja"))
        );
        assert_eq!(
            normalize_settings_value(json!({ "language": "de" })).get("language"),
            Some(&json!("de"))
        );
        assert_eq!(
            normalize_settings_value(json!({ "language": "fr" })).get("language"),
            Some(&json!("system"))
        );
        assert_eq!(
            normalize_settings_value(json!({ "language": 123 })).get("language"),
            Some(&json!("system"))
        );
    }

    #[test]
    fn normalizes_response_language_setting_to_supported_values() {
        for language in ["auto", "en", "zh-TW", "ja", "de"] {
            assert_eq!(
                normalize_settings_value(json!({ "responseLanguage": language }))
                    .get("responseLanguage"),
                Some(&json!(language))
            );
        }
        assert_eq!(
            normalize_settings_value(json!({ "responseLanguage": "fr" })).get("responseLanguage"),
            Some(&json!("auto"))
        );
        assert_eq!(
            normalize_settings_value(json!({ "responseLanguage": 123 })).get("responseLanguage"),
            Some(&json!("auto"))
        );
    }

    #[test]
    fn normalizes_focus_layout_settings_and_migrates_legacy_width() {
        let normalized = normalize_settings_value(json!({
            "layoutMode": "quadrant",
            "focusPaneWidth": 700
        }));
        assert_eq!(normalized.get("layoutMode"), Some(&json!("focus")));
        assert_eq!(normalized.get("focusPaneWidth"), Some(&json!(700)));

        assert_eq!(
            normalize_settings_value(json!({ "focusPaneWidth": 250 })).get("focusPaneWidth"),
            Some(&json!(420))
        );
        assert_eq!(
            normalize_settings_value(json!({ "columnWidths": { "left": 500, "right": 320 } }))
                .get("focusPaneWidth"),
            Some(&json!(500))
        );
        assert_eq!(
            normalize_settings_value(
                json!({ "focusPaneWidth": "wide", "columnWidths": { "left": 1200 } })
            )
            .get("focusPaneWidth"),
            Some(&json!(1034))
        );
    }
}

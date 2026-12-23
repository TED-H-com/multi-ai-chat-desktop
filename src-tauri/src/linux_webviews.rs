//! Linux only: put provider panes where the control pane asks for them.
//!
//! With Tauri's `unstable` multi-webview feature, tauri-runtime-wry 2.11.4 packs the control pane
//! and every provider webview into the window's vertical GtkBox. They stack at full width, share
//! the window height, and ignore the bounds the frontend sends: wry 0.55.1 only applies bounds to a
//! webview it created inside a GtkFixed, and it decides that once, so its set_bounds stays a no-op
//! even after the webview is moved. This module moves the webviews into one container instead,
//! keeps the control pane filling it, and places each provider itself.
//! Remove it when upgrading to tauri-runtime-wry 2.14.0 or newer, which does the same upstream.

use gtk::{glib, prelude::*, subclass::prelude::ObjectSubclassIsExt};
use tauri::{LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize};

// Adapted from tauri-runtime-wry 2.14.0, src/window/linux.rs (MIT/Apache-2.0).
// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
mod imp {
    use gtk::{glib, prelude::*, subclass::prelude::*};

    #[derive(Default)]
    pub struct WebviewContainer {
        pub(super) control: glib::WeakRef<gtk::Widget>,
    }

    #[glib::object_subclass]
    impl ObjectSubclass for WebviewContainer {
        const NAME: &'static str = "MultiAiChatWebviewContainer";
        type Type = super::WebviewContainer;
        type ParentType = gtk::Fixed;
    }

    impl ObjectImpl for WebviewContainer {}
    impl ContainerImpl for WebviewContainer {}
    impl FixedImpl for WebviewContainer {}

    impl WidgetImpl for WebviewContainer {
        // Child positions and previous sizes must never raise the window minimum.
        fn preferred_width(&self) -> (i32, i32) {
            (0, 0)
        }

        fn preferred_height(&self) -> (i32, i32) {
            (0, 0)
        }

        fn size_allocate(&self, allocation: &gtk::Allocation) {
            // GtkFixed reads each request during allocation. Size the control pane
            // first so it follows the window in this very layout pass. Like upstream,
            // skip the 1x1 allocation GTK gives a widget it has not laid out yet.
            let (width, height) = (allocation.width(), allocation.height());
            if let Some(control) = self.control.upgrade().filter(|_| width > 1 && height > 1) {
                control.set_size_request(width, height);
            }
            self.parent_size_allocate(allocation);
        }
    }
}

glib::wrapper! {
    pub struct WebviewContainer(ObjectSubclass<imp::WebviewContainer>)
        @extends gtk::Fixed, gtk::Container, gtk::Widget;
}

pub(super) fn setup(app: &tauri::App) {
    let installed = app
        .get_webview("main")
        .ok_or(tauri::Error::WebviewNotFound)
        .and_then(|main| main.with_webview(|view| install(&view.inner().upcast())));
    if let Err(error) = installed {
        // Not fatal: provider panes then stack in the window instead of following their bounds.
        eprintln!("[MAC linux] provider pane layout unavailable: {error}");
    }
}

fn install(control: &gtk::Widget) {
    // Wry packs the control in the default vbox only until we move it.
    let Some(vbox) = control.parent().and_downcast::<gtk::Box>() else {
        return;
    };
    let container: WebviewContainer = glib::Object::new();
    container.set_has_window(true); // Clip parked webviews: nothing drawn, no pointer input.
    container.imp().control.set(Some(control));
    let focused = control.is_focus();
    vbox.remove(control);
    vbox.pack_start(&container, true, true, 0);
    container.put(control, 0, 0);
    container.show();
    if focused {
        control.grab_focus();
    }
}

pub(super) fn place_provider<R: tauri::Runtime>(
    webview: &tauri::Webview<R>,
    position: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
) -> Result<(), String> {
    webview
        .with_webview(move |view| {
            let widget = view.inner().upcast::<gtk::Widget>();
            let bounds = logical_bounds(position, size, widget.scale_factor());
            place(&widget, bounds);
        })
        .map_err(|error| error.to_string())
}

// Wry's GTK bounds getter reports (0, 0). Reconnect needs the last requested
// rectangle, even if the pane is parked or GTK hasn't allocated the move yet.
pub(super) async fn provider_bounds(
    webview: &tauri::Webview,
) -> Result<(PhysicalPosition<i32>, PhysicalSize<u32>), String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    webview
        .with_webview(move |view| {
            let _ = tx.send(requested_bounds(&view.inner().upcast()));
        })
        .map_err(|error| error.to_string())?;
    rx.await
        .ok()
        .flatten()
        .ok_or_else(|| "provider pane unavailable".to_string())
}

fn requested_bounds(widget: &gtk::Widget) -> Option<(PhysicalPosition<i32>, PhysicalSize<u32>)> {
    let container = widget.parent().and_downcast::<WebviewContainer>()?;
    let pos = LogicalPosition::new(container.child_x(widget), container.child_y(widget));
    let (width, height) = widget.size_request();
    let scale = f64::from(widget.scale_factor());
    Some((
        pos.to_physical(scale),
        LogicalSize::new(width, height).to_physical(scale),
    ))
}

fn logical_bounds(
    position: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    scale: i32,
) -> (i32, i32, i32, i32) {
    let scale = f64::from(scale.max(1));
    let pos = position.to_logical::<i32>(scale);
    let size = size.to_logical::<i32>(scale);
    (pos.x, pos.y, size.width.max(1), size.height.max(1))
}

fn place(widget: &gtk::Widget, (x, y, width, height): (i32, i32, i32, i32)) {
    let Some(parent) = widget.parent() else {
        return; // Already closed.
    };
    if let Some(container) = parent.downcast_ref::<WebviewContainer>() {
        container.move_(widget, x, y);
    } else if let Some(vbox) = parent.downcast_ref::<gtk::Box>() {
        // Resolve the container from this window. GTK owns the children and
        // removes them on destroy, so a reopened provider starts fresh.
        let Some(container) = vbox
            .children()
            .into_iter()
            .find_map(|child| child.downcast::<WebviewContainer>().ok())
        else {
            return;
        };
        // Wry focuses a new webview while it is still in the vbox, and removing the focused
        // widget clears the window's focus. Hand it back after the move, so a new pane keeps
        // keyboard focus as it does on Windows and macOS.
        let focused = widget.is_focus();
        vbox.remove(widget);
        widget.connect_map(|widget| {
            // Keep providers above the control on the initial map and after hide/show.
            if let Some(window) = widget.window().filter(|_| widget.has_window()) {
                window.raise();
            }
            // GTK 3 keeps the size it measured before a hide: a size request set while the
            // provider was hidden (an overlay was open and the window was resized) would
            // otherwise be ignored until the next different request.
            widget.queue_resize();
        });
        container.put(widget, x, y);
        if focused {
            widget.grab_focus();
        }
    }
    widget.set_size_request(width, height);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn logical_bounds_preserve_parking_at_both_scales() {
        for scale in [1, 2] {
            let position = PhysicalPosition::new(-10_000 * scale, -10_000 * scale);
            let size = PhysicalSize::new(420 * scale as u32, 320 * scale as u32);
            assert_eq!(
                logical_bounds(position, size, scale),
                (-10_000, -10_000, 420, 320)
            );
        }
    }

    #[test]
    fn logical_bounds_round_signed_coordinates_and_keep_sizes_positive() {
        let position = PhysicalPosition::new(101, -15);
        let size = PhysicalSize::new(853, 601);
        assert_eq!(logical_bounds(position, size, 2), (51, -8, 427, 301));
        assert_eq!(
            logical_bounds(position, PhysicalSize::new(1, 1), 3),
            (34, -5, 1, 1)
        );
    }

    #[test]
    #[ignore = "needs a GTK display"]
    fn layout_fills_resizes_parks_and_reopens() {
        fn rect(widget: &gtk::Widget) -> (i32, i32, i32, i32) {
            let area = widget.allocation();
            (area.x(), area.y(), area.width(), area.height())
        }

        // Let GTK run its layout passes, as the app's main loop does. Allocating by hand skips
        // the resize queue, so a size request changed in between would be read from a stale cache.
        fn settle() {
            for _ in 0..30 {
                while gtk::events_pending() {
                    gtk::main_iteration();
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
        }

        gtk::init().unwrap();
        let window = gtk::Window::new(gtk::WindowType::Toplevel);
        window.set_default_size(1280, 800);
        let vbox = gtk::Box::new(gtk::Orientation::Vertical, 0);
        let control = gtk::DrawingArea::new().upcast::<gtk::Widget>();
        control.set_can_focus(true);
        vbox.pack_start(&control, true, true, 0);
        window.add(&vbox);
        window.show_all();
        settle();
        control.grab_focus();
        install(&control);
        install(&control);
        let container = control.parent().and_downcast::<WebviewContainer>().unwrap();
        assert!(container.has_window());
        assert_eq!(vbox.children().len(), 1);
        assert!(control.is_focus(), "the moved control pane keeps focus");

        for _ in 0..2 {
            let provider = gtk::DrawingArea::new().upcast::<gtk::Widget>();
            provider.set_can_focus(true);
            vbox.pack_start(&provider, true, true, 0);
            provider.show();
            provider.grab_focus(); // As Wry does for a new webview.
            place(&provider, (200, 80, 900, 700));
            assert!(provider.is_focus(), "a moved new provider keeps focus");
            assert_eq!(container.preferred_width(), (0, 0));
            assert_eq!(container.preferred_height(), (0, 0));
            assert_eq!(vbox.children().len(), 1);
            for (w, h) in [(1280, 800), (960, 640), (1400, 900)] {
                window.resize(w, h);
                settle();
                assert_eq!(rect(&control), (0, 0, w, h));
                assert_eq!(rect(&provider), (200, 80, 900, 700));
            }
            provider.hide();
            let parked = (-10_000, -10_000, 420, 320);
            place(&provider, parked);
            let (pos, size) = requested_bounds(&provider).unwrap();
            assert_eq!(logical_bounds(pos, size, provider.scale_factor()), parked);
            provider.show();
            settle();
            assert!(provider.is_mapped());
            assert_eq!(rect(&provider), parked);
            // SAFETY: mirror Wry's close and never use this widget again.
            unsafe { provider.destroy() };
            assert_eq!(container.children().len(), 1);
        }
        // A 1x1 allocation must not shrink the control pane.
        let (w, h) = control.size_request();
        container.size_allocate(&gtk::Allocation::new(0, 0, 1, 1));
        assert_eq!(control.size_request(), (w, h));
        window.close();
    }
}

//! Clip the GPU backdrop visual, not the HWND: SetWindowRgn breaks DWM alpha.
use serde::Deserialize;
use tauri::AppHandle;
#[cfg(windows)]
mod gaussian;
#[cfg(windows)]
mod native;
#[cfg(windows)]
mod shape;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlurRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    rounded_top: bool,
    radius_x: f64,
    radius_y: f64,
    ear_width: f64,
    ear_height: f64,
}

impl BlurRect {
    fn fits_window(&self, width: f64, height: f64) -> bool {
        [self.x, self.y, self.width, self.height, self.radius_x, self.radius_y, self.ear_width, self.ear_height]
            .into_iter()
            .all(f64::is_finite)
            && width.is_finite()
            && height.is_finite()
            && self.width > 0.0
            && self.height > 0.0
            && self.ear_width >= 0.0
            && self.ear_height >= 0.0
            && self.radius_x >= 0.0
            && self.radius_x <= self.width / 2.0
            && self.radius_y >= 0.0
            && self.radius_y <= self.height / 2.0
            && self.x - self.ear_width >= -1.0
            && self.y >= -1.0
            && self.x + self.width + self.ear_width <= width + 1.0
            && self.y + self.height <= height + 1.0
            && self.ear_height <= self.height + 1.0
    }
}

pub fn setup(_: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(windows)]
    native::setup()?;
    Ok(())
}

pub fn hide(app: &AppHandle) {
    #[cfg(windows)]
    let _ = app.run_on_main_thread(native::hide);
    #[cfg(not(windows))]
    let _ = app;
}

#[cfg(windows)]
pub fn set_outgoing_drag(active: bool) {
    native::set_outgoing_drag(active);
}

#[cfg(windows)]
pub fn restack(win: &tauri::WebviewWindow) {
    let island = win.clone();
    let _ = win.run_on_main_thread(move || native::restack(&island));
}

#[tauri::command]
pub fn set_blur_rect(app: AppHandle, rect: Option<BlurRect>, effect: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let handle = app.clone();
        app.run_on_main_thread(move || native::update(&handle, rect, &effect))
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    let _ = (app, rect, effect);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::BlurRect;

    fn rect(x: f64, y: f64, width: f64, height: f64, ear_width: f64) -> BlurRect {
        BlurRect {
            x,
            y,
            width,
            height,
            rounded_top: false,
            radius_x: 24.0,
            radius_y: 24.0,
            ear_width,
            ear_height: 16.0,
        }
    }

    #[test]
    fn accepts_a_notch_surface_and_its_ears_inside_the_overlay() {
        assert!(rect(80.0, 0.0, 420.0, 180.0, 48.0).fits_window(600.0, 760.0));
    }

    #[test]
    fn rejects_a_backdrop_that_could_cover_desktop_outside_the_overlay() {
        assert!(!rect(-200.0, 0.0, 1400.0, 180.0, 48.0).fits_window(1200.0, 760.0));
        assert!(!rect(80.0, 0.0, 420.0, 800.0, 48.0).fits_window(600.0, 760.0));
    }

    #[test]
    fn rejects_non_finite_blur_bounds() {
        assert!(!rect(f64::NAN, 0.0, 420.0, 180.0, 0.0).fits_window(600.0, 760.0));
    }

    #[test]
    fn rejects_invalid_rounding_geometry() {
        let mut shape = rect(20.0, 0.0, 100.0, 80.0, 0.0);
        shape.radius_x = -1.0;
        assert!(!shape.fits_window(600.0, 760.0));
        shape.radius_x = 24.0;
        shape.ear_height = -1.0;
        assert!(!shape.fits_window(600.0, 760.0));
    }
}

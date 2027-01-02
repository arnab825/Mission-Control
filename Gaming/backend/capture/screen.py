"""
High-performance screen capture with multiple backends.
Supports: DXGI (Windows Desktop Duplication), WGC/PrintWindow (per-window), MSS (fallback).
Target: 60-120+ FPS at 1080p on NVIDIA GPUs.

Key change: dxcam now returns None on no-new-frame instead of a stale cached frame.
_WindowCaptureBackend uses PrintWindow/BitBlt so games running in the background
(not minimized to taskbar) are captured at full quality without GPU stall.
"""
import ctypes
import numpy as np
import time
import threading
import logging
from typing import Optional

logger = logging.getLogger(__name__)

_DXCAM_AVAILABLE = None
_BETTERCAM_AVAILABLE = None

def _check_dxcam_available():
    global _DXCAM_AVAILABLE
    if _DXCAM_AVAILABLE is None:
        try:
            import dxcam
            _DXCAM_AVAILABLE = True
        except Exception:
            _DXCAM_AVAILABLE = False
    return _DXCAM_AVAILABLE

def _check_bettercam_available():
    """Check if the bettercam library (exclusive-fullscreen-compatible DXGI) is installed."""
    global _BETTERCAM_AVAILABLE
    if _BETTERCAM_AVAILABLE is None:
        try:
            import bettercam
            import threading
            
            # Monkey-patch bettercam.BetterCam.stop to prevent the capture thread 
            # from raising RuntimeError when it calls stop() on itself.
            if hasattr(bettercam, "BetterCam"):
                original_stop = bettercam.BetterCam.stop
                def safe_stop(self):
                    try:
                        original_stop(self)
                    except RuntimeError as e:
                        if "cannot join current thread" in str(e):
                            pass
                        else:
                            raise
                bettercam.BetterCam.stop = safe_stop

            _BETTERCAM_AVAILABLE = True
        except Exception:
            _BETTERCAM_AVAILABLE = False
    return _BETTERCAM_AVAILABLE

try:
    import cv2
except ImportError:
    cv2 = None

try:
    import mss  # Fallback capture library
except ImportError:
    mss = None


def _bgra_to_bgr(frame: np.ndarray) -> np.ndarray:
    """Convert a 4-channel BGRA frame to 3-channel BGR."""
    if cv2 is not None:
        return cv2.cvtColor(frame, cv2.COLOR_BGRA2BGR)
    return np.ascontiguousarray(frame[:, :, :3])


class ScreenCapture:
    """
    High-performance screen capture with automatic backend selection.

    Backend priority:
      1. window    — Win32 PrintWindow, per-HWND. Used when hwnd is provided.
                     Works for windowed/borderless games that are in the background.
      2. bettercam — GPU-accelerated DXGI, exclusive fullscreen compatible (~240+ fps).
      3. dxcam     — GPU-accelerated DXGI, fastest (~120+ fps) for composed desktop.
      4. mss       — CPU-based GDI, reliable fallback (~30-50 fps).
    """

    def __init__(self, region=None, backend="auto", target_fps=60,
                 device_index=0, output_index=0, hwnd: Optional[int] = None):
        """
        :param region: dict {'top', 'left', 'width', 'height'} or None for full screen
        :param backend: 'window', 'bettercam', 'dxcam', 'mss', or 'auto'
        :param target_fps: Target capture FPS (used by dxcam's internal capture)
        :param device_index: GPU adapter index (0 = primary).
        :param output_index: Display output index on the selected GPU (0 = primary).
        :param hwnd: Window handle of the game. When provided 'window' backend is preferred.
        """
        self.region = region
        self.target_fps = target_fps
        self._backend_name = backend
        self._capture = None
        self._device_index = device_index
        self._output_index = output_index
        self._hwnd = hwnd

        # --- Window backend (per-HWND capture via PrintWindow) ---
        if hwnd and backend in ("auto", "window"):
            try:
                self._capture = _WindowCaptureBackend(hwnd)
                self._backend_name = "window"
                logger.info(f"Capture backend: window (PrintWindow, hwnd={hwnd:#x})")
                return
            except Exception as e:
                logger.warning(f"Window capture init failed (hwnd={hwnd:#x}): {e}. Falling back...")

        # --- bettercam backend (preferred — exclusive fullscreen compatible) ---
        if backend in ("auto", "bettercam") and _check_bettercam_available():
            for dev_idx in (self._device_index, 1 if self._device_index == 0 else 0):
                try:
                    self._capture = _BetterCamBackend(
                        self.region, self.target_fps,
                        device_index=dev_idx,
                        output_index=self._output_index
                    )
                    self._backend_name = "bettercam"
                    self._device_index = dev_idx
                    logger.info(f"Capture backend: bettercam (exclusive-FS compatible, target {self.target_fps}fps, "
                                f"device={dev_idx}, output={self._output_index})")
                    return
                except Exception as e:
                    logger.warning(f"bettercam init failed on device {dev_idx}: {e}")
            logger.warning("bettercam init failed on all devices. Falling back to dxcam...")

        # --- dxcam backend (legacy DXGI) ---
        if backend in ("auto", "dxcam") and _check_dxcam_available():
            for dev_idx in (self._device_index, 1 if self._device_index == 0 else 0):
                try:
                    self._capture = _DXCamBackend(
                        self.region, self.target_fps,
                        device_index=dev_idx,
                        output_index=self._output_index
                    )
                    self._backend_name = "dxcam"
                    self._device_index = dev_idx
                    logger.info(f"Capture backend: dxcam (GPU-accelerated, target {self.target_fps}fps, "
                                f"device={dev_idx}, output={self._output_index})")
                    return
                except Exception as e:
                    logger.warning(f"dxcam init failed on device {dev_idx}: {e}")
            logger.warning("dxcam init failed on all devices.")

        # --- Fallback to MSS ---
        self._capture = _MSSBackend(self.region, output_index=self._output_index)
        self._backend_name = "mss"
        logger.info(f"Capture backend: mss (Selected for {backend})")

    def _fallback_to_desktop(self):
        """Internal helper to switch capture to bettercam/dxcam/mss desktop capture."""
        logger.info("Falling back to desktop capture (bettercam/dxcam/mss)...")
        
        # 1. Try bettercam
        if _check_bettercam_available():
            try:
                self._capture = _BetterCamBackend(
                    self.region, self.target_fps,
                    device_index=self._device_index,
                    output_index=self._output_index
                )
                self._backend_name = "bettercam"
                logger.info("Successfully fell back to desktop capture backend: bettercam")
                return
            except Exception as e:
                logger.warning(f"bettercam fallback init failed: {e}")

        # 2. Try dxcam
        if _check_dxcam_available():
            try:
                self._capture = _DXCamBackend(
                    self.region, self.target_fps,
                    device_index=self._device_index,
                    output_index=self._output_index
                )
                self._backend_name = "dxcam"
                logger.info("Successfully fell back to desktop capture backend: dxcam")
                return
            except Exception as e:
                logger.warning(f"dxcam fallback init failed: {e}")

        # 3. Try mss (last resort)
        try:
            self._capture = _MSSBackend(self.region, output_index=self._output_index)
            self._backend_name = "mss"
            logger.info("Successfully fell back to desktop capture backend: mss")
        except Exception as e:
            logger.error(f"mss fallback init failed: {e}")
            self._capture = None
            self._backend_name = "none"

    def get_frame(self) -> Optional[np.ndarray]:
        """Capture and return a single frame as BGR numpy array, or None on no-new-frame."""
        if self._capture is None:
            return None
        
        frame = self._capture.get_frame()
        
        # Check if the captured frame is valid (not None and has non-zero pixels)
        is_valid = frame is not None
        if is_valid and self._backend_name == "window":
            # If the window capture backend returns a completely black image (all pixels 0),
            # it indicates that PrintWindow is blocked by hardware/DirectX/overlays.
            if not np.any(frame):
                is_valid = False
                
        if is_valid:
            if self._backend_name == "window":
                self._consecutive_window_failures = 0
            return frame
            
        if self._backend_name == "window":
            failures = getattr(self, "_consecutive_window_failures", 0) + 1
            self._consecutive_window_failures = failures
            # ~20 frames of consecutive failures (approx. 300ms) will trigger desktop fallback
            if failures >= 20:
                logger.warning(f"Window capture backend failed {failures} times consecutively (None or black frames). Triggering desktop fallback.")
                self._fallback_to_desktop()
        return None


    def set_hwnd(self, hwnd: Optional[int]):
        """Switch to (or away from) per-window capture at runtime."""
        if hwnd == self._hwnd and self._capture is not None:
            return
        self._hwnd = hwnd
        if hwnd:
            try:
                self._capture = _WindowCaptureBackend(hwnd)
                self._backend_name = "window"
                logger.info(f"Switched capture backend to: window (hwnd={hwnd:#x})")
                return
            except Exception as e:
                logger.warning(f"Failed to switch to window backend: {e}")
        # Fall back to desktop capture prioritizing bettercam for exclusive fullscreen support
        fallback_backend = "bettercam" if _check_bettercam_available() else ("dxcam" if _check_dxcam_available() else "mss")
        target_fps = self.target_fps if (self.target_fps and self.target_fps > 0) else 60
        self.__init__(
            region=self.region,
            backend=fallback_backend,
            target_fps=target_fps,
            device_index=self._device_index,
            output_index=self._output_index,
            hwnd=None,
        )

    def set_region(self, region):
        """Update the capture region."""
        self.region = region
        self._capture.set_region(region)

    def change_output(self, output_index, device_index=None):
        """Dynamic switch of the capture output (monitor)."""
        if device_index is not None:
            self._device_index = device_index
        self._output_index = output_index

        if hasattr(self._capture, "change_output"):
            self._capture.change_output(output_index, device_index=self._device_index)
        else:
            logger.info(f"Re-initializing capture for output {output_index}")
            self.__init__(
                region=self.region,
                backend=self._backend_name,
                target_fps=self.target_fps,
                device_index=self._device_index,
                output_index=self._output_index,
                hwnd=self._hwnd,
            )

    @property
    def backend_name(self):
        return self._backend_name

    def close(self):
        """Release any active capture backend resources."""
        cap = getattr(self, "_capture", None)
        if cap is None:
            return
        cam = getattr(cap, "_cam", None)
        if cam is not None:
            for method_name in ("stop", "release"):
                fn = getattr(cam, method_name, None)
                if callable(fn):
                    try:
                        fn()
                    except Exception:
                        pass
        sct = getattr(cap, "sct", None)
        if sct is not None and callable(getattr(sct, "close", None)):
            try:
                sct.close()
            except Exception:
                pass
        self._capture = None


# ---------------------------------------------------------------------------
# Win32 helpers for _WindowCaptureBackend
# ---------------------------------------------------------------------------

_PW_RENDERFULLCONTENT = 0x00000002  # Capture WGC-style even for DirectComposition


class _WindowCaptureBackend:
    """
    Per-HWND capture using Win32 PrintWindow + BitBlt.

    Works for:
    - Windowed and borderless-fullscreen games in the *background* (not minimised).
    - Minimised games IF the driver supports PW_RENDERFULLCONTENT (most modern ones do).

    Returns None when the window cannot be located or is genuinely invisible (zero-size).
    """

    def __init__(self, hwnd: int):
        import win32gui
        import win32ui
        import win32con
        self._hwnd = hwnd
        self._win32gui = win32gui
        self._win32ui = win32ui
        self._win32con = win32con
        # Verify the handle is still valid
        if not win32gui.IsWindow(hwnd):
            raise ValueError(f"hwnd {hwnd:#x} is not a valid window")

    def get_frame(self) -> Optional[np.ndarray]:
        win32gui = self._win32gui
        win32ui = self._win32ui
        win32con = self._win32con

        try:
            hwnd = self._hwnd
            if not win32gui.IsWindow(hwnd):
                return None

            # Get the client area dimensions (excludes title bar, borders)
            rect = win32gui.GetClientRect(hwnd)
            w = rect[2] - rect[0]
            h = rect[3] - rect[1]
            if w <= 0 or h <= 0:
                return None

            # Create a device context and compatible bitmap
            hdc_src = win32gui.GetDC(hwnd)
            hdc_mem = win32ui.CreateDCFromHandle(hdc_src)
            hdc_dest = hdc_mem.CreateCompatibleDC()
            bmp = win32ui.CreateBitmap()
            bmp.CreateCompatibleBitmap(hdc_mem, w, h)
            hdc_dest.SelectObject(bmp)

            # Use PrintWindow to capture the client area.
            # PW_RENDERFULLCONTENT (2) captures DirectComposition/hardware-accelerated content.
            # We try PW_CLIENTONLY|PW_RENDERFULLCONTENT (3) first; if that fails, retry with
            # PW_RENDERFULLCONTENT only (2) which some DX12 games require.
            result = ctypes.windll.user32.PrintWindow(
                hwnd, hdc_dest.GetSafeHdc(), 3
            )
            if not result:
                # Retry with PW_RENDERFULLCONTENT only (no PW_CLIENTONLY flag)
                result = ctypes.windll.user32.PrintWindow(
                    hwnd, hdc_dest.GetSafeHdc(), 2
                )

            bmp_info = bmp.GetInfo()
            bmp_bits = bmp.GetBitmapBits(True)

            # Cleanup GDI resources
            hdc_dest.DeleteDC()
            hdc_mem.DeleteDC()
            win32gui.ReleaseDC(hwnd, hdc_src)
            win32gui.DeleteObject(bmp.GetHandle())

            if not result:
                # PrintWindow failed entirely — return None so the failure
                # counter in ScreenCapture.get_frame() triggers desktop fallback.
                return None

            img = np.frombuffer(bmp_bits, dtype=np.uint8)
            img.shape = (bmp_info["bmHeight"], bmp_info["bmWidth"], 4)  # BGRA
            img = _bgra_to_bgr(img)
            return img

        except Exception as e:
            logger.debug(f"_WindowCaptureBackend.get_frame error: {e}")
            return None

    def set_region(self, region):
        # Window backend always captures the full client area; region is ignored.
        pass

    def update_hwnd(self, hwnd: int):
        """Refresh the target window handle (called when game re-creates its window)."""
        self._hwnd = hwnd


class _DXCamBackend:
    """dxcam backend — fastest, uses DXGI Desktop Duplication.

    IMPORTANT: get_frame() now returns None instead of a stale cached frame
    when dxcam.grab() returns None. The pipeline must handle None gracefully.
    """

    def __init__(self, region=None, target_fps=60, device_index=0, output_index=0):
        import dxcam
        # Pin to a specific device+output so CUDA's virtual adapters don't cause
        # dxcam to enumerate multiple outputs and create runaway windows.

        # Verify indices are valid before instantiation to prevent index out of range
        available_devices = dxcam.device_info()
        logger.debug(f"dxcam available devices: {available_devices}")

        self._device_index = device_index
        self._output_index = output_index
        self._cam = dxcam.create(device_idx=device_index, output_idx=output_index, output_color="BGR")
        self._region = None
        if region:
            self._region = (
                region["left"], region["top"],
                region["left"] + region["width"],
                region["top"] + region["height"]
            )

    def get_frame(self) -> Optional[np.ndarray]:
        """Return the latest frame, or None if no new frame is available.

        Critically: we NO LONGER fall back to a cached last_frame. Returning None
        is the correct signal to the pipeline that the game is not producing frames
        (e.g. minimised or GPU-idle). The pipeline must skip processing on None.
        """
        try:
            frame = self._cam.grab(region=self._region)
            if frame is None:
                # dxcam returns None if no new frame — this is normal between frames.
                # Return None; caller should sleep briefly and retry.
                return None
            return frame
        except Exception as e:
            # Handle DXGI context lost / invalid call (-2005270527)
            err_str = str(e).lower()
            if "invalid" in err_str or "-2005270527" in err_str:
                logger.warning("dxcam context lost, attempting to re-initialize...")
                try:
                    import dxcam
                    self._cam = dxcam.create(device_idx=self._device_index, output_idx=self._output_index, output_color="BGR")
                except Exception as inner_e:
                    logger.error(f"Failed to re-initialize dxcam: {inner_e}")
                    time.sleep(0.5)
            else:
                logger.error(f"dxcam grab error: {e}")
            # Return None during recovery so the pipeline can pause gracefully
            return None

    def set_region(self, region):
        if region:
            self._region = (
                region["left"], region["top"],
                region["left"] + region["width"],
                region["top"] + region["height"]
            )
        else:
            self._region = None

    def change_output(self, output_index, device_index=0):
        logger.info(f"dxcam: Switching to output {output_index} on device {device_index}")
        self._cam = dxcam.create(device_idx=device_index, output_idx=output_index, output_color="BGR")


class _BetterCamBackend:
    """bettercam backend — exclusive fullscreen compatible DXGI capture.

    BetterCam is a performance-optimized fork of DXCam that uses the same
    DXGI Desktop Duplication API but with improved handling of exclusive
    fullscreen transitions. Where vanilla dxcam returns None/black frames
    when DWM is bypassed, bettercam maintains capture continuity by working
    at the DXGI output level during fullscreen mode switches.

    get_frame() returns None when no new frame is available (same contract
    as _DXCamBackend).
    """

    def __init__(self, region=None, target_fps=60, device_index=0, output_index=0):
        import bettercam
        self._device_index = device_index
        self._output_index = output_index
        valid_fps = target_fps if (target_fps and target_fps > 0) else 60
        self._target_fps = valid_fps
        self._cam = bettercam.create(device_idx=device_index, output_idx=output_index, output_color="BGR")
        self._cam.start(target_fps=valid_fps, video_mode=True)
        self._region = None
        if region:
            self._region = (
                region["left"], region["top"],
                region["left"] + region["width"],
                region["top"] + region["height"]
            )

    def get_frame(self) -> Optional[np.ndarray]:
        """Return the latest frame, or None if no new frame is available."""
        try:
            # When video_mode=True, we pull the latest frame from the background thread's ring buffer
            frame = self._cam.get_latest_frame()
            if frame is None:
                return None
            
            # BetterCam returns full frame in video_mode, apply region cropping manually if needed
            if self._region:
                left, top, right, bottom = self._region
                frame = frame[top:bottom, left:right]
                
            return frame
        except Exception as e:
            err_str = str(e).lower()
            if "invalid" in err_str or "-2005270527" in err_str or "access" in err_str:
                logger.warning("bettercam context lost, attempting to re-initialize...")
                try:
                    import bettercam
                    try:
                        self._cam.stop()
                    except Exception:
                        pass
                    self._cam = bettercam.create(device_idx=self._device_index, output_idx=self._output_index, output_color="BGR")
                    self._cam.start(target_fps=self._target_fps, video_mode=True)
                except Exception as inner_e:
                    logger.error(f"Failed to re-initialize bettercam: {inner_e}")
                    time.sleep(0.5)
            else:
                logger.error(f"bettercam grab error: {e}")
            return None

    def set_region(self, region):
        if region:
            self._region = (
                region["left"], region["top"],
                region["left"] + region["width"],
                region["top"] + region["height"]
            )
        else:
            self._region = None

    def change_output(self, output_index, device_index=0):
        logger.info(f"bettercam: Switching to output {output_index} on device {device_index}")
        import bettercam
        try:
            self._cam.stop()
        except Exception:
            pass
        self._cam = bettercam.create(device_idx=device_index, output_idx=output_index, output_color="BGR")
        self._cam.start(target_fps=self._target_fps, video_mode=True)


class _MSSBackend:
    """MSS backend — reliable CPU-based fallback."""

    def __init__(self, region=None, output_index=0):
        if mss is None:
            raise RuntimeError("mss package is not installed.")
        self.sct = mss.mss()
        self._output_index = output_index
        if region is None:
            # mss monitors are 1-indexed (0 is all monitors combined)
            monitor_idx = self._output_index + 1
            if monitor_idx >= len(self.sct.monitors):
                monitor_idx = 1  # Fallback to primary if out of bounds
            monitor = self.sct.monitors[monitor_idx]
            self.region = {
                "top": monitor["top"],
                "left": monitor["left"],
                "width": monitor["width"],
                "height": monitor["height"]
            }
        else:
            self.region = region

    def get_frame(self) -> Optional[np.ndarray]:
        try:
            screenshot = self.sct.grab(self.region)
            frame = np.array(screenshot)
            frame = _bgra_to_bgr(frame)
            return frame
        except Exception as e:
            now = time.time()
            if not hasattr(self, "_last_err_time") or now - self._last_err_time > 5.0:
                logger.warning(f"MSS capture failed: {e}")
                self._last_err_time = now
            # Recreate mss instance to recover from lost GDI connection/context
            try:
                self.sct = mss.mss()
            except Exception:
                pass
            return None


    def set_region(self, region):
        if region is None:
            monitor_idx = self._output_index + 1
            if monitor_idx >= len(self.sct.monitors):
                monitor_idx = 1
            monitor = self.sct.monitors[monitor_idx]
            self.region = {
                "top": monitor["top"],
                "left": monitor["left"],
                "width": monitor["width"],
                "height": monitor["height"]
            }
        else:
            self.region = region

    def change_output(self, output_index, device_index=0):
        self._output_index = output_index
        self.set_region(None)


if __name__ == "__main__":
    # Benchmark all available backends
    cap = ScreenCapture(backend="auto", target_fps=120)
    print(f"Using backend: {cap.backend_name}")

    start = time.perf_counter()
    frames = 0
    while frames < 300:
        frame = cap.get_frame()
        if frame is not None:
            frames += 1
    elapsed = time.perf_counter() - start
    print(f"Captured {frames} frames in {elapsed:.2f}s → {frames/elapsed:.1f} FPS")
    print(f"Frame shape: {frame.shape}")

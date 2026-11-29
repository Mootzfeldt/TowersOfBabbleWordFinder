"""Native Windows titlebar styling and multi-window local port discovery."""

import socket
import sys
from typing import Any, List, Tuple

TITLEBAR_BG_HEX = "#DDDDDD"
TITLEBAR_TEXT_HEX = "#111111"
_TITLEBAR_SUBCLASS_REFS: List[Any] = []


def _hex_to_colorref(hex_color: str) -> int:
    """Convert #RRGGBB to Win32 COLORREF (0x00BBGGRR)."""
    h = hex_color.lstrip("#")
    return (int(h[4:6], 16) << 16) | (int(h[2:4], 16) << 8) | int(h[0:2], 16)


def init_native_titlebar() -> None:
    """Lock the Win11 pywebview title bar color synchronously inside the native subprocess."""
    if sys.platform != "win32":
        return

    import ctypes
    from ctypes import wintypes
    import time
    import webview

    deadline = time.monotonic() + 15.0
    form = None
    while time.monotonic() < deadline:
        if webview.windows:
            win = webview.windows[0]
            candidate = getattr(win, "native", None)
            if candidate is None:
                try:
                    from webview.platforms.winforms import BrowserView
                    candidate = BrowserView.instances.get(win.uid)
                except Exception:
                    candidate = None
            if candidate is not None and getattr(candidate, "IsHandleCreated", False):
                form = candidate
                break
        time.sleep(0.02)

    if form is None:
        return

    LRESULT, UINT_PTR, DWORD_PTR = ctypes.c_ssize_t, ctypes.c_size_t, ctypes.c_size_t
    SUBCLASSPROC = ctypes.WINFUNCTYPE(
        LRESULT, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM, UINT_PTR, DWORD_PTR
    )

    dwmapi = ctypes.WinDLL("dwmapi", use_last_error=True)
    comctl32 = ctypes.WinDLL("comctl32", use_last_error=True)
    user32 = ctypes.WinDLL("user32", use_last_error=True)

    dwmapi.DwmSetWindowAttribute.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
    dwmapi.DwmSetWindowAttribute.restype = ctypes.c_long
    comctl32.SetWindowSubclass.argtypes = [wintypes.HWND, SUBCLASSPROC, UINT_PTR, DWORD_PTR]
    comctl32.SetWindowSubclass.restype = wintypes.BOOL
    comctl32.DefSubclassProc.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    comctl32.DefSubclassProc.restype = LRESULT
    comctl32.RemoveWindowSubclass.argtypes = [wintypes.HWND, SUBCLASSPROC, UINT_PTR]
    comctl32.RemoveWindowSubclass.restype = wintypes.BOOL
    user32.SetWindowPos.argtypes = [
        wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT
    ]
    user32.SetWindowPos.restype = wintypes.BOOL

    bg_ref = _hex_to_colorref(TITLEBAR_BG_HEX)
    text_ref = _hex_to_colorref(TITLEBAR_TEXT_HEX)
    sync_messages = (0x0086, 0x0006, 0x031A, 0x001A)  # WM_NCACTIVATE, WM_ACTIVATE, WM_THEMECHANGED, WM_SETTINGCHANGE

    def apply_dwm(hwnd: int) -> None:
        for attr, val in ((20, ctypes.c_int(0)), (35, wintypes.DWORD(bg_ref)), (36, wintypes.DWORD(text_ref))):
            dwmapi.DwmSetWindowAttribute(hwnd, attr, ctypes.byref(val), ctypes.sizeof(val))

    @SUBCLASSPROC
    def subclass_proc(hwnd, msg, wparam, lparam, uid, ref_data):
        if msg in sync_messages:
            apply_dwm(hwnd)
            res = comctl32.DefSubclassProc(hwnd, msg, wparam, lparam)
            apply_dwm(hwnd)
            return res
        if msg == 0x0082:  # WM_NCDESTROY
            comctl32.RemoveWindowSubclass(hwnd, subclass_proc, uid)
            res = comctl32.DefSubclassProc(hwnd, msg, wparam, lparam)
            if subclass_proc in _TITLEBAR_SUBCLASS_REFS:
                _TITLEBAR_SUBCLASS_REFS.remove(subclass_proc)
            return res
        return comctl32.DefSubclassProc(hwnd, msg, wparam, lparam)

    def attach_subclass() -> None:
        hwnd = int(form.Handle.ToInt64())
        _TITLEBAR_SUBCLASS_REFS.append(subclass_proc)
        if not comctl32.SetWindowSubclass(hwnd, subclass_proc, 1, 0):
            _TITLEBAR_SUBCLASS_REFS.remove(subclass_proc)
        apply_dwm(hwnd)
        user32.SetWindowPos(hwnd, None, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0004 | 0x0010 | 0x0020)

    if getattr(form, "InvokeRequired", False):
        from System import Action
        form.Invoke(Action(attach_subclass))
    else:
        attach_subclass()


def _is_address_available(host: str, port: int) -> bool:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            sock.bind((host, port))
            return True
    except OSError:
        return False


def find_available_server_address(
    preferred_hosts: Tuple[str, ...] = ("127.0.0.1", "127.0.0.2", "127.0.0.3"),
    start_port: int = 8080,
    end_port: int = 8999,
) -> Tuple[str, int]:
    """Return an unused local (host, port) so multiple windows can run simultaneously."""
    for host in preferred_hosts:
        for port in range(start_port, end_port + 1):
            if _is_address_available(host, port):
                return host, port
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind((preferred_hosts[0], 0))
        return preferred_hosts[0], int(sock.getsockname()[1])

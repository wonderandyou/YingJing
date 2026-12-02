"""Set the Windows taskbar group's icon before the WinForms window is shown."""
import ctypes
import uuid
from ctypes import wintypes


class GUID(ctypes.Structure):
    _fields_ = [("data", ctypes.c_ubyte * 16)]

    @classmethod
    def parse(cls, value):
        return cls.from_buffer_copy(uuid.UUID(value).bytes_le)


class PropertyKey(ctypes.Structure):
    _fields_ = [("fmtid", GUID), ("pid", wintypes.DWORD)]


class PropVariant(ctypes.Structure):
    _fields_ = [
        ("vt", wintypes.WORD), ("reserved", wintypes.WORD * 3),
        ("value", ctypes.c_void_p), ("padding", ctypes.c_void_p),
    ]


def configure(hwnd, app_id, title, icon, command):
    shell = ctypes.OleDLL("shell32")
    store = ctypes.c_void_p()
    iid = GUID.parse("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")  # IPropertyStore
    shell.SHGetPropertyStoreForWindow(wintypes.HWND(hwnd), ctypes.byref(iid), ctypes.byref(store))
    vtable = ctypes.cast(store, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
    release = ctypes.WINFUNCTYPE(wintypes.ULONG, ctypes.c_void_p)(vtable[2])
    try:
        set_value = ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p,
                                       ctypes.POINTER(PropertyKey), ctypes.POINTER(PropVariant))(vtable[6])
        commit = ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p)(vtable[7])
        fmtid = GUID.parse("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3")
        # Windows groups the window as soon as it receives the ID. Set it last.
        for pid, text in ((2, command), (3, icon + ",0"), (4, title), (5, app_id)):
            key = PropertyKey(fmtid, pid)
            buffer = ctypes.create_unicode_buffer(text)
            value = PropVariant()
            value.vt = 31  # VT_LPWSTR, borrowed for this SetValue call
            value.value = ctypes.cast(buffer, ctypes.c_void_p)
            set_value(store, ctypes.byref(key), ctypes.byref(value))
        commit(store)
    finally:
        release(store)

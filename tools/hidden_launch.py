"""Run a command headlessly on Windows: on a separate, invisible desktop, so nothing it starts can show a window.

    python hidden_launch.py --log runs/x.log -- python run_llm.py --backend claude ...
    python hidden_launch.py --wait --log out.txt -- agy ...          # wait for it and return its exit code

Some CLIs (agy, the Antigravity CLI) start helper processes in new console windows of their own, so hiding the
launching console isn't enough: every call popped windows onto the operator's screen. A process created on another
desktop takes that desktop with it, and so does everything it starts, consoles included, unless a child names a
desktop explicitly. The desktop is never switched to, so nothing on it is ever visible.

Prints the launched process ID. Without --wait it returns at once and the process keeps running after this script
exits (the desktop lives as long as any process on it).
"""
import argparse
import ctypes
import os
import subprocess
import sys
from ctypes import wintypes

DESKTOP = "eridu-hidden"
GENERIC_ALL = 0x10000000
CREATE_NEW_CONSOLE = 0x00000010
CREATE_UNICODE_ENVIRONMENT = 0x00000400
STARTF_USESHOWWINDOW = 0x00000001
SW_HIDE = 0
INFINITE = 0xFFFFFFFF


class STARTUPINFOW(ctypes.Structure):
    _fields_ = [("cb", wintypes.DWORD), ("lpReserved", wintypes.LPWSTR), ("lpDesktop", wintypes.LPWSTR),
                ("lpTitle", wintypes.LPWSTR), ("dwX", wintypes.DWORD), ("dwY", wintypes.DWORD),
                ("dwXSize", wintypes.DWORD), ("dwYSize", wintypes.DWORD), ("dwXCountChars", wintypes.DWORD),
                ("dwYCountChars", wintypes.DWORD), ("dwFillAttribute", wintypes.DWORD), ("dwFlags", wintypes.DWORD),
                ("wShowWindow", wintypes.WORD), ("cbReserved2", wintypes.WORD), ("lpReserved2", ctypes.c_void_p),
                ("hStdInput", wintypes.HANDLE), ("hStdOutput", wintypes.HANDLE), ("hStdError", wintypes.HANDLE)]


class PROCESS_INFORMATION(ctypes.Structure):
    _fields_ = [("hProcess", wintypes.HANDLE), ("hThread", wintypes.HANDLE), ("dwProcessId", wintypes.DWORD),
                ("dwThreadId", wintypes.DWORD)]


def launch(argv, cwd=None, log=None, wait=False):
    user32, kernel32 = ctypes.WinDLL("user32", use_last_error=True), ctypes.WinDLL("kernel32", use_last_error=True)
    user32.CreateDesktopW.restype = wintypes.HANDLE
    desk = user32.CreateDesktopW(DESKTOP, None, None, 0, GENERIC_ALL, None)
    if not desk:
        raise OSError(ctypes.get_last_error(), "CreateDesktopW failed")
    cmdline = subprocess.list2cmdline(argv)
    if log:      # cmd.exe does the redirection, so the log captures stdout and stderr of the whole tree
        cmdline = f'cmd.exe /d /s /c "{cmdline} > "{os.path.abspath(log)}" 2>&1"'
    si = STARTUPINFOW()
    si.cb = ctypes.sizeof(si)
    si.lpDesktop = DESKTOP
    si.dwFlags = STARTF_USESHOWWINDOW
    si.wShowWindow = SW_HIDE
    pi = PROCESS_INFORMATION()
    ok = kernel32.CreateProcessW(None, ctypes.create_unicode_buffer(cmdline), None, None, False,
                                 CREATE_NEW_CONSOLE | CREATE_UNICODE_ENVIRONMENT, None, cwd or os.getcwd(),
                                 ctypes.byref(si), ctypes.byref(pi))
    if not ok:
        raise OSError(ctypes.get_last_error(), f"CreateProcessW failed for {cmdline!r}")
    code = None
    if not wait:
        # Closing the last handle to a desktop nothing is attached to yet destroys it, and the child then fails to
        # start. Hold the handle until the child has been running for a moment (attached processes keep it alive).
        kernel32.WaitForSingleObject(pi.hProcess, 5000)
    if wait:
        kernel32.WaitForSingleObject(pi.hProcess, INFINITE)
        rc = wintypes.DWORD()
        kernel32.GetExitCodeProcess(pi.hProcess, ctypes.byref(rc))
        code = rc.value
    kernel32.CloseHandle(pi.hThread)
    kernel32.CloseHandle(pi.hProcess)
    user32.CloseDesktop(desk)      # the desktop stays alive while a process is attached to it
    return pi.dwProcessId, code


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--log")
    ap.add_argument("--wait", action="store_true")
    ap.add_argument("cmd", nargs=argparse.REMAINDER)
    a = ap.parse_args()
    cmd = a.cmd[1:] if a.cmd and a.cmd[0] == "--" else a.cmd
    if not cmd:
        ap.error("no command given")
    pid, code = launch(cmd, log=a.log, wait=a.wait)
    print(pid, flush=True)
    if a.wait:
        sys.exit(code)


if __name__ == "__main__":
    main()

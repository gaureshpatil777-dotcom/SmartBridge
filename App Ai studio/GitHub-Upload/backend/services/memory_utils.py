"""Memory telemetry, container cgroup inspection, and glibc heap trimming helpers."""

from __future__ import annotations

import ctypes
import gc
import os
from pathlib import Path


def detect_container_memory_limit_mb() -> int | None:
    """
    Detect container RAM limit (MB) from Linux cgroup v2 or v1 files.
    Returns None when unlimited or running on non-Linux hosts.
    """
    # cgroups v2 (Render, modern Docker, Kubernetes)
    cg2_path = Path('/sys/fs/cgroup/memory.max')
    if cg2_path.exists():
        try:
            raw = cg2_path.read_text(encoding='utf-8').strip()
            if raw.isdigit():
                val_mb = int(int(raw) / (1024 * 1024))
                if 64 <= val_mb < 1_048_576:
                    return val_mb
        except OSError:
            pass

    # cgroups v1 fallback
    cg1_path = Path('/sys/fs/cgroup/memory/memory.limit_in_bytes')
    if cg1_path.exists():
        try:
            raw = cg1_path.read_text(encoding='utf-8').strip()
            if raw.isdigit():
                val_mb = int(int(raw) / (1024 * 1024))
                if 64 <= val_mb < 1_048_576:
                    return val_mb
        except OSError:
            pass

    return None


def get_process_rss_mb() -> int:
    """Return current process RSS memory in MB using OS proc/stdlib metrics."""
    # Prefer live Linux /proc/self/statm or status VmRSS (ru_maxrss only reports historical peak).
    proc_status = Path('/proc/self/status')
    if proc_status.exists():
        try:
            for line in proc_status.read_text(encoding='utf-8').splitlines():
                if line.startswith('VmRSS:'):
                    kb = int(line.split()[1])
                    return round(kb / 1024)
        except Exception:
            pass

    try:
        if os.name == 'nt':
            from ctypes import wintypes

            class _ProcessMemoryCounters(ctypes.Structure):
                _fields_ = [
                    ('cb', wintypes.DWORD),
                    ('PageFaultCount', wintypes.DWORD),
                    ('PeakWorkingSetSize', ctypes.c_size_t),
                    ('WorkingSetSize', ctypes.c_size_t),
                    ('QuotaPeakPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaPeakNonPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaNonPagedPoolUsage', ctypes.c_size_t),
                    ('PagefileUsage', ctypes.c_size_t),
                    ('PeakPagefileUsage', ctypes.c_size_t),
                ]

            counters = _ProcessMemoryCounters()
            counters.cb = ctypes.sizeof(counters)
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            if ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
                return round(counters.WorkingSetSize / (1024 * 1024))
        else:
            import resource
            rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
            if os.uname().sysname == 'Darwin':
                return round(rss / (1024 * 1024))
            return round(rss / 1024)
    except Exception:
        pass
    return 0


def release_memory() -> int:
    """
    Force Python cyclic GC and glibc malloc_trim(0) so freed PyTorch/NumPy arenas
    are returned to the OS cgroup instead of counting toward container RAM limits.
    """
    gc.collect()
    if os.name == 'posix':
        try:
            libc = ctypes.CDLL('libc.so.6')
            libc.malloc_trim(0)
        except Exception:
            pass
    return get_process_rss_mb()

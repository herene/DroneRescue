import os
def _get_dir_path(dir_name, enable_assert = True):
    dir_path_list = [
        os.path.join(os.path.dirname(__file__), dir_name),
        os.path.join(os.path.dirname(__file__), '..', '..', dir_name),
        os.path.join(os.environ.get('TCIM_RUNTIME_PATH', '.'), dir_name),
        os.path.join(os.environ.get('HOUMO_PATH', '.'), dir_name)
    ]
    for dir_path in dir_path_list:
        if os.path.exists(dir_path):
            return dir_path
    err_msg = f'Cannot find {dir_name} from {str(dir_path_list)}'
    assert not enable_assert, err_msg

from .pytcim import Status
from . import runtime
from . import imageops

__version__ = runtime.get_version()

if hasattr(runtime.pytcim, 'imageops'):
    from . import pytcim
    _data_path = _get_dir_path('data', False)
    if _data_path:
        pytcim.imageops.Config.Global().set_dir_path(_data_path)

# ── Optional: libtcim_dev_ctrl ─────────────────────────────────────────────
# Auto-detect and load the dev_ctrl extension if it was compiled into this
# build.  When available, the module is exposed as ``tcim_lite.dev_ctrl``
# so callers can simply do: ``from tcim_lite import dev_ctrl``.
# When the shared library or the Python extension is absent the attribute is
# silently omitted — no ImportError is raised.
try:
    from . import pydev_ctrl as dev_ctrl
except (ImportError, OSError):
    pass

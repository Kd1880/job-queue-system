"""
worker/job_handlers/path_safety.py
------------------
PURPOSE: The check that stops a job from reading files outside uploads/.
         Shared by the CSV and image handlers so there is one version of it.

WHY CHECK IN THE WORKER TOO: the API validates paths when a job is submitted
(api/models.py), but crash recovery and admin retry put existing jobs back on
the queue without going through that validation. This is the last check before
a file is opened, so it covers every route to a worker.
"""

from pathlib import Path

# Relative to the working directory, like every other path the handlers use
# (/app/uploads in Docker).
UPLOADS_DIR = "uploads"


def ensure_inside_uploads(path: str) -> None:
    """
    Raise ValueError if `path` resolves outside uploads/.

    Call this before any os.path.exists() or open(). The error is then the
    same whether or not the file exists, so it cannot be used to find out
    which files are on the server.

    resolve() follows ".." and symlinks, so the comparison uses the real
    location of the file.
    """
    if not Path(path).resolve().is_relative_to(Path(UPLOADS_DIR).resolve()):
        raise ValueError(f"path must stay inside {UPLOADS_DIR}/: {path}")

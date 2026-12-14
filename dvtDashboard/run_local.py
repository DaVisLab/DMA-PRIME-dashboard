"""Start the dashboard's local Flask development server.

Run ``python run_local.py`` from this directory. Extra arguments are passed
to ``flask run``, for example ``python run_local.py --port 5001``.
"""

from pathlib import Path
import subprocess
import sys


if __name__ == "__main__":
    project_dir = Path(__file__).resolve().parent
    data_dir = project_dir.parent / "testing"
    app = f"dma_prime_vis_toolkit:create_app(True, {str(data_dir)!r})"
    sys.exit(subprocess.call(
        [sys.executable, "-m", "flask", "--debug", "--app", app, "run", *sys.argv[1:]],
        cwd=project_dir,
    ))

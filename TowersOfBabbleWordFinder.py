# A Word Finding program made especially for the game Towers of Babble made by Everybody House Games.
# units.json was taken directly from the game files, while cursed_words.json was decompiled by AI.
# Mostly written by AI, I (Levi) simply fixed formatting, functionality and other small things.
#
# The window shows the app in web/, the same one as the web version, served from this computer.

import multiprocessing
import sys
import traceback

from wordfinder.native_window import install_frozen_crash_handler, report_startup_error, unblock_bundled_dlls
from wordfinder.webapp import run


def main() -> None:
    unblock_bundled_dlls()
    run()


if __name__ == "__main__":
    install_frozen_crash_handler()
    multiprocessing.freeze_support()
    try:
        main()
    except Exception:
        if getattr(sys, "frozen", False):
            report_startup_error(traceback.format_exc())
            sys.exit(1)
        raise

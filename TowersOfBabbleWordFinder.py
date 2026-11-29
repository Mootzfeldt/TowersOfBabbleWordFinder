# A Word Finding program made especially for the game Towers of Babble made by Everybody House Games.
# units.json was taken directly from the game files, while cursed_words.json was decompiled by AI.
# Mostly written by AI, I (Levi) simply fixed formatting, functionality and other small things.

import multiprocessing

from wordfinder.database import GLOBAL_DB, autoload_database, start_autoload_in_background
from wordfinder.native_window import (
    TITLEBAR_BG_HEX,
    find_available_server_address,
    init_native_titlebar,
)
from wordfinder.solver import find_exact_word_combinations
from wordfinder.ui_app import build_nicegui_app


def main() -> None:
    from nicegui import app
    
    ui = build_nicegui_app()
    app.on_startup(start_autoload_in_background)
    app.native.window_args["min_size"] = (980, 860)
    app.native.window_args["background_color"] = TITLEBAR_BG_HEX
    app.native.start_args["func"] = init_native_titlebar

    host, port = find_available_server_address()
    ui.run(
        title="Towers of Babble — Word Finder",
        host=host,
        port=port,
        reload=False,
        native=True,
        window_size=(980, 860),
        show_welcome_message=False,
    )


if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()

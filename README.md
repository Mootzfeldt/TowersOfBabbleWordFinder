# Towers of Babble Word Finder
This is a word finder inspired by similar programs for Scrabble, but specifically adapted to the game Towers of Babble by Everybody House Games. As the game explains the game uses a variant of the US Scrabble Dictionary, so to match the games dictionary I extracted the words directly from the game files. The normal Towers, Mods and Harvesters are all located in a file called units.json placed inside the TowersOfBabble_Data\StreamingAssets. The cursed words were harder to find, as they are only listed in a document called cursed_words.txt without any stats. I had an AI extract the data and make a json file with the stats. Most of the program was written with AI, only fine-tuning, correction and styling was done by me.

### The program has the following features:
- Find words by available letters
- Find words starting or / and ending with specific letters
- Find words containing specific letters, in order or out of order and with specific amount
- Combine any of the above
- Sort words by stats, type, group and filter
- Save favorite words and find them easily
- Word combinations that use every letter, letter upgrades, and semantic bonuses
- Level Select, with each level's restrictions, quests, and (for Void levels) starting letters and relic offers
- Quest tracking, relics, harvest, and talents, so every word shows its real stats
- Used words kept in step with your game save

The program runs entirely on your own computer, and nothing is loaded from the internet. Its interface is in the `web` folder. There is also a separate [web version](https://sittch.github.io/TowersOfBabbleWordFinder/) with the same interface.

### Linking the game folder
The program comes with the word, semantic, upgrade, and level data. In Settings you can link your Towers of Babble folder to read it straight from the game instead, so it stays current after a game update. The words, semantic bonuses, and letter upgrades are read within seconds; the levels take a few minutes more (Windows only) while you keep using the app. The game folder is only read, never changed.

Your favorites, used words, upgrades, and levels are saved in the `app_data` folder next to the program (on a Mac, see [macOS](#macos)). Favorites and the dictionary link from earlier versions (`user_data.json`) are brought over the first time you open it.

## Compiling
In releases you will find a zip file containing an exe, but if you would like to compile it yourself you are welcome to do so. I compiled it using PyInstaller with the following command:
```
py -m PyInstaller --onedir --windowed --clean --noconfirm --noupx --icon=icon.ico --add-data "web;web" TowersOfBabbleWordFinder.py
```
If you do not have the dependicies you will need to install a few libraries, here is a command:
```
py -m pip install pywebview numpy pyinstaller
```
The data the program comes with is in `web\data`, so nothing has to be moved after building. To run it without building, use `py TowersOfBabbleWordFinder.py`.

`game_data` holds the same data in its original form. After a game update, `py web\tools\build_data.py` rebuilds `web\data` from it, and `web\tools\extract\extract_game_data.ps1` rebuilds the levels from the game.

### macOS
The program also runs on macOS. To run it from the source code, open Terminal in the program folder and run:
```
python3 -m venv .venv
source .venv/bin/activate
pip install pywebview numpy
python TowersOfBabbleWordFinder.py
```
To build a Mac app, also install PyInstaller and Pillow (Pillow converts `icon.ico` to a Mac icon), then run:
```
pip install pyinstaller pillow
python -m PyInstaller --onedir --windowed --clean --noconfirm --icon=icon.ico --add-data "web:web" TowersOfBabbleWordFinder.py
```
This creates `dist/TowersOfBabbleWordFinder.app` with its data already inside it. The app saves your settings and game data in `~/Library/Application Support/TowersOfBabbleWordFinder`. macOS keeps your favorites, used words, upgrades, and levels in its own storage for the app, in `~/Library/WebKit`, so replacing the app doesn't delete them.

To link the game on macOS, click LINK GAME FOLDER in Settings and select the `Towers of Babble` folder. Steam installs it in `~/Library/Application Support/Steam/steamapps/common`.

## Open Source
This is my first time publishing a repository publically and I am still in the process of learning. If you see anything wrong you are welcome to suggest/edit. I want this to be open source and I am very open to new features and bug fixes. The only thing is that I want it to match my design goals for the program, which are:
- Runs locally and does not connect to the internet, with the exception of an (optional) dictionary definition of words upon requesting it. (currently a button that opens a link, though I want to look into a different approach.)
- Simple to use, but not lacking in ability to do advanced searches.
- Functional code. I do not mind code being written by AI, as long as it works and does not slow the program down or make it unusable. This is not a big or important project and is just something I personally wanted while playing the game. Though if it can be beneficial to other people, great!

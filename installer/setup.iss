; Windows installer for Schmidt TCG Scanner & Sorter (Inno Setup 6.3+).
; The exe name, AppId, install folder and data folder (%LOCALAPPDATA%\MTGCardScanner) keep the old
; "MTG Card Scanner" names on purpose, so updates go over existing installs and nobody loses data.
; Built automatically by .github/workflows/app.yml; the app files come from ..\publish.

#ifndef MyAppVersion
  #define MyAppVersion "0.0.0"
#endif

[Setup]
AppId={{8F3C2B1A-6D2E-4E8A-9C51-6B1F3E2A7D10}
AppName=Schmidt TCG Scanner & Sorter
AppVersion={#MyAppVersion}
AppPublisher=MrWeasel42
AppPublisherURL=https://github.com/MrWeasel42/mtg-card-scanner
DefaultDirName={localappdata}\Programs\MTG Card Scanner
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=MTGCardScanner_Setup_{#MyAppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\SchmidtTCG.ico
SetupIconFile=..\src\CardScanner.App\Assets\app.ico
UninstallDisplayName=Schmidt TCG Scanner & Sorter
; Tells Explorer to refresh icons when setup finishes (the shell keeps the old logo cached otherwise).
ChangesAssociations=yes

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"

[Files]
Source: "..\publish\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
; Shortcuts point at their own icon file. Windows caches icons by file path, so a shortcut that takes its icon
; from MTGCardScanner.exe keeps showing the pre-rebrand logo; a new path has nothing cached.
Source: "..\src\CardScanner.App\Assets\app.ico"; DestDir: "{app}"; DestName: "SchmidtTCG.ico"; Flags: ignoreversion

[InstallDelete]
; Clear out files from older versions so nothing stale is left behind.
Type: filesandordirs; Name: "{app}\*"
; Shortcuts from before the Schmidt TCG rename.
Type: files; Name: "{autoprograms}\MTG Card Scanner.lnk"
Type: files; Name: "{autodesktop}\MTG Card Scanner.lnk"

[Icons]
Name: "{autoprograms}\Schmidt TCG Scanner & Sorter"; Filename: "{app}\MTGCardScanner.exe"; IconFilename: "{app}\SchmidtTCG.ico"
Name: "{autodesktop}\Schmidt TCG Scanner & Sorter"; Filename: "{app}\MTGCardScanner.exe"; IconFilename: "{app}\SchmidtTCG.ico"; Tasks: desktopicon

[Run]
; Clear the icon cache so taskbar pins and the running window pick up the new logo.
Filename: "{sys}\ie4uinit.exe"; Parameters: "-show"; Flags: runhidden waituntilterminated skipifdoesntexist
Filename: "{app}\MTGCardScanner.exe"; Description: "Start Schmidt TCG Scanner & Sorter"; Flags: nowait postinstall skipifsilent
; In-app updates run the installer silently; reopen the app afterwards.
Filename: "{app}\MTGCardScanner.exe"; Flags: nowait skipifnotsilent
